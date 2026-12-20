export interface DestinationSegment {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
}

export interface Trip {
  id: string;
  userId: string;
  name: string;
  startDate: string;
  endDate: string;
  destination: string;
  destinations: DestinationSegment[];
  themeColor?: string;
  coverPhoto?: string;
  favorite?: Record<string, boolean>; // userId -> isFavorite
  sharedWith?: string[]; // UIDs granted full edit/delete access
  updatedAt?: number;
}

export interface ScheduleItem {
  id: string;
  tripId: string;
  date: string;
  timeFrom: string;
  timeTo?: string;
  location: string;
  category: 'food' | 'shopping' | 'hotel' | 'transportation' | 'attraction' | 'other';
  googleMapsLink?: string;
  // Legacy alias fields some imported/AI-created records may carry;
  // reads accept them (savedMapsLink), writes use googleMapsLink.
  googleMapsUrl?: string;
  mapLink?: string;
  mapsLink?: string;
  locationUrl?: string;
  url?: string;
  link?: string;
  details?: string;
  description?: string;
  // True when googleMapsLink was auto-added by the Map view after a
  // confident name-geocode (not pasted by the user). If the user clears
  // a link, mapsLinkOptOutFor records the place name at that time so the
  // Map does not immediately re-add it; renaming the place re-allows it.
  mapsLinkAuto?: boolean;
  mapsLinkOptOutFor?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  // Provenance for cached coordinates: which geocoding logic/query produced
  // them, so stale/wrong cached pins can be invalidated (see TripMap).
  geocodeVersion?: number;
  geocodeQuery?: string;
  geocodeSource?: 'link' | 'name' | 'rejected';
  notes?: string;
  updatedAt?: number;
}

export interface Expense {
  id: string;
  tripId: string;
  date: string;
  item: string;
  currency: string;
  price: number;
  category: 'food' | 'shopping' | 'hotel' | 'transportation' | 'attraction' | 'other';
  whoPaid?: string;
  settled?: boolean;
  splitWith?: 'all' | 'solo' | string[]; // 'all' = all travellers, 'solo' = no split, string[] = specific names
  updatedAt?: number;
}

export interface ShoppingItem {
  id: string;
  tripId: string;
  name: string;
  category: string;
  link?: string;
  purchased: boolean;
  updatedAt?: number;
}

export interface TravelInfo {
  id: string;
  tripId: string;
  type: 'hotel' | 'flight' | 'car-rental' | 'restaurant';
  name: string;
  confirmationNumber?: string;
  date?: string;
  time?: string;
  address?: string;
  googleMapsLink?: string;
  // Legacy alias fields some imported/AI-created records may carry;
  // reads accept them (savedMapsLink), writes use googleMapsLink.
  googleMapsUrl?: string;
  mapLink?: string;
  mapsLink?: string;
  locationUrl?: string;
  url?: string;
  link?: string;
  details?: string;
  description?: string;
  location?: string;
  mapsLinkAuto?: boolean;
  mapsLinkOptOutFor?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  geocodeVersion?: number;
  geocodeQuery?: string;
  geocodeSource?: 'link' | 'name' | 'rejected';
  phone?: string;
  notes?: string;
  updatedAt?: number;
}

export interface WeatherData {
  date: string;
  tempMin: number;
  tempMax: number;
  condition: string;
  icon: string;
  suggestion: string;
}
