import type {
  LatLngPoint,
  RouteSummary,
  ScheduledStop,
  StopCategory,
  TourOrigin,
  TourPlace,
  WalkingPace,
} from '../types/tour';

export const PACE_SPEED_KMH: Record<WalkingPace, number> = {
  relaxed: 3.8,
  normal: 4.8,
  brisk: 5.6,
};

export const PACE_LABELS: Record<WalkingPace, string> = {
  relaxed: 'Tranquilo',
  normal: 'Normal',
  brisk: 'Ágil',
};

export const CATEGORY_LABELS: Record<StopCategory, string> = {
  landmark: 'Monumento',
  cafe: 'Café',
  viewpoint: 'Mirador',
};

export const CATEGORY_PLURAL_LABELS: Record<StopCategory, string> = {
  landmark: 'Monumentos',
  cafe: 'Cafés',
  viewpoint: 'Miradores',
};

export const CATEGORY_COLORS: Record<StopCategory, { hex: string; softBg: string; text: string; border: string }> = {
  landmark: {
    hex: '#1d4ed8',
    softBg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
  },
  cafe: {
    hex: '#b45309',
    softBg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
  },
  viewpoint: {
    hex: '#047857',
    softBg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
  },
};

export const DEFAULT_VISIT_MINUTES: Record<StopCategory, number> = {
  landmark: 30,
  cafe: 25,
  viewpoint: 18,
};

export const PRESET_CITIES: Array<{ id: string; label: string; location: LatLngPoint; address: string }> = [
  { id: 'preset-madrid', label: 'Madrid', location: { lat: 40.416775, lng: -3.70379 }, address: 'Puerta del Sol, Madrid, España' },
  { id: 'preset-cdmx', label: 'Ciudad de México', location: { lat: 19.432608, lng: -99.133209 }, address: 'Zócalo, Centro Histórico, CDMX, México' },
  { id: 'preset-barcelona', label: 'Barcelona', location: { lat: 41.385064, lng: 2.173404 }, address: 'Plaça de Catalunya, Barcelona, España' },
  { id: 'preset-buenosaires', label: 'Buenos Aires', location: { lat: -34.603684, lng: -58.381559 }, address: 'Obelisco, Buenos Aires, Argentina' },
  { id: 'preset-sevilla', label: 'Sevilla', location: { lat: 37.386094, lng: -5.992381 }, address: 'Catedral de Sevilla, Sevilla, España' },
];

const EARTH_RADIUS_M = 6371000;
// Urban street detour multiplier so straight-line Haversine estimates stay realistic before Routes API responds
const WALK_DETOUR_FACTOR = 1.28;

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function estimateWalkMeters(a: LatLngPoint, b: LatLngPoint): number {
  return Math.round(haversineMeters(a, b) * WALK_DETOUR_FACTOR);
}

export function estimateWalkMinutes(meters: number, pace: WalkingPace): number {
  const metersPerMinute = (PACE_SPEED_KMH[pace] * 1000) / 60;
  return Math.max(2, Math.round(meters / metersPerMinute));
}

function scorePlaceQuality(place: TourPlace): number {
  const ratingScore = (place.rating ?? 4.0) * 1.4;
  const countBonus = place.userRatingCount ? Math.min(2.2, Math.log10(place.userRatingCount + 1) * 0.65) : 0;
  const openPenalty = place.isOpenNow === false ? -2.5 : 0;
  return ratingScore + countBonus + openPenalty;
}

/**
 * Selects and orders a walkable half-day sequence of nearby landmarks, cafés, and viewpoints
 * that fits comfortably within the user's available minutes.
 */
