import { FormEvent, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { ExternalLink, Loader2, MapPin, Send } from 'lucide-react';
import type { GuideMessage, TourOrigin, TourPlace } from '../types/tour';
import { CATEGORY_LABELS } from '../lib/tourPlanner';

interface GuidePanelProps {
  origin: TourOrigin;
  stops: TourPlace[];
  durationMinutes: number;
  messages: GuideMessage[];
  pendingQuestion: string | null;
  onConsumePendingQuestion: () => void;
  onSendMessage: (question: string) => Promise<void>;
  isSending: boolean;
}

const QUICK_PROMPTS = [
  '¿Qué orden me conviene si quiero ver el atardecer en un mirador?',
  '¿Dónde puedo probar un buen café de especialidad cerca del recorrido?',
  'Resume la historia esencial de las paradas actuales en 4 puntos.',
  '¿Qué consejo práctico debo saber para caminar por esta zona hoy?',
];

export function GuidePanel({
  origin,
  stops,
  durationMinutes,
  messages,
  pendingQuestion,
  onConsumePendingQuestion,
  onSendMessage,
  isSending,
}: GuidePanelProps) {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pendingQuestion) {
      onConsumePendingQuestion();
      void onSendMessage(pendingQuestion);
    }
  }, [pendingQuestion, onConsumePendingQuestion, onSendMessage]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isSending]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || isSending) return;
    setDraft('');
    void onSendMessage(cleaned);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="pb-3 border-b border-slate-100">
        <p className="text-xs text-slate-600 leading-relaxed">
          Consulta consejos reales sobre{' '}
          <span className="font-medium text-slate-900">{origin.name}</span>, horarios, cafés y
          contexto histórico de tus{' '}
          <span className="tabular-nums font-medium text-slate-900">{stops.length}</span> paradas (
          <span className="tabular-nums">{(durationMinutes / 60).toFixed(1)} h</span>).
        </p>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto scroll-subtle py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-500">Sugerencias rápidas</p>
            <div className="space-y-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isSending}
                  onClick={() => void onSendMessage(prompt)}
                  className="w-full text-left px-3 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs text-slate-800 transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
            {stops.length > 0 && (
              <div className="pt-2">
                <p className="text-xs text-slate-400">
                  Paradas activas: {stops.map((s) => `${s.name} (${CATEGORY_LABELS[s.category]})`).join(' · ')}
                </p>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.role === 'user'
                  ? 'ml-8 rounded-lg bg-slate-900 text-white px-3.5 py-2.5 text-sm'
                  : msg.error
                    ? 'rounded-lg bg-red-50 border border-red-200 text-red-900 px-3.5 py-2.5 text-sm'
                    : 'rounded-lg bg-slate-50 border border-slate-200 text-slate-800 px-3.5 py-3 text-sm'
              }
            >
              {msg.role === 'user' ? (
                <p className="leading-relaxed">{msg.text}</p>
              ) : (
                <>
                  <div className="guide-prose text-[13px] leading-relaxed">
                    <ReactMarkdown
                      components={{
                        a: ({ href, children }) => (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-700 underline underline-offset-2"
                          >
                            {children}
                          </a>
                        ),
                      }}
                    >
                      {msg.text}
                    </ReactMarkdown>
                  </div>

                  {msg.places && msg.places.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/80 space-y-2">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Fuentes verificadas en Google Maps
                      </p>
                      <ul className="space-y-1.5">
                        {msg.places.map((p) => (
                          <li key={p.url} className="text-xs">
                            <a
                              href={p.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"
                            >
                              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{p.name}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                            {p.reviewSnippets && p.reviewSnippets.length > 0 && (
                              <p className="text-[11px] text-slate-500 pl-4.5 mt-0.5 line-clamp-2 italic">
                                “{p.reviewSnippets[0]}”
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          ))
        )}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-slate-500 px-1 py-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
            <span>Consultando datos actualizados en Google Maps…</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input form */}
      <form onSubmit={handleSubmit} className="pt-3 border-t border-slate-200 flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Pregunta sobre horarios, cafés o rutas…"
          aria-label="Pregunta para el guía urbano"
          disabled={isSending}
          className="flex-1 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={isSending || !draft.trim()}
          aria-label="Enviar pregunta"
          className="h-10 px-3.5 rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-40 transition-colors flex items-center justify-center shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
