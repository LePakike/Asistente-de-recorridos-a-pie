import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Bookmark,
  Check,
  Clock,
  Coffee,
  Crosshair,
  ExternalLink,
  Eye,
  Landmark,
  Loader2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type {
  GuideMessage,
  RouteSummary,
  SavedTourBlueprint,
  StopCategory,
  TourOrigin,
  TourPlace,
  WalkingPace,
} from './types/tour';
import {
  buildGoogleMapsWalkingUrl,
  buildOptimalSequence,
  buildSchedule,
  CATEGORY_PLURAL_LABELS,
  formatClockTime,
  formatDistance,
  formatDurationCompact,
  getDefaultStartTime,
  PACE_LABELS,
  PRESET_CITIES,
} from './lib/tourPlanner';
import { fetchNearbyTourCandidates } from './lib/placesService';
import { deleteSavedTour, loadSavedTours, saveTourBlueprint } from './lib/storage';
import { PlaceAutocompleteInput } from './components/PlaceAutocompleteInput';
import { TourMap } from './components/TourMap';
import { ItineraryPanel } from './components/ItineraryPanel';
import { GuidePanel } from './components/GuidePanel';
import { SavedToursPanel } from './components/SavedToursPanel';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

const DURATION_OPTIONS = [120, 180, 240, 300];
const PACE_OPTIONS: WalkingPace[] = ['relaxed', 'normal', 'brisk'];
const ALL_CATEGORIES: StopCategory[] = ['landmark', 'cafe', 'viewpoint'];

type SidebarTab = 'itinerary' | 'guide' | 'saved';

const DEFAULT_ORIGIN: TourOrigin = {
  id: PRESET_CITIES[0].id,
  name: 'Puerta del Sol, Madrid',
  formattedAddress: PRESET_CITIES[0].address,
  location: PRESET_CITIES[0].location,
};

