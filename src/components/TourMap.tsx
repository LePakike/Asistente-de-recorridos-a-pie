import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Navigation, Coffee, Landmark, Eye, Star } from 'lucide-react';
import type {
  LatLngPoint,
  RouteLegInfo,
  RouteSummary,
  TourOrigin,
  TourPlace,
} from '../types/tour';
import { CATEGORY_COLORS, CATEGORY_LABELS, formatDurationCompact } from '../lib/tourPlanner';
import { handleMapsErrorForQuota } from '../lib/quota';

interface TourMapProps {
  origin: TourOrigin;
  stops: TourPlace[];
  roundTrip: boolean;
  selectedStopId: string | null;
  onSelectStop: (stopId: string | null) => void;
  onRouteComputed: (summary: RouteSummary | null) => void;
  onRouteError: (message: string | null) => void;
  onRouteLoading: (loading: boolean) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function serializePoint(pt: LatLngPoint): string {
  return `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}`;
}

function parseDurationSeconds(durationMillis: unknown, durationStr: unknown): number {
  if (typeof durationMillis === 'number' && Number.isFinite(durationMillis)) {
    return Math.round(durationMillis / 1000);
  }
  if (typeof durationStr === 'string') {
    const num = Number.parseFloat(durationStr.replace(/s$/i, ''));
    if (Number.isFinite(num)) return Math.round(num);
  }
  return 0;
}

interface RouteOverlayProps {
  origin: TourOrigin;
  stops: TourPlace[];
  roundTrip: boolean;
  onRouteComputed: (summary: RouteSummary | null) => void;
  onRouteError: (message: string | null) => void;
  onRouteLoading: (loading: boolean) => void;
}

function WalkingRouteOverlay({
  origin,
  stops,
  roundTrip,
  onRouteComputed,
  onRouteError,
  onRouteLoading,
}: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);

  const originRef = useRef(origin);
  const stopsRef = useRef(stops);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onRouteErrorRef = useRef(onRouteError);
  const onRouteLoadingRef = useRef(onRouteLoading);

  useEffect(() => {
    originRef.current = origin;
    stopsRef.current = stops;
    onRouteComputedRef.current = onRouteComputed;
    onRouteErrorRef.current = onRouteError;
    onRouteLoadingRef.current = onRouteLoading;
  });

  const originKey = serializePoint(origin.location);
  const stopsKey = stops.map((s) => `${s.id}@${serializePoint(s.location)}`).join('|');
  const roundTripKey = roundTrip ? 'rt' : 'ow';

