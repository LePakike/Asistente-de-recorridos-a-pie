export type StopCategory = 'landmark' | 'cafe' | 'viewpoint';

export type WalkingPace = 'relaxed' | 'normal' | 'brisk';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface TourOrigin {
  id: string;
  name: string;
  formattedAddress?: string;
  location: LatLngPoint;
}

export interface TourPlace {
  id: string;
  name: string;
  formattedAddress: string;
  location: LatLngPoint;
  category: StopCategory;
  primaryTypeDisplayName?: string;
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  editorialSummary?: string;
  googleMapsURI?: string;
  websiteURI?: string;
  isOpenNow?: boolean | null;
  openingHoursToday?: string;
  photoUrl?: string;
  visitMinutes: number;
  businessStatus?: string;
}

export interface RouteLegInfo {
  fromId: string;
  toId: string;
  distanceMeters: number;
  durationSeconds: number;
}

export interface RouteSummary {
  totalDistanceMeters: number;
  totalWalkSeconds: number;
  legs: RouteLegInfo[];
}

export interface ScheduledStop {
  place: TourPlace;
  order: number;
  arrivalMinutesFromStart: number;
  departureMinutesFromStart: number;
  walkFromPrevMeters: number;
  walkFromPrevMinutes: number;
  isFromRealRoute: boolean;
}

export interface GuidePlaceSource {
  name: string;
  url: string;
  reviewSnippets?: string[];
}

export interface GuideMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  places?: GuidePlaceSource[];
  error?: boolean;
}

export interface SavedTourBlueprint {
  id: string;
  title: string;
  origin: TourOrigin;
  durationMinutes: number;
  pace: WalkingPace;
  startTime: string;
  roundTrip: boolean;
  enabledCategories: StopCategory[];
  stopIds: string[];
  stopNames: string[];
  createdAt: string;
}