export function buildOptimalSequence(
  origin: LatLngPoint,
  candidates: TourPlace[],
  options: {
    durationMinutes: number;
    pace: WalkingPace;
    enabledCategories: StopCategory[];
    roundTrip: boolean;
  }
): TourPlace[] {
  const { durationMinutes, pace, enabledCategories, roundTrip } = options;
  if (enabledCategories.length === 0 || candidates.length === 0) return [];

  const available = candidates.filter(
    (p) => enabledCategories.includes(p.category) && p.businessStatus !== 'CLOSED_PERMANENTLY'
  );
  if (available.length === 0) return [];

  const selected: TourPlace[] = [];
  const usedIds = new Set<string>();
  let currentPoint: LatLngPoint = origin;
  let elapsedMinutes = 0;
  let lastCategory: StopCategory | null = null;
  let cafeCount = 0;
  const maxCafes = durationMinutes >= 240 ? 2 : 1;
  const maxStops = Math.max(2, Math.min(8, Math.floor(durationMinutes / 36)));

  while (selected.length < maxStops) {
    let bestPlace: TourPlace | null = null;
    let bestScore = -Infinity;
    let bestWalkMinutes = 0;

    for (const candidate of available) {
      if (usedIds.has(candidate.id)) continue;
      if (candidate.category === 'cafe' && cafeCount >= maxCafes && enabledCategories.length > 1) {
        continue;
      }

      const walkMeters = estimateWalkMeters(currentPoint, candidate.location);
      const walkMinutes = estimateWalkMinutes(walkMeters, pace);
      const returnMinutes = roundTrip
        ? estimateWalkMinutes(estimateWalkMeters(candidate.location, origin), pace)
        : 0;

      const projectedTotal = elapsedMinutes + walkMinutes + candidate.visitMinutes + returnMinutes;
      // Allow a modest 8-minute grace margin only on the first stop so short tours never return empty
      if (projectedTotal > durationMinutes + (selected.length === 0 ? 10 : 0)) continue;

      const quality = scorePlaceQuality(candidate);
      const distancePenalty = Math.min(4.5, walkMeters / 650);

      // Encourage pleasant category variety: Landmark -> Café -> Viewpoint rhythm
      let rhythmBonus = 0;
      if (selected.length === 0 && candidate.category === 'landmark') rhythmBonus += 1.4;
      if (selected.length === 0 && candidate.category === 'cafe' && enabledCategories.includes('landmark')) {
        rhythmBonus -= 1.2;
      }
      if (lastCategory && candidate.category !== lastCategory) rhythmBonus += 1.25;
      if (lastCategory && candidate.category === lastCategory) rhythmBonus -= 0.9;
      if (
        candidate.category === 'cafe' &&
        selected.length >= 1 &&
        selected.length <= 3 &&
        cafeCount === 0
      ) {
        rhythmBonus += 1.6;
      }
      if (candidate.category === 'viewpoint' && selected.length >= 2) {
        rhythmBonus += 1.0;
      }

      // When round-trip is active and we are near the end, gently favor closer-to-origin stops
      let returnBias = 0;
      if (roundTrip && elapsedMinutes > durationMinutes * 0.55) {
        const homeDist = haversineMeters(candidate.location, origin);
        returnBias = -Math.min(2.0, homeDist / 1200);
      }

      const totalScore = quality + rhythmBonus + returnBias - distancePenalty;
      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestPlace = candidate;
        bestWalkMinutes = walkMinutes;
      }
    }

    if (!bestPlace) break;

    selected.push(bestPlace);
    usedIds.add(bestPlace.id);
    currentPoint = bestPlace.location;
    elapsedMinutes += bestWalkMinutes + bestPlace.visitMinutes;
    lastCategory = bestPlace.category;
    if (bestPlace.category === 'cafe') cafeCount += 1;
  }

  return selected;
}