  useEffect(() => {
    if (!map || !routesLib) return;

    if (!stopsKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onRouteComputedRef.current(null);
      onRouteErrorRef.current(null);
      onRouteLoadingRef.current(false);
      map.panTo(originRef.current.location);
      map.setZoom(14);
      return;
    }

    const requestKey = `${originKey}=>${stopsKey}:${roundTripKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onRouteLoadingRef.current(false);
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const currentStops = stopsRef.current;
      const currentOrigin = originRef.current;
      const destLocation = roundTrip
        ? currentOrigin.location
        : currentStops[currentStops.length - 1].location;
      const intermediateStops = roundTrip ? currentStops : currentStops.slice(0, -1);

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: currentOrigin.location,
        destination: destLocation,
        ...(intermediateStops.length > 0
          ? {
              intermediates: intermediateStops.map((s) => ({
                location: s.location,
              })),
            }
          : {}),
        travelMode: 'WALKING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onRouteErrorRef.current(null);
    onRouteLoadingRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onRouteLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          onRouteComputedRef.current(null);
          onRouteErrorRef.current('No se encontró una ruta peatonal para estas paradas.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#1d4ed8',
            strokeOpacity: 0.9,
            strokeWeight: 5,
            geodesic: true,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, {
            top: 64,
            right: 48,
            bottom: 64,
            left: 48,
          });
        }

        const currentStops = stopsRef.current;
        const currentOrigin = originRef.current;
        const rawLegs = Array.isArray(primaryRoute.legs) ? primaryRoute.legs : [];
        const legs: RouteLegInfo[] = rawLegs.map((leg, idx) => {
          const fromId = idx === 0 ? currentOrigin.id : currentStops[idx - 1]?.id ?? '';
          const toId =
            idx < currentStops.length ? currentStops[idx].id : currentOrigin.id;
          const legObj = leg as unknown as {
            distanceMeters?: number;
            durationMillis?: number;
            duration?: string;
          };
          return {
            fromId,
            toId,
            distanceMeters: typeof legObj.distanceMeters === 'number' ? legObj.distanceMeters : 0,
            durationSeconds: parseDurationSeconds(legObj.durationMillis, legObj.duration),
          };
        });

        const totalDistanceMeters =
          typeof primaryRoute.distanceMeters === 'number'
            ? primaryRoute.distanceMeters
            : legs.reduce((sum, l) => sum + l.distanceMeters, 0);
        const totalWalkSeconds =
          typeof primaryRoute.durationMillis === 'number'
            ? Math.round(primaryRoute.durationMillis / 1000)
            : legs.reduce((sum, l) => sum + l.durationSeconds, 0);

        onRouteComputedRef.current({
          totalDistanceMeters,
          totalWalkSeconds,
          legs,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onRouteLoadingRef.current(false);
        onRouteComputedRef.current(null);
        console.error('Error al calcular la ruta peatonal:', err);
        const isQuota = handleMapsErrorForQuota(err);
        onRouteErrorRef.current(
          isQuota
            ? 'Se alcanzó el límite de solicitudes de rutas. Mostrando estimaciones de distancia.'
            : 'No se pudo trazar la ruta peatonal en este momento.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, stopsKey, roundTripKey, roundTrip]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

interface StopMarkerProps {
  stop: TourPlace;
  order: number;
  selected: boolean;
  onSelect: (id: string | null) => void;
}

function CategoryGlyph({ category }: { category: TourPlace['category'] }) {
  if (category === 'cafe') return <Coffee className="w-3 h-3" aria-hidden="true" />;
  if (category === 'viewpoint') return <Eye className="w-3 h-3" aria-hidden="true" />;
  return <Landmark className="w-3 h-3" aria-hidden="true" />;
}

function StopMarkerWithInfo({ stop, order, selected, onSelect }: StopMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = CATEGORY_COLORS[stop.category];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={stop.location}
        title={`${order}. ${stop.name}`}
        zIndex={selected ? 50 : 20 + order}
        onClick={() => onSelect(selected ? null : stop.id)}
      >
        <div
          className={`flex items-center gap-1 px-2 py-1 rounded-full text-white font-semibold text-xs shadow-md border-2 border-white transition-transform duration-150 ${
            selected ? 'scale-115 ring-2 ring-blue-600/35' : 'hover:scale-105'
          }`}
          style={{ backgroundColor: colors.hex }}
        >
          <span className="tabular-nums font-mono leading-none">{order}</span>
          <CategoryGlyph category={stop.category} />
        </div>
      </AdvancedMarker>

      {selected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={270}
          onCloseClick={() => onSelect(null)}
        >
          <div className="p-0.5 text-slate-900 font-sans">
            {stop.photoUrl && (
              <div className="mb-2 rounded-md overflow-hidden bg-slate-100 h-28 w-full">
                <img
                  src={stop.photoUrl}
                  alt={stop.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
              <span>Parada {order}</span>
              <span aria-hidden="true">·</span>
              <span>{CATEGORY_LABELS[stop.category]}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDurationCompact(stop.visitMinutes)}</span>
            </div>
            <h3 className="text-sm font-semibold text-slate-900 mt-0.5 leading-snug">
              {stop.name}
            </h3>
            {stop.rating !== undefined && (
              <div className="mt-1 flex items-center gap-1 text-xs text-slate-700 tabular-nums">
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                <span className="font-medium">{stop.rating.toFixed(1)}</span>
                {stop.userRatingCount !== undefined && (
                  <span className="text-slate-500">({stop.userRatingCount.toLocaleString('es')})</span>
                )}
              </div>
            )}
            {stop.formattedAddress && (
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {stop.formattedAddress}
              </p>
            )}
            {stop.googleMapsURI && (
              <a
                href={stop.googleMapsURI}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <span>Ver en Google Maps</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function TourMap({
  origin,
  stops,
  roundTrip,
  selectedStopId,
  onSelectStop,
  onRouteComputed,
  onRouteError,
  onRouteLoading,
}: TourMapProps) {
  const [originMarkerRef, originMarker] = useAdvancedMarkerRef();
  const [showOriginInfo, setShowOriginInfo] = useState(false);

  return (
    <div className="relative w-full h-full min-h-[380px] bg-slate-100">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={origin.location}
        defaultZoom={14}
        gestureHandling="greedy"
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="w-full h-full"
      >
        <WalkingRouteOverlay
          origin={origin}
          stops={stops}
          roundTrip={roundTrip}
          onRouteComputed={onRouteComputed}
          onRouteError={onRouteError}
          onRouteLoading={onRouteLoading}
        />

        {/* Origin Marker */}
        <AdvancedMarker
          ref={originMarkerRef}
          position={origin.location}
          title={`Inicio: ${origin.name}`}
          zIndex={40}
          onClick={() => setShowOriginInfo((v) => !v)}
        >
          <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900 text-white text-xs font-semibold border-2 border-white shadow-md">
            <Navigation className="w-3 h-3" aria-hidden="true" />
            <span>Inicio</span>
          </div>
        </AdvancedMarker>

        {showOriginInfo && originMarker && (
          <InfoWindow
            anchor={originMarker}
            maxWidth={220}
            onCloseClick={() => setShowOriginInfo(false)}
          >
            <div className="p-0.5 text-slate-900 font-sans">
              <div className="text-[11px] font-medium text-slate-500">Punto de partida</div>
              <div className="text-sm font-semibold mt-0.5">{origin.name}</div>
              {origin.formattedAddress && (
                <div className="text-xs text-slate-600 mt-1">{origin.formattedAddress}</div>
              )}
            </div>
          </InfoWindow>
        )}

        {/* Sequenced Stop Markers */}
        {stops.map((stop, idx) => (
          <StopMarkerWithInfo
            key={stop.id}
            stop={stop}
            order={idx + 1}
            selected={selectedStopId === stop.id}
            onSelect={onSelectStop}
          />
        ))}
      </GoogleMap>

      {/* Quiet bottom-left map legend */}
      <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-3 px-3 py-1.5 rounded-lg bg-white/95 border border-slate-200 shadow-sm text-[11px] font-medium text-slate-700 backdrop-blur-sm">
        <span className="inline-flex items-center gap-1">
          <Landmark className="w-3 h-3 text-blue-700" aria-hidden="true" />
          Monumentos
        </span>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1">
          <Coffee className="w-3 h-3 text-amber-700" aria-hidden="true" />
          Cafés
        </span>
        <span aria-hidden="true" className="text-slate-300">·</span>
        <span className="inline-flex items-center gap-1">
          <Eye className="w-3 h-3 text-emerald-700" aria-hidden="true" />
          Miradores
        </span>
      </div>
    </div>
  );
}
