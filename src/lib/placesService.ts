import type { LatLngPoint, StopCategory, TourPlace } from '../types/tour';
import { DEFAULT_VISIT_MINUTES } from './tourPlanner';
import { handleMapsErrorForQuota } from './quota';

const PLACE_FIELDS: string[] = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'primaryTypeDisplayName',
  'googleMapsURI',
  'websiteURI',
  'regularOpeningHours',
  'editorialSummary',
  'businessStatus',
  'photos',
];

function extractTodayHours(place: google.maps.places.Place): string | undefined {
  const descriptions = place.regularOpeningHours?.weekdayDescriptions;
  if (!descriptions || descriptions.length === 0) return undefined;
  // Google returns Monday=0 ... Sunday=6
  const jsDay = new Date().getDay();
  const idx = jsDay === 0 ? 6 : jsDay - 1;
  return descriptions[idx] ?? descriptions[0];
}

function mapPriceLevel(level: unknown): string | undefined {
  switch (String(level ?? '')) {
    case 'FREE':
      return 'Gratis';
    case 'INEXPENSIVE':
      return '€';
    case 'MODERATE':
      return '€€';
    case 'EXPENSIVE':
      return '€€€';
    case 'VERY_EXPENSIVE':
      return '€€€€';
    default:
      return undefined;
  }
}

function extractPhotoUrl(place: google.maps.places.Place): string | undefined {
  const first = place.photos?.[0];
  if (!first || typeof first.getURI !== 'function') return undefined;
  try {
    return first.getURI({ maxWidth: 640, maxHeight: 420 });
  } catch {
    return undefined;
  }
}

function toLatLng(loc: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined): LatLngPoint | null {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
  const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return { lat, lng };
}

function convertPlace(place: google.maps.places.Place, category: StopCategory): TourPlace | null {
  const location = toLatLng(place.location);
  const id = place.id;
  const name = place.displayName;
  if (!id || !name || !location) return null;
  if (place.businessStatus === 'CLOSED_PERMANENTLY') return null;

  let isOpenNow: boolean | null = null;
  try {
    if (typeof place.regularOpeningHours?.periods !== 'undefined') {
      // Check current status safely if periods exist without triggering extra network calls
      isOpenNow = null;
    }
  } catch {
    isOpenNow = null;
  }

  return {
    id,
    name,
    formattedAddress: place.formattedAddress ?? '',
    location,
    category,
    primaryTypeDisplayName: place.primaryTypeDisplayName ?? undefined,
    rating: typeof place.rating === 'number' ? place.rating : undefined,
    userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : undefined,
    priceLevel: mapPriceLevel(place.priceLevel),
    editorialSummary: place.editorialSummary ?? undefined,
    googleMapsURI: place.googleMapsURI ?? undefined,
    websiteURI: place.websiteURI ?? undefined,
    isOpenNow,
    openingHoursToday: extractTodayHours(place),
    photoUrl: extractPhotoUrl(place),
    visitMinutes: DEFAULT_VISIT_MINUTES[category],
    businessStatus: place.businessStatus ?? undefined,
  };
}

export interface NearbyFetchResult {
  places: TourPlace[];
  warnings: string[];
}

/**
 * Fetches real-time nearby landmarks, cafés, and viewpoints using Places API (New).
 * Deduplicates by Place ID so stops never repeat across categories.
 */
export async function fetchNearbyTourCandidates(
  placesLib: google.maps.PlacesLibrary,
  center: LatLngPoint,
  durationMinutes: number
): Promise<NearbyFetchResult> {
  const radius = Math.min(3500, Math.max(1200, Math.round(durationMinutes * 11)));
  const warnings: string[] = [];

  const landmarkReq: google.maps.places.SearchNearbyRequest = {
    fields: PLACE_FIELDS,
    locationRestriction: { center, radius },
    includedPrimaryTypes: ['tourist_attraction', 'historical_landmark', 'museum', 'monument'],
    maxResultCount: 10,
    rankPreference: placesLib.SearchNearbyRankPreference.POPULARITY,
    language: 'es',
  };

  const cafeReq: google.maps.places.SearchNearbyRequest = {
    fields: PLACE_FIELDS,
    locationRestriction: { center, radius },
    includedPrimaryTypes: ['cafe', 'coffee_shop', 'bakery'],
    maxResultCount: 10,
    rankPreference: placesLib.SearchNearbyRankPreference.POPULARITY,
    language: 'es',
  };

  const viewpointReq: google.maps.places.SearchByTextRequest = {
    textQuery: 'mirador panorámico viewpoint',
    fields: PLACE_FIELDS,
    locationBias: { center, radius },
    maxResultCount: 8,
    language: 'es',
  };

  const [landmarksSettled, cafesSettled, viewpointsSettled] = await Promise.allSettled([
    placesLib.Place.searchNearby(landmarkReq),
    placesLib.Place.searchNearby(cafeReq),
    placesLib.Place.searchByText(viewpointReq),
  ]);

  const byId = new Map<string, TourPlace>();
  let quotaHit = false;

  const processResult = (
    settled: PromiseSettledResult<{ places: google.maps.places.Place[] }>,
    category: StopCategory,
    label: string
  ) => {
    if (settled.status === 'fulfilled') {
      for (const raw of settled.value.places ?? []) {
        const mapped = convertPlace(raw, category);
        if (mapped && !byId.has(mapped.id)) {
          byId.set(mapped.id, mapped);
        }
      }
    } else {
      console.error(`Error buscando ${label}:`, settled.reason);
      if (handleMapsErrorForQuota(settled.reason)) {
        quotaHit = true;
      } else {
        warnings.push(`No se pudieron cargar todos los ${label}.`);
      }
    }
  };

  processResult(landmarksSettled, 'landmark', 'monumentos');
  processResult(cafesSettled, 'cafe', 'cafés');
  processResult(viewpointsSettled, 'viewpoint', 'miradores');

  // If all three failed, surface a clear error
  if (
    landmarksSettled.status === 'rejected' &&
    cafesSettled.status === 'rejected' &&
    viewpointsSettled.status === 'rejected'
  ) {
    throw new Error(
      quotaHit
        ? 'Se alcanzó el límite temporal de solicitudes a Google Maps.'
        : 'No se pudieron obtener lugares cercanos de Google Maps en esta zona.'
    );
  }

  return {
    places: Array.from(byId.values()),
    warnings,
  };
}
