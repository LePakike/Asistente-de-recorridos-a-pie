import { Trash2, ArrowRight, Bookmark } from 'lucide-react';
import type { SavedTourBlueprint } from '../types/tour';
import { formatDurationCompact, PACE_LABELS } from '../lib/tourPlanner';

interface SavedToursPanelProps {
  savedTours: SavedTourBlueprint[];
  onLoadTour: (blueprint: SavedTourBlueprint) => void;
  onDeleteTour: (id: string) => void;
}

export function SavedToursPanel({
  savedTours,
  onLoadTour,
  onDeleteTour,
}: SavedToursPanelProps) {
  if (savedTours.length === 0) {
    return (
      <div className="py-10 text-center">
        <Bookmark className="w-6 h-6 text-slate-300 mx-auto mb-2" aria-hidden="true" />
        <p className="font-display text-lg text-slate-900">Aún no has guardado paseos</p>
        <p className="text-sm text-slate-500 mt-1 max-w-xs mx-auto">
          Usa el botón «Guardar» en la barra superior para conservar tus recorridos favoritos y volver a abrirlos con datos actualizados.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-200">
      {savedTours.map((tour) => {
        const formattedDate = (() => {
          try {
            return new Date(tour.createdAt).toLocaleDateString('es-ES', {
              day: 'numeric',
              month: 'short',
            });
          } catch {
            return '';
          }
        })();

        return (
          <li key={tour.id} className="py-3.5 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h4 className="text-sm font-semibold text-slate-900 truncate">{tour.title}</h4>
              <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 tabular-nums">
                <span>{formatDurationCompact(tour.durationMinutes)}</span>
                <span aria-hidden="true">·</span>
                <span>{PACE_LABELS[tour.pace]}</span>
                <span aria-hidden="true">·</span>
                <span>{tour.stopIds.length} paradas</span>
                {formattedDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{formattedDate}</span>
                  </>
                )}
              </div>
              {tour.stopNames.length > 0 && (
                <p className="mt-1 text-xs text-slate-600 line-clamp-1">
                  {tour.stopNames.join(' → ')}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onLoadTour(tour)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <span>Abrir</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteTour(tour.id)}
                aria-label={`Eliminar ${tour.title}`}
                className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
