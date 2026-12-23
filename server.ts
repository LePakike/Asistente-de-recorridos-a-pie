import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface GuidePlaceLink {
  name: string;
  url: string;
  reviewSnippets?: string[];
}

interface GuideRequestBody {
  question?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  originName?: unknown;
  durationMinutes?: unknown;
  stops?: unknown;
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidCoord(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function extractReviewSnippets(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const snippets: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      snippets.push(item.trim().slice(0, 240));
    } else if (item && typeof item === 'object') {
      const candidate = (item as Record<string, unknown>).text ?? (item as Record<string, unknown>).snippet;
      if (typeof candidate === 'string' && candidate.trim()) {
        snippets.push(candidate.trim().slice(0, 240));
      }
    }
    if (snippets.length >= 2) break;
  }
  return snippets;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/guide', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'No se encontró la configuración del asistente en el servidor.',
        });
        return;
      }

      const body = (req.body ?? {}) as GuideRequestBody;
      const question = sanitizeText(body.question, 600);
      if (!question) {
        res.status(400).json({ error: 'Escribe una pregunta para consultar al guía.' });
        return;
      }

      const hasLat = isValidCoord(body.latitude, -90, 90);
      const hasLng = isValidCoord(body.longitude, -180, 180);
      const originName = sanitizeText(body.originName, 160);
      const durationMinutes =
        typeof body.durationMinutes === 'number' && Number.isFinite(body.durationMinutes)
          ? Math.max(30, Math.min(600, Math.round(body.durationMinutes)))
          : 180;

      const stopsContext: string[] = [];
      if (Array.isArray(body.stops)) {
        for (const s of body.stops.slice(0, 12)) {
          if (s && typeof s === 'object') {
            const name = sanitizeText((s as Record<string, unknown>).name, 120);
            const category = sanitizeText((s as Record<string, unknown>).category, 40);
            if (name) {
              stopsContext.push(category ? `${name} (${category})` : name);
            }
          }
        }
      }

      const contextLines: string[] = [];
      if (originName) {
        contextLines.push(`Zona de inicio del recorrido: ${originName}.`);
      }
      contextLines.push(`Tiempo disponible: ${durationMinutes} minutos (${(durationMinutes / 60).toFixed(1)} h).`);
      if (stopsContext.length > 0) {
        contextLines.push(`Paradas actuales del itinerario en orden: ${stopsContext.join(' → ')}.`);
      }

      const prompt = [
        ...contextLines,
        '',
        `Pregunta del viajero: ${question}`,
      ].join('\n');

      const mapsTool: {
        type: 'google_maps';
        latitude?: number;
        longitude?: number;
      } = {
        type: 'google_maps',
      };
      if (hasLat && hasLng) {
        mapsTool.latitude = body.latitude as number;
        mapsTool.longitude = body.longitude as number;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'Eres Paseo, un guía urbano experto que ayuda a diseñar recorridos a pie de medio día. ' +
          'Responde SIEMPRE en español natural, claro, conciso y práctico. ' +
          'Usa datos verificados de Google Maps para recomendar horarios, consejos de visita, ' +
          'contexto breve de monumentos, cafés o miradores, y alternativas cercanas si te las piden. ' +
          'Estructura tu respuesta con párrafos cortos o viñetas limpias en Markdown. ' +
          'No inventes direcciones ni horarios si no los tienes confirmados.',
        tools: [mapsTool],
        store: false,
      });

      const answer = interaction.output_text?.trim() ?? '';

      const placesByUrl = new Map<string, GuidePlaceLink>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'google_maps_result') {
          const results = Array.isArray(step.result) ? step.result : [];
          for (const item of results) {
            const places = Array.isArray(item?.places) ? item.places : [];
            for (const place of places) {
              if (place?.url && typeof place.url === 'string') {
                placesByUrl.set(place.url, {
                  name: typeof place.name === 'string' && place.name.trim() ? place.name.trim() : 'Ver en Google Maps',
                  url: place.url,
                  reviewSnippets: extractReviewSnippets(place.review_snippets),
                });
              }
            }
          }
        } else if (step.type === 'model_output') {
          const blocks = Array.isArray(step.content) ? step.content : [];
          for (const block of blocks) {
            if (block.type === 'text') {
              const annotations = Array.isArray(block.annotations) ? block.annotations : [];
              for (const ann of annotations) {
                if (
                  ann.type === 'place_citation' &&
                  typeof ann.url === 'string' &&
                  ann.url &&
                  !placesByUrl.has(ann.url)
                ) {
                  placesByUrl.set(ann.url, {
                    name: typeof ann.name === 'string' && ann.name.trim() ? ann.name.trim() : 'Ver en Google Maps',
                    url: ann.url,
                    reviewSnippets: extractReviewSnippets(ann.review_snippets),
                  });
                } else if (
                  ann.type === 'url_citation' &&
                  typeof ann.url === 'string' &&
                  ann.url &&
                  !placesByUrl.has(ann.url)
                ) {
                  placesByUrl.set(ann.url, {
                    name: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : 'Fuente externa',
                    url: ann.url,
                  });
                }
              }
            }
          }
        }
      }

      res.json({
        answer: answer || 'No encontré suficiente información para responder esta pregunta. Prueba especificando un lugar o zona.',
        places: Array.from(placesByUrl.values()).slice(0, 10),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Error en /api/guide:', message);

      const lower = message.toLowerCase();
      if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
        res.status(429).json({
          error: 'Se alcanzó el límite temporal de consultas del guía. Intenta de nuevo en unos momentos.',
        });
        return;
      }
      if (lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
        res.status(403).json({
          error: 'La clave de acceso del asistente no está autorizada o es inválida. Verifica la configuración en Settings > Secrets.',
        });
        return;
      }

      res.status(502).json({
        error: 'No se pudo consultar al guía en este momento. Inténtalo de nuevo.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : {}),
      },
      appType: 'spa',
      plugins: disableHmr
        ? [
            {
              name: 'disable-vite-ws-connect',
              enforce: 'post',
              transform(code: string, id: string) {
                if (id.includes('vite/dist/client/client.mjs') || id === '/@vite/client') {
                  return code
                    .replace(
                      'transport.connect(createHMRHandler(handleMessage));',
                      '/* Vite HMR WebSocket disabled */'
                    )
                    .replace(
                      'setupForwardConsoleHandler(transport, forwardConsole);',
                      '/* Vite console forward disabled */'
                    );
                }
                return null;
              },
            },
          ]
        : [],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor Paseo listo en http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Error al iniciar el servidor:', err);
  process.exit(1);
});