/** Builds timed stop schedules using exact Routes API legs when available, or Haversine estimates while loading. */
export function buildSchedule(
  origin: TourOrigin,
  stops: TourPlace[],
  pace: WalkingPace,
  routeSummary: RouteSummary | null,
  roundTrip: boolean
): {
  scheduled: ScheduledStop[];
  totalDurationMinutes: number;
  totalWalkMinutes: number;
  totalDistanceMeters: number;
  returnWalkMeters: number;
  returnWalkMinutes: number;
} {
  const scheduled: ScheduledStop[] = [];
  let cursorMinutes = 0;
  let totalWalkMinutes = 0;
  let totalDistanceMeters = 0;
  let prevPoint: LatLngPoint = origin.location;

  for (let i = 0; i < stops.length; i++) {
    const place = stops[i];
    const leg = routeSummary?.legs?.[i];
    const isFromRealRoute = Boolean(leg && leg.toId === place.id);
    const walkMeters = isFromRealRoute ? leg!.distanceMeters : estimateWalkMeters(prevPoint, place.location);
    const walkMinutes = isFromRealRoute
      ? Math.max(1, Math.round(leg!.durationSeconds / 60))
      : estimateWalkMinutes(walkMeters, pace);

    cursorMinutes += walkMinutes;
    const arrival = cursorMinutes;
    const departure = arrival + place.visitMinutes;
    cursorMinutes = departure;

    totalWalkMinutes += walkMinutes;
    totalDistanceMeters += walkMeters;
    prevPoint = place.location;

    scheduled.push({
      place,
      order: i + 1,
      arrivalMinutesFromStart: arrival,
      departureMinutesFromStart: departure,
      walkFromPrevMeters: walkMeters,
      walkFromPrevMinutes: walkMinutes,
      isFromRealRoute,
    });
  }

  let returnWalkMeters = 0;
  let returnWalkMinutes = 0;
  if (roundTrip && stops.length > 0) {
    const returnLeg = routeSummary?.legs?.[stops.length];
    if (returnLeg && returnLeg.toId === origin.id) {
      returnWalkMeters = returnLeg.distanceMeters;
      returnWalkMinutes = Math.max(1, Math.round(returnLeg.durationSeconds / 60));
    } else {
      returnWalkMeters = estimateWalkMeters(prevPoint, origin.location);
      returnWalkMinutes = estimateWalkMinutes(returnWalkMeters, pace);
    }
    totalWalkMinutes += returnWalkMinutes;
    totalDistanceMeters += returnWalkMeters;
    cursorMinutes += returnWalkMinutes;
  }

  return {
    scheduled,
    totalDurationMinutes: cursorMinutes,
    totalWalkMinutes,
    totalDistanceMeters,
    returnWalkMeters,
    returnWalkMinutes,
  };
}

export function formatClockTime(baseTimeHHMM: string, addMinutes: number): string {
  const parts = baseTimeHHMM.split(':');
  const baseH = Number.parseInt(parts[0] ?? '10', 10);
  const baseM = Number.parseInt(parts[1] ?? '0', 10);
  const safeBase =
    (Number.isFinite(baseH) ? baseH : 10) * 60 + (Number.isFinite(baseM) ? baseM : 0);
  const total = ((safeBase + Math.round(addMinutes)) % 1440 + 1440) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDurationCompact(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function formatDistance(meters: number): string {
  if (meters < 950) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/** Builds an official Google Maps multi-stop walking directions link for mobile handoff. */
export function buildGoogleMapsWalkingUrl(
  origin: TourOrigin,
  stops: TourPlace[],
  roundTrip: boolean
): string {
  if (stops.length === 0) {
    return `https://www.google.com/maps/search/?api=1&query=${origin.location.lat},${origin.location.lng}`;
  }
  const dest = roundTrip ? origin.location : stops[stops.length - 1].location;
  const waypointStops = roundTrip ? stops : stops.slice(0, -1);

  const params = new URLSearchParams({
    api: '1',
    travelmode: 'walking',
    origin: `${origin.location.lat},${origin.location.lng}`,
    destination: `${dest.lat},${dest.lng}`,
  });

  if (waypointStops.length > 0) {
    params.set(
      'waypoints',
      waypointStops.map((s) => `${s.location.lat},${s.location.lng}`).join('|')
    );
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function getDefaultStartTime(): string {
  const now = new Date();
  const roundedMins = Math.ceil(now.getMinutes() / 15) * 15;
  const adjusted = new Date(now.getTime());
  adjusted.setMinutes(roundedMins, 0, 0);
  return `${String(adjusted.getHours()).padStart(2, '0')}:${String(adjusted.getMinutes()).padStart(2, '0')}`;
}
