import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { MapPin, Search, Loader2, X } from 'lucide-react';
import type { TourOrigin } from '../types/tour';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { handleMapsErrorForQuota } from '../lib/quota';

interface PlaceAutocompleteInputProps {
  currentOrigin: TourOrigin | null;
  onSelectOrigin: (origin: TourOrigin) => void;
  placeholder?: string;
}

export function PlaceAutocompleteInput({
  currentOrigin,
  onSelectOrigin,
  placeholder = 'Busca un barrio, plaza o dirección…',
}: PlaceAutocompleteInputProps) {
  const placesLib = useMapsLibrary('places');
  const [inputValue, setInputValue] = useState(currentOrigin?.name ?? '');
  const [open, setOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(open ? inputValue : '', 'es');

  useEffect(() => {
    if (currentOrigin) {
      setInputValue(currentOrigin.name);
    }
  }, [currentOrigin?.id, currentOrigin?.name]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const prediction = suggestion.placePrediction;
      const place = prediction.toPlace();

      setSelecting(true);
      setDetailError(null);
      try {
        await place.fetchFields({
          fields: ['id', 'displayName', 'formattedAddress', 'location'],
        });
        const loc = place.location;
        if (!loc) {
          setDetailError('No se encontraron coordenadas para este lugar.');
          return;
        }
        const latLng = loc as unknown as { lat: number | (() => number); lng: number | (() => number) };
        const lat = typeof latLng.lat === 'function' ? latLng.lat() : Number(latLng.lat);
        const lng = typeof latLng.lng === 'function' ? latLng.lng() : Number(latLng.lng);
        const selectedName =
          place.displayName?.trim() || prediction.mainText?.text || prediction.text.text;

        const nextOrigin: TourOrigin = {
          id: place.id ?? prediction.placeId ?? `${lat.toFixed(5)},${lng.toFixed(5)}`,
          name: selectedName,
          formattedAddress: place.formattedAddress ?? prediction.text.text,
          location: { lat, lng },
        };

        setInputValue(selectedName);
        setOpen(false);
        resetSession();
        onSelectOrigin(nextOrigin);
      } catch (err: unknown) {
        console.error('Error al obtener detalles del punto de partida:', err);
        handleMapsErrorForQuota(err);
        setDetailError('No se pudieron cargar los datos de este lugar. Inténtalo de nuevo.');
      } finally {
        setSelecting(false);
      }
    },
    [placesLib, onSelectOrigin, resetSession]
  );

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3"
          aria-hidden="true"
        />
        <input
          type="text"
          value={inputValue}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setInputValue(e.target.value);
            setDetailError(null);
            setOpen(true);
          }}
          placeholder={placeholder}
          aria-label="Punto de partida del recorrido"
          className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-colors"
        />
        {(isLoading || selecting) ? (
          <Loader2
            className="w-4 h-4 text-blue-600 animate-spin absolute right-3"
            aria-hidden="true"
          />
        ) : inputValue ? (
          <button
            type="button"
            onClick={() => {
              setInputValue('');
              setOpen(true);
              resetSession();
            }}
            aria-label="Limpiar búsqueda"
            className="p-1 text-slate-400 hover:text-slate-700 absolute right-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}
      </div>

      {detailError && (
        <p role="alert" className="mt-1.5 text-xs text-red-700">
          {detailError}
        </p>
      )}

      {open && (error || suggestions.length > 0) && (
        <div
          role="listbox"
          aria-label="Sugerencias de lugares"
          className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden max-h-72 overflow-y-auto"
        >
          {error ? (
            <div className="p-3 text-xs text-slate-700 flex items-center justify-between gap-3">
              <span>No se pudieron cargar sugerencias.</span>
              <button
                type="button"
                onClick={retry}
                className="font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
              >
                Reintentar
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {suggestions.map((suggestion) => {
                const pred = suggestion.placePrediction;
                if (!pred) return null;
                const mainText = pred.mainText?.text || pred.text.text;
                const secondaryText = pred.secondaryText?.text || '';
                return (
                  <li key={pred.placeId || pred.text.text}>
                    <button
                      type="button"
                      onClick={() => {
                        void handleSelectSuggestion(suggestion);
                      }}
                      className="w-full px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none flex items-start gap-2.5 transition-colors"
                    >
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-slate-900 truncate">
                          {mainText}
                        </span>
                        {secondaryText && (
                          <span className="block text-xs text-slate-500 truncate">
                            {secondaryText}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