function PlannerWorkspace() {
  const placesLib = useMapsLibrary('places');

  const [activeTab, setActiveTab] = useState<SidebarTab>('itinerary');
  const [origin, setOrigin] = useState<TourOrigin>(DEFAULT_ORIGIN);
  const [durationMinutes, setDurationMinutes] = useState<number>(180);
  const [pace, setPace] = useState<WalkingPace>('normal');
  const [startTime, setStartTime] = useState<string>(() => getDefaultStartTime());
  const [roundTrip, setRoundTrip] = useState<boolean>(true);
  const [enabledCategories, setEnabledCategories] = useState<StopCategory[]>(ALL_CATEGORIES);

  const [candidates, setCandidates] = useState<TourPlace[]>([]);
  const [stops, setStops] = useState<TourPlace[]>([]);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);

  const [loadingPlaces, setLoadingPlaces] = useState<boolean>(false);
  const [loadingRoute, setLoadingRoute] = useState<boolean>(false);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [placesWarnings, setPlacesWarnings] = useState<string[]>([]);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [locating, setLocating] = useState<boolean>(false);

  const [guideMessages, setGuideMessages] = useState<GuideMessage[]>([]);
  const [guideSending, setGuideSending] = useState<boolean>(false);
  const [pendingGuideQuestion, setPendingGuideQuestion] = useState<string | null>(null);

  const [savedTours, setSavedTours] = useState<SavedTourBlueprint[]>(() => loadSavedTours());
  const [justSaved, setJustSaved] = useState<boolean>(false);
  const [mobileShowMap, setMobileShowMap] = useState<boolean>(false);

  const lastFetchKeyRef = useRef<string | null>(null);
  const pendingBlueprintStopsRef = useRef<string[] | null>(null);

  // Use a primitive bucket for fetch radius so switching 180 <-> 240 reuses cached candidates if already fetched with wide radius
  const fetchRadiusBucket = durationMinutes >= 240 ? 'wide' : 'std';
  const originLat = origin.location.lat;
  const originLng = origin.location.lng;

  const loadCandidatesForOrigin = useCallback(
    async (
      targetOrigin: TourOrigin,
      targetDuration: number,
      targetPace: WalkingPace,
      targetCategories: StopCategory[],
      targetRoundTrip: boolean,
      forceRefresh = false
    ) => {
      if (!placesLib) return;
      const bucket = targetDuration >= 240 ? 'wide' : 'std';
      const key = `${targetOrigin.location.lat.toFixed(4)},${targetOrigin.location.lng.toFixed(4)}:${bucket}`;
      if (!forceRefresh && lastFetchKeyRef.current === key) {
        return;
      }
      lastFetchKeyRef.current = key;
      setLoadingPlaces(true);
      setPlacesError(null);
      setPlacesWarnings([]);
      setRouteSummary(null);
      setRouteError(null);

      try {
        const result = await fetchNearbyTourCandidates(
          placesLib,
          targetOrigin.location,
          targetDuration
        );
        setCandidates(result.places);
        setPlacesWarnings(result.warnings);

        const blueprintIds = pendingBlueprintStopsRef.current;
        pendingBlueprintStopsRef.current = null;

        let nextStops: TourPlace[];
        if (blueprintIds && blueprintIds.length > 0) {
          const byId = new Map(result.places.map((p) => [p.id, p]));
          const matched = blueprintIds.map((id) => byId.get(id)).filter((p): p is TourPlace => Boolean(p));
          nextStops =
            matched.length > 0
              ? matched
              : buildOptimalSequence(targetOrigin.location, result.places, {
                  durationMinutes: targetDuration,
                  pace: targetPace,
                  enabledCategories: targetCategories,
                  roundTrip: targetRoundTrip,
                });
        } else {
          nextStops = buildOptimalSequence(targetOrigin.location, result.places, {
            durationMinutes: targetDuration,
            pace: targetPace,
            enabledCategories: targetCategories,
            roundTrip: targetRoundTrip,
          });
        }

        setStops(nextStops);
        setSelectedStopId(null);
      } catch (err: unknown) {
        console.error('Error cargando lugares cercanos:', err);
        setCandidates([]);
        setStops([]);
        setPlacesError(
          err instanceof Error
            ? err.message
            : 'No se pudieron obtener lugares cercanos en Google Maps.'
        );
      } finally {
        setLoadingPlaces(false);
      }
    },
    [placesLib]
  );

  // Trigger real-time Places API (New) lookup when Places library loads or origin/radius bucket changes
  useEffect(() => {
    if (!placesLib) return;
    void loadCandidatesForOrigin(
      origin,
      durationMinutes,
      pace,
      enabledCategories,
      roundTrip
    );
    // Intentionally track primitive location & bucket keys to avoid infinite loops
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placesLib, originLat, originLng, fetchRadiusBucket]);

  const resequence = useCallback(
    (
      nextDuration: number,
      nextPace: WalkingPace,
      nextCategories: StopCategory[],
      nextRoundTrip: boolean,
      sourceCandidates: TourPlace[] = candidates
    ) => {
      if (sourceCandidates.length === 0) return;
      const sequenced = buildOptimalSequence(origin.location, sourceCandidates, {
        durationMinutes: nextDuration,
        pace: nextPace,
        enabledCategories: nextCategories,
        roundTrip: nextRoundTrip,
      });
      setStops(sequenced);
      setRouteSummary(null);
      setSelectedStopId(null);
    },
    [candidates, origin.location]
  );

  const handleDurationChange = (nextDuration: number) => {
    setDurationMinutes(nextDuration);
    resequence(nextDuration, pace, enabledCategories, roundTrip);
  };

  const handlePaceChange = (nextPace: WalkingPace) => {
    setPace(nextPace);
    resequence(durationMinutes, nextPace, enabledCategories, roundTrip);
  };

  const handleRoundTripToggle = () => {
    const next = !roundTrip;
    setRoundTrip(next);
    setRouteSummary(null);
  };

  const handleToggleCategory = (cat: StopCategory) => {
    const exists = enabledCategories.includes(cat);
    let next: StopCategory[];
    if (exists) {
      if (enabledCategories.length === 1) return; // Always keep at least one active category
      next = enabledCategories.filter((c) => c !== cat);
    } else {
      next = [...enabledCategories, cat];
    }
    setEnabledCategories(next);
    resequence(durationMinutes, pace, next, roundTrip);
  };

  const handleSelectOrigin = useCallback((nextOrigin: TourOrigin) => {
    setOrigin(nextOrigin);
    setGuideMessages([]);
    setSelectedStopId(null);
    setRouteSummary(null);
    setActiveTab('itinerary');
  }, []);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setPlacesError('Tu navegador no admite geolocalización.');
      return;
    }
    setLocating(true);
    setPlacesError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        handleSelectOrigin({
          id: `geo-${lat.toFixed(4)},${lng.toFixed(4)}`,
          name: 'Mi ubicación actual',
          formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          location: { lat, lng },
        });
      },
      (err) => {
        setLocating(false);
        console.warn('Geolocalización rechazada o no disponible:', err);
        setPlacesError(
          'No pudimos obtener tu ubicación. Permite el acceso o busca un barrio manualmente.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleMoveStop = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= stops.length) return;
    const next = [...stops];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setStops(next);
    setRouteSummary(null);
  };

  const handleRemoveStop = (id: string) => {
    setStops((prev) => prev.filter((s) => s.id !== id));
    if (selectedStopId === id) setSelectedStopId(null);
    setRouteSummary(null);
  };

  const handleSwapStop = (stopId: string, replacement: TourPlace) => {
    setStops((prev) => prev.map((s) => (s.id === stopId ? replacement : s)));
    setSelectedStopId(replacement.id);
    setRouteSummary(null);
  };

  const handleAddAlternative = (place: TourPlace) => {
    setStops((prev) => (prev.some((s) => s.id === place.id) ? prev : [...prev, place]));
    setRouteSummary(null);
  };

  const handleAdjustVisitMinutes = (stopId: string, delta: number) => {
    setStops((prev) =>
      prev.map((s) =>
        s.id === stopId
          ? { ...s, visitMinutes: Math.max(10, Math.min(90, s.visitMinutes + delta)) }
          : s
      )
    );
  };

  const handleRegenerate = () => {
    if (candidates.length > 0) {
      resequence(durationMinutes, pace, enabledCategories, roundTrip);
    } else {
      void loadCandidatesForOrigin(
        origin,
        durationMinutes,
        pace,
        enabledCategories,
        roundTrip,
        true
      );
    }
  };

  const handleSaveCurrentTour = () => {
    if (stops.length === 0) return;
    const blueprint: SavedTourBlueprint = {
      id: `tour-${Date.now()}`,
      title: `Paseo por ${origin.name}`,
      origin,
      durationMinutes,
      pace,
      startTime,
      roundTrip,
      enabledCategories,
      stopIds: stops.map((s) => s.id),
      stopNames: stops.map((s) => s.name),
      createdAt: new Date().toISOString(),
    };
    const next = saveTourBlueprint(blueprint);
    setSavedTours(next);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const handleLoadSavedTour = (blueprint: SavedTourBlueprint) => {
    pendingBlueprintStopsRef.current = blueprint.stopIds;
    setDurationMinutes(blueprint.durationMinutes);
    setPace(blueprint.pace);
    setStartTime(blueprint.startTime);
    setRoundTrip(blueprint.roundTrip);
    setEnabledCategories(blueprint.enabledCategories);
    lastFetchKeyRef.current = null;
    setOrigin(blueprint.origin);
    setActiveTab('itinerary');
  };

  const handleDeleteSavedTour = (id: string) => {
    setSavedTours(deleteSavedTour(id));
  };

  const handleSendGuideMessage = useCallback(
    async (question: string) => {
      const userMsg: GuideMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: question,
      };
      setGuideMessages((prev) => [...prev, userMsg]);
      setGuideSending(true);

      try {
        const res = await fetch('/api/guide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            latitude: origin.location.lat,
            longitude: origin.location.lng,
            originName: origin.name,
            durationMinutes,
            stops: stops.map((s) => ({ name: s.name, category: s.category })),
          }),
        });
        const data = (await res.json()) as {
          answer?: string;
          places?: GuideMessage['places'];
          error?: string;
        };

        if (!res.ok) {
          setGuideMessages((prev) => [
            ...prev,
            {
              id: `e-${Date.now()}`,
              role: 'assistant',
              text: data.error || 'No se pudo consultar al guía en este momento.',
              error: true,
            },
          ]);
          return;
        }

        setGuideMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.answer || 'No hay respuesta disponible.',
            places: data.places ?? [],
          },
        ]);
      } catch (err) {
        console.error('Error consultando /api/guide:', err);
        setGuideMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: 'No se pudo conectar con el servidor del guía. Inténtalo de nuevo.',
            error: true,
          },
        ]);
      } finally {
        setGuideSending(false);
      }
    },
    [origin, durationMinutes, stops]
  );

  const handleAskGuideAboutStop = (place: TourPlace) => {
    setActiveTab('guide');
    setMobileShowMap(false);
    setPendingGuideQuestion(
      `Cuéntame qué hace especial a "${place.name}" y dame un consejo práctico para visitarlo durante este recorrido a pie.`
    );
  };

  const stopIdSet = useMemo(() => new Set(stops.map((s) => s.id)), [stops]);
  const alternatives = useMemo(
    () =>
      candidates.filter(
        (c) => !stopIdSet.has(c.id) && enabledCategories.includes(c.category)
      ),
    [candidates, stopIdSet, enabledCategories]
  );

  const schedule = useMemo(
    () => buildSchedule(origin, stops, pace, routeSummary, roundTrip),
    [origin, stops, pace, routeSummary, roundTrip]
  );

  const googleMapsExportUrl = useMemo(
    () => buildGoogleMapsWalkingUrl(origin, stops, roundTrip),
    [origin, stops, roundTrip]
  );

  const endClockTime = formatClockTime(startTime, schedule.totalDurationMinutes);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Top Bar — clean 3-zone contract */}
      <header className="h-14 shrink-0 px-4 lg:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 z-20">
        {/* Zone 1: Brand wordmark */}
        <div className="font-display text-xl font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Paseo
        </div>

        {/* Zone 2: Clean single-line typography navigation */}
        <nav
          aria-label="Secciones"
          className="flex items-center gap-6 text-sm font-medium h-full"
        >
          <button
            type="button"
            onClick={() => {
              setActiveTab('itinerary');
              setMobileShowMap(false);
            }}
            className={`h-full border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'itinerary'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Itinerario
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('guide');
              setMobileShowMap(false);
            }}
            className={`h-full border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'guide'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Guía
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('saved');
              setMobileShowMap(false);
            }}
            className={`h-full border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'saved'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            Guardados{savedTours.length > 0 ? ` (${savedTours.length})` : ''}
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <a
          href={googleMapsExportUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <span>Abrir en Maps</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </header>

      {/* Main split workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        {/* Mobile toggle strip */}
        <div className="lg:hidden shrink-0 px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileShowMap(false)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              !mobileShowMap ? 'bg-white text-slate-900 shadow-sm border border-slate-200' : 'text-slate-600'
            }`}
          >
            Lista y guía
          </button>
          <button
            type="button"
            onClick={() => setMobileShowMap(true)}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              mobileShowMap ? 'bg-white text-slate-900 shadow-sm border border-slate-200' : 'text-slate-600'
            }`}
          >
            Mapa ({stops.length})
          </button>
        </div>

        {/* Left planning & content panel */}
        <aside
          className={`${
            mobileShowMap ? 'hidden lg:flex' : 'flex'
          } w-full lg:w-[440px] xl:w-[476px] shrink-0 flex-col bg-white border-r border-slate-200 min-h-0 flex-1 lg:flex-none`}
        >
          {/* Compact Tour Controls */}
          <div className="p-4 border-b border-slate-200 space-y-3 shrink-0 bg-slate-50/60">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <PlaceAutocompleteInput
                  currentOrigin={origin}
                  onSelectOrigin={handleSelectOrigin}
                />
              </div>
              <button
                type="button"
                onClick={handleUseMyLocation}
                disabled={locating}
                title="Usar mi ubicación actual"
                aria-label="Usar mi ubicación actual"
                className="h-10 w-10 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 disabled:opacity-50 transition-colors"
              >
                {locating ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                ) : (
                  <Crosshair className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Quick city links (no pills) */}
            <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap text-xs text-slate-500">
              {PRESET_CITIES.map((city, i) => {
                const isActive = origin.id === city.id;
                return (
                  <span key={city.id} className="inline-flex items-center gap-2.5">
                    {i > 0 && <span aria-hidden="true" className="text-slate-300">·</span>}
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectOrigin({
                          id: city.id,
                          name: city.address.split(',')[0] + ', ' + city.label,
                          formattedAddress: city.address,
                          location: city.location,
                        })
                      }
                      className={`hover:text-slate-900 transition-colors whitespace-nowrap ${
                        isActive ? 'text-blue-700 font-semibold underline underline-offset-2' : ''
                      }`}
                    >
                      {city.label}
                    </button>
                  </span>
                );
              })}
            </div>

            {/* Duration segmented control + Start time */}
            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Tiempo disponible"
                className="flex-1 flex items-center p-0.5 rounded-lg bg-slate-200/75"
              >
                {DURATION_OPTIONS.map((mins) => {
                  const active = durationMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => handleDurationChange(mins)}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md tabular-nums transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mins / 60} h
                    </button>
                  );
                })}
              </div>

              <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 shrink-0">
                <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value || '10:00')}
                  aria-label="Hora de inicio"
                  className="bg-transparent font-mono tabular-nums text-xs text-slate-900 focus:outline-none w-[58px]"
                />
              </label>
            </div>

            {/* Categories + Pace + Round trip */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {ALL_CATEGORIES.map((cat) => {
                  const active = enabledCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => handleToggleCategory(cat)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {cat === 'landmark' && <Landmark className="w-3 h-3" aria-hidden="true" />}
                      {cat === 'cafe' && <Coffee className="w-3 h-3" aria-hidden="true" />}
                      {cat === 'viewpoint' && <Eye className="w-3 h-3" aria-hidden="true" />}
                      <span>{CATEGORY_PLURAL_LABELS[cat]}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <select
                  value={pace}
                  onChange={(e) => handlePaceChange(e.target.value as WalkingPace)}
                  aria-label="Ritmo al caminar"
                  className="h-7 px-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:border-blue-600"
                >
                  {PACE_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      Ritmo {PACE_LABELS[p].toLowerCase()}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleRoundTripToggle}
                  aria-pressed={roundTrip}
                  title="Volver al punto de partida"
                  className={`h-7 px-2 rounded-md border text-xs inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                    roundTrip
                      ? 'bg-blue-50 border-blue-200 text-blue-800 font-medium'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Circular</span>
                </button>
              </div>
            </div>
          </div>

          {/* Summary metrics bar (tabular figures, clean hairline) */}
          <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-slate-600 flex items-center flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
              <span className="font-semibold text-slate-900">
                {formatDurationCompact(schedule.totalDurationMinutes)}
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>{formatDistance(schedule.totalDistanceMeters)} a pie</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-mono text-[11px] text-slate-500">
                {startTime}–{endClockTime}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={loadingPlaces}
                title="Reordenar y recalcular secuencia"
                aria-label="Reordenar recorrido"
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPlaces ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleSaveCurrentTour}
                disabled={stops.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                {justSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Guardado</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Guardar</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Alerts / errors */}
          {(placesError || routeError || placesWarnings.length > 0) && (
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 space-y-1 shrink-0">
              {placesError && <p role="alert">{placesError}</p>}
              {routeError && <p role="alert">{routeError}</p>}
              {placesWarnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
          )}

          {/* Scrollable tab content */}
          <div className="flex-1 min-h-0 px-4 py-4 overflow-y-auto scroll-subtle flex flex-col">
            {activeTab === 'itinerary' && (
              <ItineraryPanel
                origin={origin}
                startTime={startTime}
                roundTrip={roundTrip}
                returnWalkMeters={schedule.returnWalkMeters}
                returnWalkMinutes={schedule.returnWalkMinutes}
                scheduledStops={schedule.scheduled}
                alternatives={alternatives}
                selectedStopId={selectedStopId}
                targetMinutes={durationMinutes}
                totalDurationMinutes={schedule.totalDurationMinutes}
                loadingPlaces={loadingPlaces}
                loadingRoute={loadingRoute}
                onSelectStop={(id) => {
                  setSelectedStopId(id);
                  if (id && window.innerWidth < 1024) setMobileShowMap(true);
                }}
                onMoveStop={handleMoveStop}
                onRemoveStop={handleRemoveStop}
                onSwapStop={handleSwapStop}
                onAddAlternative={handleAddAlternative}
                onAdjustVisitMinutes={handleAdjustVisitMinutes}
                onAskGuideAboutStop={handleAskGuideAboutStop}
              />
            )}

            {activeTab === 'guide' && (
              <GuidePanel
                origin={origin}
                stops={stops}
                durationMinutes={durationMinutes}
                messages={guideMessages}
                pendingQuestion={pendingGuideQuestion}
                onConsumePendingQuestion={() => setPendingGuideQuestion(null)}
                onSendMessage={handleSendGuideMessage}
                isSending={guideSending}
              />
            )}

            {activeTab === 'saved' && (
              <SavedToursPanel
                savedTours={savedTours}
                onLoadTour={handleLoadSavedTour}
                onDeleteTour={handleDeleteSavedTour}
              />
            )}
          </div>

          {/* Mobile Google Maps export footer */}
          <div className="sm:hidden p-3 border-t border-slate-200 bg-white shrink-0">
            <a
              href={googleMapsExportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
            >
              <span>Abrir ruta en Google Maps</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </aside>

        {/* Right full-bleed map canvas */}
        <section
          aria-label="Mapa interactivo del recorrido"
          className={`${
            mobileShowMap ? 'flex' : 'hidden lg:flex'
          } flex-1 min-h-0 relative`}
        >
          <TourMap
            origin={origin}
            stops={stops}
            roundTrip={roundTrip}
            selectedStopId={selectedStopId}
            onSelectStop={setSelectedStopId}
            onRouteComputed={setRouteSummary}
            onRouteError={setRouteError}
            onRouteLoading={setLoadingRoute}
          />

          {loadingRoute && (
            <div className="absolute top-4 right-4 px-3 py-1.5 rounded-lg bg-white/95 border border-slate-200 shadow-sm text-xs font-medium text-slate-700 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
              <span>Calculando ruta a pie…</span>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaEvent = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaEvent);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaEvent);
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {!MAPS_API_KEY ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md text-center space-y-2">
            <h1 className="font-display text-2xl font-semibold text-slate-900">
              Paseo
            </h1>
            <p className="text-sm text-slate-600">
              La clave de Google Maps Platform aún no está disponible en el entorno. Configúrala para cargar el mapa interactivo y calcular rutas peatonales en tiempo real.
            </p>
          </div>
        </div>
      ) : (
        <APIProvider apiKey={MAPS_API_KEY} language="es" region="ES">
          <PlannerWorkspace />
        </APIProvider>
      )}
    </div>
  );
}
