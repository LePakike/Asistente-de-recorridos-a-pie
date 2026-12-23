import {
  ArrowDown,
  ArrowUp,
  Coffee,
  ExternalLink,
  Eye,
  Footprints,
  Landmark,
  MessageSquare,
  Plus,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import type { ScheduledStop, TourOrigin, TourPlace } from '../types/tour';
import {
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  formatClockTime,
  formatDistance,
  formatDurationCompact,
} from '../lib/tourPlanner';

interface ItineraryPanelProps {
  origin: TourOrigin;
  startTime: string;
  roundTrip: boolean;
  returnWalkMeters: number;
  returnWalkMinutes: number;
  scheduledStops: ScheduledStop[];
  alternatives: TourPlace[];
  selectedStopId: string | null;
  targetMinutes: number;
  totalDurationMinutes: number;
  loadingPlaces: boolean;
  loadingRoute: boolean;
  onSelectStop: (id: string | null) => void;
  onMoveStop: (index: number, direction: -1 | 1) => void;
  onRemoveStop: (id: string) => void;
  onSwapStop: (stopId: string, replacement: TourPlace) => void;
  onAddAlternative: (place: TourPlace) => void;
  onAdjustVisitMinutes: (stopId: string, delta: number) => void;
  onAskGuideAboutStop: (place: TourPlace) => void;
}

function StopCategoryIcon({ category }: { category: TourPlace['category'] }) {
  if (category === 'cafe') return <Coffee className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />;
  if (category === 'viewpoint') return <Eye className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />;
  return <Landmark className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />;
}

export function ItineraryPanel({
  origin,
  startTime,
  roundTrip,
  returnWalkMeters,
  returnWalkMinutes,
  scheduledStops,
  alternatives,
  selectedStopId,
  targetMinutes,
  totalDurationMinutes,
  loadingPlaces,
  loadingRoute,
  onSelectStop,
  onMoveStop,
  onRemoveStop,
  onSwapStop,
  onAddAlternative,
  onAdjustVisitMinutes,
  onAskGuideAboutStop,
}: ItineraryPanelProps) {
  if (loadingPlaces) {
    return (
      <div className="space-y-4 py-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="animate-pulse flex gap-3 pb-4 border-b border-slate-100">
            <div className="w-7 h-7 rounded-full bg-slate-200 shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-2/3 rounded bg-slate-200" />
              <div className="h-3 w-1/2 rounded bg-slate-100" />
              <div className="h-3 w-3/4 rounded bg-slate-100" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (scheduledStops.length === 0) {
    return (
      <div className="py-10 text-center">
        <p className="font-display text-lg text-slate-900">
          Sin paradas seleccionadas
        </p>
        <p className="text-sm text-slate-500 mt-1 max-w-xs mx-auto">
          Elige al menos una categoría o busca otra zona para secuenciar un recorrido a pie.
        </p>
      </div>
    );
  }

  const overBudgetMinutes = totalDurationMinutes - targetMinutes;

  return (
    <div className="space-y-5">
      {overBudgetMinutes > 15 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
          Este itinerario supera tu tiempo elegido en{' '}
          <span className="font-semibold tabular-nums">
            {formatDurationCompact(overBudgetMinutes)}
          </span>
          . Puedes quitar una parada o reducir su tiempo de visita.
        </div>
      )}

      {/* Origin anchor */}
      <div className="flex items-start gap-3 pb-2 border-b border-slate-100">
        <div className="w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">
          0
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-500 tabular-nums">
            <span>Salida {startTime}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>Punto de partida</span>
          </div>
          <div className="text-sm font-semibold text-slate-900 truncate">{origin.name}</div>
        </div>
      </div>

      {/* Sequenced stops timeline */}
      <ol className="space-y-0">
        {scheduledStops.map((item, idx) => {
          const { place } = item;
          const colors = CATEGORY_COLORS[place.category];
          const isSelected = selectedStopId === place.id;
          const arrivalStr = formatClockTime(startTime, item.arrivalMinutesFromStart);
          const departureStr = formatClockTime(startTime, item.departureMinutesFromStart);
          const sameCategoryAlt = alternatives.find((a) => a.category === place.category);

          return (
            <li key={place.id} className="relative">
              {/* Walking connector leg */}
              <div className="flex items-center gap-2 py-2 pl-2 text-xs text-slate-500">
                <span className="w-px h-4 bg-slate-300 ml-1" aria-hidden="true" />
                <Footprints className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {formatDurationCompact(item.walkFromPrevMinutes)}
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  {formatDistance(item.walkFromPrevMeters)}
                  {!item.isFromRealRoute && !loadingRoute && (
                    <span className="text-slate-400"> (est.)</span>
                  )}
                </span>
              </div>

              {/* Stop row */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelectStop(isSelected ? null : place.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectStop(isSelected ? null : place.id);
                  }
                }}
                className={`rounded-lg p-3 border transition-colors ${
                  isSelected
                    ? 'bg-blue-50/60 border-blue-300'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className="w-6 h-6 rounded-full text-white text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums"
                    style={{ backgroundColor: colors.hex }}
                  >
                    {item.order}
                  </div>

                  <div className="min-w-0 flex-1">
                    {/* Clean unboxed metadata kicker */}
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span className="font-mono font-medium text-slate-700">
                        {arrivalStr}–{departureStr}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <StopCategoryIcon category={place.category} />
                        {place.primaryTypeDisplayName || CATEGORY_LABELS[place.category]}
                      </span>
                      {place.rating !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 text-slate-700 font-medium">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" aria-hidden="true" />
                            {place.rating.toFixed(1)}
                            {place.userRatingCount !== undefined && (
                              <span className="text-slate-400 font-normal ml-0.5">
                                ({place.userRatingCount.toLocaleString('es')})
                              </span>
                            )}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-[15px] font-semibold text-slate-900 mt-1 leading-snug">
                      {place.name}
                    </h3>

                    {place.editorialSummary && (
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed line-clamp-2">
                        {place.editorialSummary}
                      </p>
                    )}

                    {place.openingHoursToday && (
                      <p className="text-[11px] text-slate-500 mt-1 truncate">
                        {place.openingHoursToday}
                      </p>
                    )}

                    {/* Inline actions row */}
                    <div
                      className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Visit duration stepper */}
                      <div className="inline-flex items-center gap-1 text-xs text-slate-600">
                        <button
                          type="button"
                          onClick={() => onAdjustVisitMinutes(place.id, -5)}
                          disabled={place.visitMinutes <= 10}
                          aria-label="Reducir tiempo de visita"
                          className="w-6 h-6 rounded border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center"
                        >
                          −
                        </button>
                        <span className="px-1.5 font-mono tabular-nums text-[11px] text-slate-800">
                          {place.visitMinutes} min
                        </span>
                        <button
                          type="button"
                          onClick={() => onAdjustVisitMinutes(place.id, 5)}
                          disabled={place.visitMinutes >= 90}
                          aria-label="Aumentar tiempo de visita"
                          className="w-6 h-6 rounded border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center"
                        >
                          +
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onAskGuideAboutStop(place)}
                          title="Preguntar al guía sobre esta parada"
                          className="p-1.5 rounded text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                          aria-label={`Preguntar al guía sobre ${place.name}`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                        {sameCategoryAlt && (
                          <button
                            type="button"
                            onClick={() => onSwapStop(place.id, sameCategoryAlt)}
                            title={`Cambiar por ${sameCategoryAlt.name}`}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                            aria-label={`Cambiar ${place.name} por otra opción`}
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onMoveStop(idx, -1)}
                          disabled={idx === 0}
                          title="Subir en el orden"
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 transition-colors"
                          aria-label="Mover parada antes"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveStop(idx, 1)}
                          disabled={idx === scheduledStops.length - 1}
                          title="Bajar en el orden"
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 transition-colors"
                          aria-label="Mover parada después"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {place.googleMapsURI && (
                          <a
                            href={place.googleMapsURI}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir ficha en Google Maps"
                            className="p-1.5 rounded text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                            aria-label={`Abrir ${place.name} en Google Maps`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveStop(place.id)}
                          disabled={scheduledStops.length <= 1}
                          title="Quitar del recorrido"
                          className="p-1.5 rounded text-slate-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-30 transition-colors"
                          aria-label={`Quitar ${place.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Return leg when round-trip is enabled */}
      {roundTrip && scheduledStops.length > 0 && (
        <div className="pt-1">
          <div className="flex items-center gap-2 py-1.5 pl-2 text-xs text-slate-500">
            <span className="w-px h-4 bg-slate-300 ml-1" aria-hidden="true" />
            <Footprints className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {formatDurationCompact(returnWalkMinutes)}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {formatDistance(returnWalkMeters)} de regreso
            </span>
          </div>
          <div className="flex items-start gap-3 pt-2 border-t border-slate-100">
            <div className="w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">
              ↺
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500 tabular-nums">
                Llegada {formatClockTime(startTime, totalDurationMinutes)}
                <span aria-hidden="true" className="mx-1.5">·</span>
                Regreso al inicio
              </div>
              <div className="text-sm font-semibold text-slate-900 truncate">{origin.name}</div>
            </div>
          </div>
        </div>
      )}

      {/* Nearby extra candidates to add */}
      {alternatives.length > 0 && (
        <section className="pt-4 border-t border-slate-200">
          <h4 className="text-xs font-semibold text-slate-700 mb-2.5">
            Alternativas cercanas para sumar ({alternatives.length})
          </h4>
          <ul className="divide-y divide-slate-100">
            {alternatives.slice(0, 6).map((alt) => (
              <li key={alt.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-900 truncate">{alt.name}</div>
                  <div className="text-xs text-slate-500 flex items-center gap-1.5 tabular-nums">
                    <StopCategoryIcon category={alt.category} />
                    <span>{CATEGORY_LABELS[alt.category]}</span>
                    {alt.rating !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>★ {alt.rating.toFixed(1)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{alt.visitMinutes} min</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onAddAlternative(alt)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Añadir</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
