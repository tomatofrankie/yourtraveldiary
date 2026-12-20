import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, ExternalLink, Navigation, Loader2, AlertTriangle } from 'lucide-react';
import { Trip, ScheduleItem, TravelInfo } from '../types';
import { scheduleStorage, travelInfoStorage } from '../utils/storage';
import { useTranslation } from '../utils/i18n';
import { parseMapsLink, buildAutoMapsLink, hasMapsLinkOptOut, mergeMapPlacePatch, savedMapsLink, stripMapsUrl } from '../utils/mapsLink';
import { auth } from '../utils/firebase';
import { useTheme } from '../utils/theme';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any;
    gm_authFailure?: () => void;
    __tripMapScriptPromise?: Promise<void>;
  }
}


/** Google Maps night style, tinted to the app's deep-navy palette so
 *  numbered category pins and the purple route line stay readable. */
const DARK_MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#16223f' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#16223f' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#a9b6d6' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#d3dbf0' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#c9a7eb' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1c2f2a' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#7fae94' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2a3a66' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#1d2a4d' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#b4c0de' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3d4f85' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#2a3a66' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#e6ebfb' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#22315a' }] },
  { featureType: 'transit.station', elementType: 'labels.text.fill', stylers: [{ color: '#c9a7eb' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0d1b33' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#6f87b8' }] },
  { featureType: 'water', elementType: 'labels.text.stroke', stylers: [{ color: '#0d1b33' }] },
];

export interface MapPlace {
  key: string;
  kind: 'schedule' | 'info';
  id: string;
  name: string;
  date: string;
  time: string;
  category: string;
  notes: string;
  query: string;
  refinedQuery: string;
  queryVariants?: string[];
  segment: string;
  region: string;
  pinnable: boolean;
  skipReason?: 'generic' | 'transport';
  needsStamp?: boolean;
  rejectedCached?: boolean;
  googleMapsLink?: string;
  // Saved-link items are located directly from the link, never gated.
  hasLink?: boolean;
  // User cleared a link for this place name: do not auto-add one back.
  autoLinkOptOut?: boolean;
  linkNeedsResolve?: boolean;
  linkPlaceId?: string;
  linkQuery?: string;
  // Viewport-centre fallback from the link (@lat,lng) if geocoding fails.
  fallbackLat?: number;
  fallbackLng?: number;
  lat?: number;
  lng?: number;
  placeId?: string;
  schedule?: ScheduleItem;
  info?: TravelInfo;
}

const CATEGORY_COLORS: Record<string, string> = {
  food: '#f97316',
  restaurant: '#f97316',
  shopping: '#ec4899',
  hotel: '#2563eb',
  transportation: '#6b7280',
  attraction: '#9333ea',
  other: '#0d9488',
};

// Saved-link parsing lives in utils/mapsLink (shared with the server-side
// short-link resolver). These wrappers keep the old exported names.
export function parseMapsLinkQuery(link?: string): string | null {
  const parsed = parseMapsLink(link);
  if (parsed.query) return parsed.query;
  const c = parsed.coords || parsed.viewportCoords;
  return c ? `${c.lat},${c.lng}` : null;
}

export function parseMapsLinkCoords(link?: string): { lat: number; lng: number } | null {
  const parsed = parseMapsLink(link);
  return parsed.coords || parsed.viewportCoords;
}

export { parseMapsLink };

// Bump when geocoding logic changes: coordinates cached by older logic for
// items without a saved Maps link are ignored and re-derived (they were
// often wrong: free-text titles geocoded with only the whole-trip
// destination as context, first result accepted uncritically).
export const GEOCODE_VERSION = 5;
export const MAX_PIN_DISTANCE_KM = 60;
// A specific, precisely-located POI (shrine, outlet mall, lake…) may sit
// far from that night's segment city — en-route and day-trip stops do.
// Such results are accepted within this broad trip-region bound (or when
// the address is in the trip country); the tight 60km segment gate stays
// for ambiguous/generic names and broad/approximate results.
export const MAX_POI_DISTANCE_KM = 300;

// Destination segment (city) covering a date, e.g. 2027-01-02 -> Kumamoto.
export function segmentForDate(trip: Trip, date: string): string {
  const segs = [...(trip.destinations || [])].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (!segs.length) return trip.destination || '';
  if (!date) return segs[0].name;
  const hit = segs.find(d => d.startDate <= date && date <= d.endDate);
  if (hit) return hit.name;
  const before = segs.filter(d => d.endDate < date);
  return (before.length ? before[before.length - 1] : segs[0]).name;
}

export function regionContext(trip: Trip): string {
  const dest = trip.destination || '';
  if (/japan|日本|kyushu|九州|kansai|関西|hokkaido|北海道|tokyo|東京|osaka|大阪|kyoto|京都|fukuoka|福岡|okinawa|沖縄/i.test(dest)) return 'Japan';
  if (dest && !dest.includes('→') && dest.length <= 40) return dest;
  return '';
}

// "Lunch @ Itohan Shokudo" -> "Itohan Shokudo"; "Check in @ Hotel X" -> "Hotel X"
export function cleanPlaceName(name: string): string {
  // A Maps link stated inside Details ("大觀峰 https://maps.app.goo.gl/…")
  // is a link, not part of the place name — never geocode the URL text.
  let n = stripMapsUrl(name || '');
  n = n.replace(/^(lunch|dinner|breakfast|brunch|meal|check[\s-]?in|check[\s-]?out|visit|visiting|explore)\s*(?:@|at|:|-)\s*/i, '');
  // "太宰府天満宮 (optional)" -> "太宰府天満宮"; "博多運河城 + supermarket"
  // -> "博多運河城". Suffix annotations poison geocoding (partial match /
  // wrong branch), so query the main place only.
  n = n.replace(/\s*[(（][^)）]*[)）]\s*$/, '');
  n = n.replace(/\s*\+\s*[^+]+$/, '');
  return n.trim();
}

// Names that describe an activity/thing rather than one identifiable
// place. These keep the strict segment-distance gate: a far-away specific
// result for "supermarket" is some other supermarket, not Chan's.
const AMBIGUOUS_NAME = /^(get|pick up|collect|drop off|return)?\s*(luggage|baggage|supermarket|convenience store|grocery|groceries|atm|toilet|restroom|parking|gas station|petrol station|pharmacy|drugstore|shop|store|mall|market|restaurant|cafe|coffee|food court)\b/i;
export function isAmbiguousPlaceName(name: string): boolean {
  const cleaned = cleanPlaceName(name);
  return !cleaned || AMBIGUOUS_NAME.test(cleaned) || genericPlaceReason(cleaned, 'other') !== null;
}

const GENERIC_EXACT = new Set([
  'route', 'hotel', 'go to hotel', 'back to hotel', 'return to hotel', 'check in', 'check-in',
  'check out', 'check-out', 'get car', 'return car', 'pick up car', 'drop off car', 'car rental',
  'lunch', 'dinner', 'breakfast', 'brunch', 'free time', 'rest', 'shopping', 'transfer',
  'departure', 'arrival', 'flight', 'train', 'bus', 'drive', 'driving', 'travel', 'move',
  'go out', 'head out', 'wake up', 'sleep', 'checkout', 'checkin',
]);
const GENERIC_PREFIX = /^(route\b|drive\b|driving\b|go to\b|head to\b|return\b|get car\b|pick up\b|drop off\b|check[\s-]?in\b|check[\s-]?out\b|transfer\b|travel to\b|move to\b|depart\b|arrive\b|take (the )?(train|bus|flight|ferry)\b|flight\b)/i;
const STATION_LIKE = /(station|airport|terminal|駅|空港|港|ferry|bus stop|バス停)/i;

// Generic movement/admin titles are not places: pinning them produces wrong
// pins. Better no pin than a wrong pin; user can add a Maps link to pin exact.
export function genericPlaceReason(name: string, category: string): 'generic' | 'transport' | null {
  const raw = (name || '').trim();
  const cleaned = cleanPlaceName(raw);
  const lower = cleaned.toLowerCase();
  if (!cleaned || cleaned.length <= 2) return 'generic';
  if (/^[A-Z]{2}\d{3,4}$/i.test(cleaned)) return 'generic'; // flight code, e.g. UO600
  if (GENERIC_EXACT.has(lower) || GENERIC_EXACT.has(raw.toLowerCase())) return 'generic';
  // "Check in @ Hotel X" cleaned to a real name above; bare prefixes stay generic.
  if (GENERIC_PREFIX.test(raw) && cleaned === raw) return 'generic';
  if (category === 'transportation' && !STATION_LIKE.test(cleaned)) return 'transport';
  return null;
}

export function buildGeocodeQuery(name: string, segment: string, region: string, address?: string): string {
  const parts: string[] = [];
  const add = (v?: string) => {
    const t = (v || '').trim();
    if (t && !parts.some(p => p.toLowerCase() === t.toLowerCase())) parts.push(t);
  };
  add(cleanPlaceName(name));
  if (address && address.trim().toLowerCase() !== cleanPlaceName(name).toLowerCase()) add(address);
  const joined = parts.join(', ').toLowerCase();
  if (segment && !joined.includes(segment.toLowerCase())) add(segment);
  if (region && !joined.includes(region.toLowerCase()) && region.toLowerCase() !== segment.toLowerCase()) add(region);
  return parts.join(', ');
}

export function refinedGeocodeQuery(query: string, category: string): string {
  const hint = category === 'food' || category === 'restaurant' ? 'restaurant'
    : category === 'hotel' ? 'hotel'
    : category === 'attraction' ? 'tourist attraction' : '';
  return hint && !query.toLowerCase().includes(hint) ? `${query}, ${hint}` : query;
}

// Query fallbacks, most-context first. A wrong day-segment city in the
// query (en-route stop, day trip) makes Google return partial/broad
// results for famous places, so retry with region-only, then bare name.
// Traditional Chinese -> Japanese shinjitai for common place-name kanji.
// Chan writes 大觀峰; Google indexes the Aso viewpoint as 大観峰. The
// original name is always queried first; this only adds fallback variants.
const TRAD_TO_JP: Record<string, string> = {
  '觀': '観', '覽': '覧', '驛': '駅', '廣': '広', '澤': '沢', '濱': '浜',
  '櫻': '桜', '龍': '竜', '龜': '亀', '嚴': '厳', '靜': '静', '曆': '暦',
  '條': '条', '萬': '万', '圓': '円', '會': '会', '國': '国', '圖': '図',
  '廳': '庁', '縣': '県', '區': '区', '溫': '温', '澀': '渋', '澁': '渋',
  '鹽': '塩', '藥': '薬', '藝': '芸', '榮': '栄', '營': '営', '應': '応',
  '懷': '懐', '舊': '旧', '灣': '湾', '嶽': '岳', '巖': '岩', '鐵': '鉄',
  '鑄': '鋳', '錢': '銭', '關': '関', '開': '開', '門': '門', '間': '間',
  '東': '東', '樂': '楽', '氣': '気', '聲': '声', '醫': '医', '體': '体',
  '髮': '髪', '鬥': '闘', '點': '点', '黨': '党', '齊': '斉', '齋': '斎',
};
export function japaneseKanjiVariant(name: string): string {
  return [...(name || '')].map(ch => TRAD_TO_JP[ch] || ch).join('');
}

export function geocodeQueryVariants(
  name: string, segment: string, region: string, category: string, address?: string,
): string[] {
  const cleaned = cleanPlaceName(name);
  const variants = [
    buildGeocodeQuery(name, segment, region, address),
    buildGeocodeQuery(name, '', region, address),
    cleaned,
    refinedGeocodeQuery(buildGeocodeQuery(name, '', region, address), category),
  ];
  const jp = japaneseKanjiVariant(cleaned);
  if (jp !== cleaned) {
    variants.push(buildGeocodeQuery(jp, '', region, address), jp);
  }
  return [...new Set(variants.map(v => v.trim()).filter(Boolean))];
}

export interface CachedCoords {
  lat?: number; lng?: number; placeId?: string;
  geocodeVersion?: number; geocodeQuery?: string;
  geocodeSource?: 'link' | 'name' | 'rejected';
}

// Decide whether stored coordinates may be reused under current logic.
export function cachedCoordsDecision(
  item: CachedCoords, query: string, hasUsableLink: boolean,
): 'valid' | 'stamp-legacy-link' | 'rejected' | 'invalid' {
  const hasCoords = item.lat != null && item.lng != null;
  // v5 (point-33 fix, 2026-12-18): coordinates on an item WITH a saved
  // link are trusted only when they were derived from that exact link
  // under current logic. Earlier logic stamped pre-versioning cached
  // coords as 'link' merely because a link existed ('stamp-legacy-link'),
  // so wrong name-geocoded coords from the old vague logic (e.g. a
  // Fukuoka lunch pinned in Yanagawa) became permanently trusted and
  // the short-link resolver never ran. Any other cached coords on a
  // link item are ignored and re-derived from the link on next Map
  // open — self-healing, user link itself untouched.
  if (hasUsableLink) {
    return hasCoords && item.geocodeQuery === query &&
      item.geocodeSource === 'link' && item.geocodeVersion === GEOCODE_VERSION
      ? 'valid' : 'invalid';
  }
  if (item.geocodeQuery === query && item.geocodeVersion != null &&
      item.geocodeVersion <= GEOCODE_VERSION) {
    if (item.geocodeSource === 'rejected') {
      return item.geocodeVersion === GEOCODE_VERSION ? 'rejected' : 'invalid';
    }
    if (hasCoords && item.geocodeSource === 'name') return 'valid';
    return 'invalid';
  }
  return 'invalid';
}

// A link query geocode that lands far from the link's own viewport
// centre resolved to a different branch/place; the viewport (from the
// user's link) is closer to truth than a far-away namesake.
export function linkGeocodeWithinViewport(
  coords: { lat: number; lng: number },
  viewport?: { lat: number; lng: number } | null,
): boolean {
  if (!viewport) return true;
  return haversineKm(coords, viewport) <= 5;
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const SPECIFIC_TYPES = new Set([
  'establishment', 'point_of_interest', 'premise', 'subpremise', 'street_address', 'route',
  'transit_station', 'train_station', 'bus_station', 'airport', 'lodging', 'restaurant',
  'cafe', 'bar', 'park', 'museum', 'tourist_attraction', 'shopping_mall', 'store', 'food',
  'place_of_worship', 'natural_feature', 'campground', 'rv_park', 'aquarium', 'zoo',
]);
const BROAD_TYPES = new Set([
  'country', 'administrative_area_level_1', 'administrative_area_level_2',
  'administrative_area_level_3', 'locality', 'political', 'postal_code', 'colloquial_area',
]);

export interface GeocodeResultLike {
  types?: string[]; formattedAddress?: string;
  lat: number; lng: number; partialMatch?: boolean; locationType?: string;
}

// Accept a name-geocoded result only if it is plausibly the intended
// place. Two tiers:
// - Specific POI (shrine/mall/lake/station…), precisely located: accepted
//   anywhere in the trip region, even far from that night's segment city
//   and even on a partial match (Google flags many CJK place names
//   partial_match). En-route/day-trip stops are legitimately far away.
// - Everything else (ambiguous names, broad/approximate results): strict
//   segment gate — near the day's city, not partial, not region-only.
export function validateGeocodeResult(
  result: GeocodeResultLike,
  ctx: { name: string; segment: string; segmentCentre?: { lat: number; lng: number } | null; region?: string },
): { ok: boolean; reason: string } {
  const types = result.types || [];
  const address = (result.formattedAddress || '').toLowerCase();
  const segmentInAddress = !!ctx.segment && address.includes(ctx.segment.toLowerCase());
  const hasSpecific = types.some(t => SPECIFIC_TYPES.has(t));
  const hasBroad = types.some(t => BROAD_TYPES.has(t));
  const nameIsSegment = cleanPlaceName(ctx.name).toLowerCase() === ctx.segment.trim().toLowerCase();
  const precise = result.locationType === 'ROOFTOP' || result.locationType === 'GEOMETRIC_CENTER' ||
    result.locationType === undefined;
  const dist = ctx.segmentCentre ? haversineKm(ctx.segmentCentre, result) : null;
  const regionInAddress = !!ctx.region &&
    (address.includes(ctx.region.toLowerCase()) ||
      (ctx.region === 'Japan' && /japan|日本/.test(address)));
  const inTripRegion = regionInAddress || dist === null || dist <= MAX_POI_DISTANCE_KM;

  if (!hasSpecific && hasBroad && !nameIsSegment) return { ok: false, reason: 'too-broad' };
  if (nameIsSegment) return { ok: true, reason: 'ok' };

  const specificPoi = hasSpecific && precise && !isAmbiguousPlaceName(ctx.name);
  if (specificPoi && inTripRegion) return { ok: true, reason: 'ok-specific-poi' };
  if (specificPoi && !inTripRegion) return { ok: false, reason: `far-${Math.round(dist ?? 0)}km` };

  // Strict tier.
  if (result.partialMatch && !segmentInAddress) return { ok: false, reason: 'partial-match' };
  if (result.locationType === 'APPROXIMATE' && !hasSpecific) {
    return { ok: false, reason: 'approximate' };
  }
  if (dist !== null && dist > MAX_PIN_DISTANCE_KM && !segmentInAddress) {
    return { ok: false, reason: `far-${Math.round(dist)}km` };
  }
  if (dist !== null && dist > MAX_PIN_DISTANCE_KM * 2) {
    return { ok: false, reason: `far-${Math.round(dist)}km` };
  }
  return { ok: true, reason: 'ok' };
}

export function buildMapPlaces(trip: Trip, schedules: ScheduleItem[], infos: TravelInfo[]): MapPlace[] {
  const region = regionContext(trip);
  const places: MapPlace[] = [];
  for (const s of schedules) {
    if (!s.location?.trim()) continue;
    const segment = segmentForDate(trip, s.date || '');
    const link = savedMapsLink(s);
    const parsed = parseMapsLink(link);
    // Cache identity: a saved link is keyed by the link itself, so adding
    // or editing a link always re-locates directly (even if the extracted
    // query text is unchanged, and even if the name was previously
    // rejected by the confidence gate).
    const query = link ? `link:${link}` : buildGeocodeQuery(s.location, segment, region);
    const geocodeQuery = parsed.query || buildGeocodeQuery(s.location, segment, region);
    const skip = link ? null : genericPlaceReason(s.location, s.category || 'other');
    const decision = cachedCoordsDecision(s, query, !!link);
    const keep = decision === 'valid' || decision === 'stamp-legacy-link';
    places.push({
      key: `schedule:${s.id}`, kind: 'schedule', id: s.id,
      name: stripMapsUrl(s.location) || parsed.query || s.location,
      date: s.date || '', time: s.timeFrom || '', category: s.category || 'other',
      notes: s.notes || '', query,
      refinedQuery: refinedGeocodeQuery(geocodeQuery, s.category || 'other'),
      queryVariants: geocodeQueryVariants(s.location, segment, region, s.category || 'other'),
      segment, region, pinnable: !skip, skipReason: skip || undefined,
      needsStamp: !!link && !!parsed.coords && decision !== 'valid',
      rejectedCached: !link && decision === 'rejected',
      googleMapsLink: link, hasLink: !!link,
      autoLinkOptOut: hasMapsLinkOptOut(s, s.location),
      linkNeedsResolve: !!link && parsed.needsResolve,
      linkPlaceId: parsed.placeId || undefined,
      linkQuery: parsed.query || undefined,
      fallbackLat: parsed.viewportCoords?.lat,
      fallbackLng: parsed.viewportCoords?.lng,
      lat: parsed.coords?.lat ?? (keep ? s.lat : undefined),
      lng: parsed.coords?.lng ?? (keep ? s.lng : undefined),
      placeId: parsed.placeId || (keep ? s.placeId : undefined), schedule: s,
    });
  }
  for (const i of infos) {
    if (i.type !== 'hotel' && i.type !== 'restaurant') continue;
    if (!i.name?.trim() && !i.address?.trim()) continue;
    const segment = segmentForDate(trip, i.date || '');
    const link = savedMapsLink(i);
    const parsed = parseMapsLink(link);
    const nameQuery = buildGeocodeQuery(i.name || i.address || '', segment, region, i.address);
    const query = link ? `link:${link}` : nameQuery;
    const skip = link || i.address?.trim() ? null : genericPlaceReason(i.name || '', i.type);
    const decision = cachedCoordsDecision(i, query, !!link);
    const keep = decision === 'valid' || decision === 'stamp-legacy-link';
    places.push({
      key: `info:${i.id}`, kind: 'info', id: i.id,
      name: stripMapsUrl(i.name || '') || stripMapsUrl(i.address || '') || parsed.query || i.name || i.address || '',
      date: i.date || '', time: i.time || '', category: i.type,
      notes: i.notes || '', query,
      refinedQuery: refinedGeocodeQuery(parsed.query || nameQuery, i.type),
      queryVariants: geocodeQueryVariants(i.name || i.address || '', segment, region, i.type, i.address),
      segment, region, pinnable: !skip, skipReason: skip || undefined,
      needsStamp: !!link && !!parsed.coords && decision !== 'valid',
      rejectedCached: !link && decision === 'rejected',
      googleMapsLink: link, hasLink: !!link,
      autoLinkOptOut: hasMapsLinkOptOut(i, i.name || i.address || ''),
      linkNeedsResolve: !!link && parsed.needsResolve,
      linkPlaceId: parsed.placeId || undefined,
      linkQuery: parsed.query || undefined,
      fallbackLat: parsed.viewportCoords?.lat,
      fallbackLng: parsed.viewportCoords?.lng,
      lat: parsed.coords?.lat ?? (keep ? i.lat : undefined),
      lng: parsed.coords?.lng ?? (keep ? i.lng : undefined),
      placeId: parsed.placeId || (keep ? i.placeId : undefined), info: i,
    });
  }
  return sortPlaces(places);
}

export function sortPlaces(places: MapPlace[]): MapPlace[] {
  return [...places].sort((a, b) =>
    (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99') ||
    (a.time || '99:99').localeCompare(b.time || '99:99') ||
    a.name.localeCompare(b.name));
}

// Homepage category-filter ids: schedule categories map to themselves;
// travel-info hotel -> 'hotel', restaurant -> 'food'.
export function placeCategoryKey(place: Pick<MapPlace, 'category'>): string {
  return place.category === 'restaurant' ? 'food' : place.category;
}

export function filterPlacesByCategory(places: MapPlace[], categoryFilter?: string[]): MapPlace[] {
  if (!categoryFilter) return places;
  return places.filter(p => categoryFilter.includes(placeCategoryKey(p)));
}

export function placeDays(places: MapPlace[]): string[] {
  return [...new Set(places.map(p => p.date).filter(Boolean))].sort();
}


export function todayLocalDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// True when some place-days are before today and some are today or later.
export function hasPastAndRemainingDays(days: string[], today: string): boolean {
  return days.some(d => d < today) && days.some(d => d >= today);
}

// Mid-trip (some days passed, some remaining incl. today) defaults to
// 'remaining'; entirely future or entirely past trips default to 'all'.
export function defaultDayFilter(days: string[], today: string): 'all' | 'remaining' {
  return hasPastAndRemainingDays(days, today) ? 'remaining' : 'all';
}

export function filterPlacesByDay(places: MapPlace[], selectedDay: string, today: string): MapPlace[] {
  if (selectedDay === 'all') return places;
  if (selectedDay === 'remaining') return places.filter(p => p.date && p.date >= today);
  return places.filter(p => p.date === selectedDay);
}

export function mapsSearchUrl(place: Pick<MapPlace, 'googleMapsLink' | 'query' | 'placeId' | 'lat' | 'lng'>): string {
  if (place.googleMapsLink) return place.googleMapsLink;
  if (place.placeId) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.query)}&query_place_id=${encodeURIComponent(place.placeId)}`;
  if (place.lat != null && place.lng != null) return `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.query)}`;
}

// Saved link = exact place ("Open"); fallback search URL = name search.
export function mapsLinkLabel(place: Pick<MapPlace, 'googleMapsLink'>): 'Open in Google Maps' | 'Search in Google Maps' {
  return place.googleMapsLink ? 'Open in Google Maps' : 'Search in Google Maps';
}

export function directionsUrl(place: Pick<MapPlace, 'query' | 'placeId' | 'lat' | 'lng'>): string {
  const dest = place.lat != null && place.lng != null ? `${place.lat},${place.lng}` : place.query;
  const base = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  return place.placeId ? `${base}&destination_place_id=${encodeURIComponent(place.placeId)}` : base;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

// Bounded wait: a hung geocode/resolver must surface as a failure reason,
// never leave an item on "Locating places…" forever.
export function withTimeout<T>(promise: Promise<T>, ms: number, label = 'timeout'): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(label)), ms)),
  ]);
}

// Session caches (module-level, survive unmount/remount within the page
// session): segment centres and locating attempts/failures are not
// recomputed when the user switches views and comes back. Keyed by
// query/link identity, so editing a name/link naturally retries.
const segmentCentreCache = new Map<string, { lat: number; lng: number } | null>();
const attemptedLocateKeys = new Set<string>();
const locateFailureCache = new Map<string, string>();
export function locateCacheKey(tripId: string, place: Pick<MapPlace, 'key' | 'query'>): string {
  return `${tripId}:${place.key}:${place.query}`;
}

function loadGoogleMaps(apiKey: string): Promise<void> {
  if (window.google?.maps) return Promise.resolve();
  if (window.__tripMapScriptPromise) return window.__tripMapScriptPromise;
  window.__tripMapScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.onload = () => (window.google?.maps ? resolve() : reject(new Error('Google Maps loaded without maps API')));
    script.onerror = () => { window.__tripMapScriptPromise = undefined; reject(new Error('Failed to load Google Maps script')); };
    document.head.appendChild(script);
  });
  return window.__tripMapScriptPromise;
}

export function TripMap({ currentTrip, categoryFilter, active = true }: { currentTrip: Trip | null; categoryFilter?: string[]; active?: boolean }) {
  const { t } = useTranslation();
  const { resolved: resolvedTheme } = useTheme();
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [mapReady, setMapReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [locating, setLocating] = useState(0);
  const [failures, setFailures] = useState<Record<string, string>>({});
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const polylineRef = useRef<any>(null);
  const infoWindowRef = useRef<any>(null);
  const attemptedRef = useRef<Set<string>>(new Set());
  const visibleRef = useRef<MapPlace[]>([]);
  const locatingRunningRef = useRef(false);
  const locatingPendingRef = useRef(false);
  const centreAttemptedRef = useRef<string>('');
  const markerSigRef = useRef<string>('');
  const fittedKeyRef = useRef<string>('');
  const savedViewportRef = useRef<{ center: any; zoom: number } | null>(null);
  const wasActiveRef = useRef(active);

  const builtTripRef = useRef<string>('');
  useEffect(() => {
    attemptedRef.current = attemptedLocateKeys;
    setFailures(Object.fromEntries(
      [...locateFailureCache.entries()]
        .filter(([k]) => currentTrip && k.startsWith(`${currentTrip.id}:`))
        .map(([k, v]) => [k.slice(currentTrip!.id.length + 1).split(':').slice(0, 2).join(':'), v]),
    ));
    if (!currentTrip) { setPlaces([]); setSelectedDay('all'); builtTripRef.current = ''; return; }
    if (!active) return; // rebuild on becoming active, from latest storage
    const built = buildMapPlaces(currentTrip, scheduleStorage.getAll(currentTrip.id), travelInfoStorage.getAll(currentTrip.id));
    setPlaces(built);
    if (builtTripRef.current !== currentTrip.id) {
      builtTripRef.current = currentTrip.id;
      // Default: mid-trip opens on remaining days (today onwards); user can
      // switch back to All days or a specific day at any time. Revisits
      // keep the user's chosen day filter.
      setSelectedDay(defaultDayFilter(placeDays(built), todayLocalDateString()));
    }
  }, [currentTrip?.id, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const categoryPlaces = useMemo(
    () => filterPlacesByCategory(places, categoryFilter),
    [places, categoryFilter],
  );
  const days = useMemo(() => placeDays(categoryPlaces), [categoryPlaces]);
  const today = todayLocalDateString();
  const showRemaining = hasPastAndRemainingDays(days, today);
  const visible = useMemo(
    () => filterPlacesByDay(categoryPlaces, selectedDay, today),
    [categoryPlaces, selectedDay, today],
  );
  visibleRef.current = visible;

  // If the category filter hides the selected day (or all remaining days)
  // entirely, fall back sensibly. Manual All/Remaining choices are otherwise
  // never overridden.
  useEffect(() => {
    if (selectedDay === 'remaining' && !showRemaining) setSelectedDay('all');
    else if (selectedDay !== 'all' && selectedDay !== 'remaining' && !days.includes(selectedDay)) {
      setSelectedDay(defaultDayFilter(days, today));
    }
  }, [days, selectedDay, showRemaining, today]);

  // Load Google Maps JS API
  useEffect(() => {
    if (!apiKey) return;
    let cancelled = false;
    window.gm_authFailure = () => {
      if (!cancelled) setLoadError('Google Maps rejected the API key. Check the key, enabled APIs, billing, and HTTP-referrer restrictions (see MAP_SETUP.md). The browser console shows the exact error name, e.g. RefererNotAllowedMapError, ApiNotActivatedMapError, or InvalidKeyMapError.');
    };
    loadGoogleMaps(apiKey)
      .then(() => { if (!cancelled) { setMapReady(true); setLoadError(null); } })
      .catch((e: Error) => { if (!cancelled) setLoadError(e.message); });
    return () => { cancelled = true; };
  }, [apiKey]);

  // Create map once ready
  useEffect(() => {
    if (!mapReady || !mapDivRef.current || mapRef.current) return;
    mapRef.current = new window.google.maps.Map(mapDivRef.current, {
      center: { lat: 35.6762, lng: 139.6503 },
      zoom: 11,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: true,
      styles: resolvedTheme === 'dark' ? DARK_MAP_STYLES : undefined,
      backgroundColor: resolvedTheme === 'dark' ? '#0e1730' : undefined,
    });
    infoWindowRef.current = new window.google.maps.InfoWindow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady]);

  // Live-switch map style when night mode toggles (map stays mounted).
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.setOptions({
      styles: resolvedTheme === 'dark' ? DARK_MAP_STYLES : null,
      backgroundColor: resolvedTheme === 'dark' ? '#0e1730' : null,
    });
  }, [resolvedTheme, mapReady]);

  // Geocode pinnable places lacking trusted coordinates (once per place per
  // session). Name results must pass confidence validation; rejected results
  // are never cached as coordinates (a 'rejected' marker is stored instead,
  // so old wrong lat/lng left in the record stay ignored).
  useEffect(() => {
    if (!mapReady || !currentTrip) return;
    // NOTE: this effect must not cancel in-flight locating when `visible`
    // changes — every savePlace() changes visible, and the previous
    // cleanup-cancel left the in-flight item attempted-but-unresolved,
    // stuck on "Locating places…" forever. Runs are serialised with a
    // pending flag instead; state updates always land (keyed by place).
    if (locatingRunningRef.current) { locatingPendingRef.current = true; return; }
    const geocoder = new window.google.maps.Geocoder();
    const visible = visibleRef.current;

    // NEVER save `{...snapshot, ...patch}`: this component stays mounted
    // (hidden) while the user edits items elsewhere, so the snapshot can
    // predate a link they just saved, and spreading it rewrote the whole
    // record with the old/absent link (天神 shopping item overwritten by
    // an auto link, 2026-12-15). Always merge the patch onto the latest
    // stored item, guarded by mergeMapPlacePatch: auto-links only fill a
    // truly link-less item, and stale name/link results abort if the
    // stated link changed since the snapshot.
    const savePlace = (place: MapPlace, patch: Record<string, any>): boolean => {
      let mergedSchedule: ScheduleItem | null = null;
      let mergedInfo: TravelInfo | null = null;
      if (place.schedule) {
        const latest = scheduleStorage.getAll(currentTrip.id).find(i => i.id === place.id);
        mergedSchedule = mergeMapPlacePatch(latest, place.googleMapsLink, patch, place.name);
        if (!mergedSchedule) return false;
        scheduleStorage.save(mergedSchedule);
      }
      if (place.info) {
        const latest = travelInfoStorage.getAll(currentTrip.id).find(i => i.id === place.id);
        mergedInfo = mergeMapPlacePatch(latest, place.googleMapsLink, patch, place.name);
        if (!mergedInfo) return false;
        travelInfoStorage.save(mergedInfo);
      }
      setPlaces(prev => prev.map(p => (p.key === place.key ? {
        ...p, ...patch, needsStamp: false,
        hasLink: patch.googleMapsLink ? true : p.hasLink,
        googleMapsLink: patch.googleMapsLink || p.googleMapsLink,
        schedule: mergedSchedule || p.schedule,
        info: mergedInfo || p.info,
      } : p)));
      return true;
    };

    const segmentCentre = async (place: MapPlace) => {
      if (!place.segment) return null;
      const cacheKey = `${place.segment}|${place.region}`;
      if (segmentCentreCache.has(cacheKey)) return segmentCentreCache.get(cacheKey) ?? null;
      let centre: { lat: number; lng: number } | null = null;
      try {
        const r: any = await withTimeout<any>(
          geocoder.geocode({ address: [place.segment, place.region].filter(Boolean).join(', ') }), 15000);
        const loc = r?.results?.[0]?.geometry?.location;
        if (loc) centre = { lat: loc.lat(), lng: loc.lng() };
      } catch { /* validation falls back to type/address checks */ }
      segmentCentreCache.set(cacheKey, centre);
      return centre;
    };

    // Locate a saved-link place directly from its link. NEVER gated: no
    // generic skip, no segment-distance/confidence rejection, and failures
    // are surfaced without a 'rejected' cache marker (so a later deploy /
    // link edit can succeed). Short links are resolved server-side; under
    // plain `vite dev` there is no function, so the item is honestly
    // listed as needing the deployed site rather than name-geocoded to a
    // possibly-wrong branch.
    const locateFromLink = async (place: MapPlace): Promise<void> => {
      const pin = (lat: number, lng: number, placeId?: string) => savePlace(place, {
        lat, lng, placeId: placeId || place.placeId,
        geocodeVersion: GEOCODE_VERSION, geocodeQuery: place.query, geocodeSource: 'link',
      });
      const fail = (reason: string) => {
        if (place.fallbackLat != null && place.fallbackLng != null) {
          pin(place.fallbackLat, place.fallbackLng);
        } else {
          locateFailureCache.set(locateCacheKey(currentTrip.id, place), reason);
          setFailures(prev => ({ ...prev, [place.key]: reason }));
        }
      };
      const geocodeUngated = async (
        query?: string, placeId?: string,
        viewport?: { lat: number; lng: number } | null,
      ): Promise<boolean> => {
        if (!query && !placeId) return false;
        try {
          const result: any = await withTimeout<any>(
            geocoder.geocode(placeId ? { placeId } : { address: query }), 15000);
          const first = result?.results?.[0];
          if (!first) return false;
          const coords = {
            lat: first.geometry.location.lat(), lng: first.geometry.location.lng(),
          };
          if (!linkGeocodeWithinViewport(coords, viewport)) return false;
          pin(coords.lat, coords.lng, first.place_id || placeId);
          return true;
        } catch {
          return false;
        }
      };

      if (!place.linkNeedsResolve) {
        if (await geocodeUngated(place.linkQuery, place.linkPlaceId || place.placeId)) return;
        fail('link-unresolved');
        return;
      }

      // Short / cid-only link: ask the Netlify resolver to follow redirects.
      let data: any = null;
      try {
        const user = auth.currentUser;
        const idToken = user ? await user.getIdToken() : '';
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const res = await fetch('/.netlify/functions/resolve-maps-link', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({ url: place.googleMapsLink }),
        });
        clearTimeout(timer);
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          fail('link-needs-deploy'); // plain vite dev: no functions, HTML/404 back
          return;
        }
        data = await res.json().catch(() => null);
        if (!res.ok || !data) { fail('link-unresolved'); return; }
      } catch {
        fail('link-needs-deploy');
        return;
      }
      if (data.coords?.lat != null && data.coords?.lng != null) {
        pin(data.coords.lat, data.coords.lng, data.placeId || undefined);
        return;
      }
      if (await geocodeUngated(data.query || undefined, data.placeId || undefined, data.viewportCoords || undefined)) return;
      if (data.viewportCoords?.lat != null && data.viewportCoords?.lng != null) {
        pin(data.viewportCoords.lat, data.viewportCoords.lng, data.placeId || undefined);
        return;
      }
      fail('link-unresolved');
    };

    locatingRunningRef.current = true;
    (async () => {
      // Stamp link-derived coordinates (legacy cache or exact link coords)
      // so they stay trusted under the link cache identity.
      for (const place of visible.filter(p => p.needsStamp && p.lat != null && p.lng != null)) {
        savePlace(place, {
          lat: place.lat, lng: place.lng, placeId: place.placeId,
          geocodeVersion: GEOCODE_VERSION, geocodeQuery: place.query, geocodeSource: 'link',
        });
      }
      // Previously rejected name-geocodes: surface, don't retry. (Link
      // items are never rejectedCached — see buildMapPlaces.)
      for (const place of visible.filter(p => p.rejectedCached)) {
        setFailures(prev => (prev[place.key] ? prev : { ...prev, [place.key]: 'not-confident' }));
      }
      // Already confidently mapped on an earlier visit but still link-less
      // (e.g. mapped before auto-links existed): save the link back now so
      // it appears in Schedule/Info. Never overwrites a user link, and
      // respects a cleared-link opt-out for this place name.
      for (const place of visible.filter(p => p.pinnable && !p.hasLink &&
        !p.autoLinkOptOut && p.lat != null && p.lng != null)) {
        const autoLink = buildAutoMapsLink({
          name: cleanPlaceName(place.name), lat: place.lat!, lng: place.lng!, placeId: place.placeId,
        });
        savePlace(place, {
          googleMapsLink: autoLink, mapsLinkAuto: true,
          geocodeVersion: GEOCODE_VERSION, geocodeQuery: `link:${autoLink}`,
          geocodeSource: 'name',
        });
      }
      const missing = visible.filter(p => p.pinnable && !p.rejectedCached &&
        (p.lat == null || p.lng == null) &&
        !attemptedRef.current.has(locateCacheKey(currentTrip.id, p)));
      if (!missing.length) return;
      setLocating(n => n + missing.length);
      for (const place of missing) {
        const latestItem = place.schedule
          ? scheduleStorage.getAll(currentTrip.id).find(i => i.id === place.id)
          : travelInfoStorage.getAll(currentTrip.id).find(i => i.id === place.id);
        if (!latestItem || (savedMapsLink(latestItem) || '') !== (place.googleMapsLink || '')) {
          // Deleted, or link added/changed since snapshot: do not locate
          // from stale data. Refresh places from storage and rerun.
          locatingPendingRef.current = true;
          setPlaces(buildMapPlaces(currentTrip,
            scheduleStorage.getAll(currentTrip.id), travelInfoStorage.getAll(currentTrip.id)));
          continue;
        }
        attemptedRef.current.add(locateCacheKey(currentTrip.id, place));
        try {
          if (place.hasLink) {
            await locateFromLink(place);
            continue;
          }
          const centre = await segmentCentre(place);
          const queries = place.queryVariants?.length
            ? place.queryVariants : [...new Set([place.query, place.refinedQuery])];
          let accepted: any = null;
          let lastReason = 'ZERO_RESULTS';
          for (const q of queries) {
            let result: any;
            try {
              result = await withTimeout<any>(
                geocoder.geocode(place.placeId && q === queries[0] ? { placeId: place.placeId } : { address: q }),
                15000);
            } catch (e: any) {
              lastReason = e?.code || e?.message || 'ZERO_RESULTS';
              if (lastReason !== 'ZERO_RESULTS') throw e;
              continue;
            }
            const first = result?.results?.[0];
            if (!first) { lastReason = 'ZERO_RESULTS'; continue; }
            const candidate = {
              types: first.types, formattedAddress: first.formatted_address,
              lat: first.geometry.location.lat(), lng: first.geometry.location.lng(),
              partialMatch: first.partial_match, locationType: first.geometry.location_type,
            };
            const verdict = validateGeocodeResult(candidate, {
              name: place.name, segment: place.segment, segmentCentre: centre, region: place.region,
            });
            if (verdict.ok) { accepted = { ...candidate, placeId: first.place_id || place.placeId }; break; }
            lastReason = verdict.reason;
          }
          if (accepted) {
            // Confidently mapped and link-less: also save a stable Maps
            // link back onto the item (shows in Schedule/Info, locates
            // directly next time) unless the user cleared one before.
            // Cache identity moves to the link form in the same save, so
            // no re-geocode loop; coords are kept as-is.
            const autoLink = place.hasLink || place.autoLinkOptOut ? null : buildAutoMapsLink({
              name: cleanPlaceName(place.name), lat: accepted.lat, lng: accepted.lng,
              placeId: accepted.placeId,
            });
            savePlace(place, {
              lat: accepted.lat, lng: accepted.lng, placeId: accepted.placeId,
              ...(autoLink ? { googleMapsLink: autoLink, mapsLinkAuto: true } : {}),
              geocodeVersion: GEOCODE_VERSION,
              geocodeQuery: autoLink ? `link:${autoLink}` : place.query,
              geocodeSource: 'name',
            });
          } else {
            // Never cache rejected coordinates. Marker only; any old wrong
            // lat/lng remaining in the record are ignored by version/query.
            savePlace(place, {
              geocodeVersion: GEOCODE_VERSION, geocodeQuery: place.query, geocodeSource: 'rejected',
            });
            locateFailureCache.set(locateCacheKey(currentTrip.id, place), 'not-confident');
            setFailures(prev => ({ ...prev, [place.key]: 'not-confident' }));
            void lastReason;
          }
        } catch (e: any) {
          const reason = e?.code || e?.message || 'Could not locate';
          locateFailureCache.set(locateCacheKey(currentTrip.id, place), reason);
          setFailures(prev => ({ ...prev, [place.key]: reason }));
        } finally {
          setLocating(n => Math.max(0, n - 1));
        }
      }
    })().finally(() => {
      locatingRunningRef.current = false;
      // Places that became visible mid-run (day/category change, saves)
      // get their turn now instead of being cancelled away.
      if (locatingPendingRef.current) {
        locatingPendingRef.current = false;
        setPlaces(prev => [...prev]); // retrigger via visible identity
      }
    });
  }, [mapReady, visible, currentTrip]);

  // Becoming visible again after CSS-hidden: Google Maps needs a resize
  // event, and the centre/zoom from before hiding is restored (no refit,
  // no re-locating — pins and tiles are already there).
  useEffect(() => {
    if (active && !wasActiveRef.current && mapReady && mapRef.current) {
      const g = window.google.maps;
      g.event.trigger(mapRef.current, 'resize');
      if (savedViewportRef.current) {
        mapRef.current.setCenter(savedViewportRef.current.center);
        mapRef.current.setZoom(savedViewportRef.current.zoom);
      }
    }
    if (!active && mapRef.current) {
      savedViewportRef.current = { center: mapRef.current.getCenter(), zoom: mapRef.current.getZoom() };
    }
    wasActiveRef.current = active;
  }, [active, mapReady]);

  // Markers + polyline + bounds
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const g = window.google.maps;
    const locatedNow = visible.filter(p => p.pinnable && p.lat != null && p.lng != null);
    const sig = locatedNow.map((p, i) => `${p.key}@${p.lat},${p.lng}#${i + 1}:${p.name}:${p.googleMapsLink || ''}`).join('|');
    const fitKey = `${currentTrip?.id || ''}|${selectedDay}|${(categoryFilter || []).join(',')}`;
    if (sig === markerSigRef.current && fittedKeyRef.current === fitKey) return;
    const markersUnchanged = sig === markerSigRef.current;
    markerSigRef.current = sig;
    if (markersUnchanged) {
      // Only the fit context changed (day/category): refit existing pins.
      if (locatedNow.length > 1) {
        const b = new g.LatLngBounds();
        locatedNow.forEach(p => b.extend({ lat: p.lat, lng: p.lng }));
        mapRef.current.fitBounds(b, 48);
        fittedKeyRef.current = fitKey;
      }
      return;
    }
    markersRef.current.forEach(m => m.setMap(null));
    markersRef.current = [];
    if (polylineRef.current) { polylineRef.current.setMap(null); polylineRef.current = null; }

    const located = visible.filter(p => p.pinnable && p.lat != null && p.lng != null);
    const bounds = new g.LatLngBounds();
    located.forEach((place, idx) => {
      const number = idx + 1;
      const color = CATEGORY_COLORS[place.category] || CATEGORY_COLORS.other;
      const marker = new g.Marker({
        map: mapRef.current,
        position: { lat: place.lat, lng: place.lng },
        title: place.name,
        label: { text: String(number), color: '#ffffff', fontSize: '11px', fontWeight: 'bold' },
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: 13,
          fillColor: color,
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2,
          labelOrigin: new g.Point(0, 0),
        },
        zIndex: idx + 1,
      });
      marker.addListener('click', () => {
        infoWindowRef.current.setContent(
          `<div style="max-width:240px;font-family:sans-serif">` +
          `<strong>${number}. ${escapeHtml(place.name)}</strong><br/>` +
          `<span style="color:#666">${escapeHtml([place.date, place.time, place.category].filter(Boolean).join(' · '))}</span>` +
          (place.notes ? `<p style="margin:6px 0">${escapeHtml(place.notes)}</p>` : '') +
          `<p style="margin:6px 0 0"><a href="${escapeHtml(mapsSearchUrl(place))}" target="_blank" rel="noopener noreferrer">${escapeHtml(t(mapsLinkLabel(place)))}</a>` +
          ` &nbsp;·&nbsp; <a href="${escapeHtml(directionsUrl(place))}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('Directions'))}</a></p></div>`,
        );
        infoWindowRef.current.open({ map: mapRef.current, anchor: marker });
      });
      markersRef.current.push(marker);
      bounds.extend({ lat: place.lat, lng: place.lng });
    });

    if (located.length > 1) {
      polylineRef.current = new g.Polyline({
        map: mapRef.current,
        path: located.map(p => ({ lat: p.lat, lng: p.lng })),
        geodesic: true,
        strokeColor: '#9333ea',
        strokeOpacity: 0.7,
        strokeWeight: 3,
      });
    }

    // Fit once per trip/day/category context, after locating settles —
    // not on every pin save (which yanked the viewport repeatedly).
    if (locating === 0 && fittedKeyRef.current !== fitKey) {
      if (located.length === 1) {
        mapRef.current.setCenter({ lat: located[0].lat, lng: located[0].lng });
        mapRef.current.setZoom(14);
        fittedKeyRef.current = fitKey;
      } else if (located.length > 1) {
        mapRef.current.fitBounds(bounds, 48);
        fittedKeyRef.current = fitKey;
      }
    }
    if (located.length === 0 && currentTrip && centreAttemptedRef.current !== currentTrip.id) {
      // No pins yet: centre on the trip destination if we can geocode it.
      centreAttemptedRef.current = currentTrip.id;
      const dest = currentTrip.destination || currentTrip.destinations?.[0]?.name;
      if (dest) {
        new g.Geocoder().geocode({ address: dest })
          .then((r: any) => {
            const loc = r?.results?.[0]?.geometry?.location;
            if (loc && mapRef.current) { mapRef.current.setCenter(loc); mapRef.current.setZoom(11); }
          })
          .catch(() => { /* keep default centre */ });
      }
    }
  }, [mapReady, visible, currentTrip, t, selectedDay, categoryFilter, locating]);

  if (!currentTrip) {
    return <div className="text-center text-gray-500 dark:text-[#97a6c9] py-12">{t('Select a trip to see its map.')}</div>;
  }

  const dayLabel = (date: string) => {
    const idx = days.indexOf(date);
    return `${t('Day')} ${idx + 1} · ${date.slice(5)}`;
  };

  const mapActive = !!apiKey && !loadError;
  const visiblePinnable = visible.filter(p => p.pinnable);
  const locatedVisible = visiblePinnable.filter(p => p.lat != null && p.lng != null);
  // With a live map, the numbered list mirrors the pins exactly. Without a
  // key / on load error there are no pins, so list every pinnable place.
  const mainList = mapActive ? locatedVisible : visiblePinnable;
  const notPinned = [
    ...visible.filter(p => !p.pinnable).map(p => ({ place: p, reason: t('Not pinned: generic itinerary item') })),
    ...(mapActive
      ? visiblePinnable.filter(p => p.lat == null || p.lng == null).map(p => ({
          place: p,
          reason: failures[p.key] === 'link-needs-deploy'
            ? t('Saved link needs the deployed site to resolve')
            : failures[p.key] === 'link-unresolved'
              ? t('Could not resolve saved Google Maps link')
              : failures[p.key] ? t('Could not locate confidently') : t('Locating places…'),
        }))
      : []),
  ];

  const placeRow = (place: MapPlace, number: number | null) => (
    <li key={place.key} className="flex items-start gap-3 bg-white dark:bg-[#1a2748] border border-gray-200 dark:border-[#2f4069] rounded-xl px-3 py-2">
      {number != null ? (
        <span
          className="flex-shrink-0 w-6 h-6 rounded-full text-white text-xs font-bold flex items-center justify-center"
          style={{ backgroundColor: CATEGORY_COLORS[place.category] || CATEGORY_COLORS.other }}
        >{number}</span>
      ) : (
        <span className="flex-shrink-0 w-6 h-6 rounded-full bg-gray-200 dark:bg-[#2a3a66] text-gray-500 dark:text-[#97a6c9] text-xs font-bold flex items-center justify-center">–</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-900 dark:text-[#eef2ff] break-words">{place.name}</p>
        <p className="text-xs text-gray-500 dark:text-[#97a6c9]">
          {[place.date, place.time, t(place.category)].filter(Boolean).join(' · ')}
        </p>
        {place.notes && <p className="text-xs text-gray-500 dark:text-[#97a6c9] break-words mt-0.5">{place.notes}</p>}
      </div>
      <div className="flex-shrink-0 flex gap-2">
        <a href={mapsSearchUrl(place)} target="_blank" rel="noopener noreferrer"
           className="inline-flex items-center gap-1 text-xs text-purple-600 dark:text-purple-300 hover:underline">
          <ExternalLink className="w-3.5 h-3.5" />{t(mapsLinkLabel(place))}
        </a>
        <a href={directionsUrl(place)} target="_blank" rel="noopener noreferrer"
           className="inline-flex items-center gap-1 text-xs text-purple-600 dark:text-purple-300 hover:underline">
          <Navigation className="w-3.5 h-3.5" />{t('Directions')}
        </a>
      </div>
    </li>
  );

  const placeList = (
    <>
      <ol className="mt-4 space-y-2">
        {mainList.map((place, i) => placeRow(place, i + 1))}
        {mainList.length === 0 && notPinned.length === 0 && (
          <li className="text-center text-gray-500 dark:text-[#97a6c9] text-sm py-8">
            {t('No places yet. Add schedule items or hotel/restaurant info and they will appear here.')}
          </li>
        )}
      </ol>
      {notPinned.length > 0 && (
        <div className="mt-4 bg-gray-50 dark:bg-[#0e1730] border border-gray-200 dark:border-[#2f4069] rounded-2xl p-3">
          <p className="text-xs font-semibold text-gray-700 dark:text-[#d3dbf0]">
            {t('Not shown on map')} ({notPinned.length})
          </p>
          <p className="text-xs text-gray-500 dark:text-[#97a6c9] mt-1">
            {t('Add a Google Maps link in Schedule to pin it exactly.')}
          </p>
          <ul className="mt-2 space-y-1.5">
            {notPinned.map(({ place, reason }) => (
              <li key={place.key} className="flex items-baseline gap-2 text-xs text-gray-600 dark:text-[#b4c0de]">
                <span className="font-medium text-gray-800 dark:text-[#e6ebfb] break-words">{place.name}</span>
                <span className="text-gray-400 dark:text-[#7e8fb8] flex-shrink-0">{[place.date, place.time].filter(Boolean).join(' ')}</span>
                <span className="text-gray-500 dark:text-[#97a6c9]">· {reason}</span>
                <a href={mapsSearchUrl(place)} target="_blank" rel="noopener noreferrer"
                   className="ml-auto flex-shrink-0 inline-flex items-center gap-1 text-purple-600 dark:text-purple-300 hover:underline">
                  <ExternalLink className="w-3.5 h-3.5" />{t(mapsLinkLabel(place))}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );

  return (
    <div className="w-full max-w-full">
      <div className="flex items-center gap-2 mb-3">
        <MapPin className="w-5 h-5 text-purple-600 dark:text-purple-300" />
        <h2 className="text-lg font-semibold text-gray-900 dark:text-[#eef2ff]">{t('Map')}</h2>
        <span className="text-sm text-gray-500 dark:text-[#97a6c9] truncate">{currentTrip.name}</span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1" role="tablist" aria-label={t('Map day filter')}>
        <button
          type="button"
          onClick={() => setSelectedDay('all')}
          className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${selectedDay === 'all' ? 'bg-purple-500 text-white border-purple-500' : 'bg-white dark:bg-[#1a2748] text-gray-600 dark:text-[#b4c0de] border-gray-300 dark:border-[#3a4f7d] hover:border-purple-300 dark:hover:border-purple-400/50'}`}
        >{t('All days')}</button>
        {showRemaining && (
          <button
            type="button"
            onClick={() => setSelectedDay('remaining')}
            className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${selectedDay === 'remaining' ? 'bg-purple-500 text-white border-purple-500' : 'bg-white dark:bg-[#1a2748] text-gray-600 dark:text-[#b4c0de] border-gray-300 dark:border-[#3a4f7d] hover:border-purple-300 dark:hover:border-purple-400/50'}`}
          >{t('Remaining')}</button>
        )}
        {days.map(date => (
          <button
            key={date}
            type="button"
            onClick={() => setSelectedDay(date)}
            className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${selectedDay === date ? 'bg-purple-500 text-white border-purple-500' : 'bg-white dark:bg-[#1a2748] text-gray-600 dark:text-[#b4c0de] border-gray-300 dark:border-[#3a4f7d] hover:border-purple-300 dark:hover:border-purple-400/50'}`}
          >{dayLabel(date)}</button>
        ))}
      </div>

      {!apiKey && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/40 rounded-2xl p-4 text-sm text-amber-900 dark:text-amber-200">
          <p className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{t('Map not set up yet')}</p>
          <p className="mt-2">
            {t('The interactive map needs a Google Maps API key. Create one in Google Cloud (enable Maps JavaScript API and Geocoding API, restrict the key to this site), set VITE_GOOGLE_MAPS_API_KEY in Netlify environment variables (and local .env), then redeploy. See MAP_SETUP.md in the project for exact steps.')}
          </p>
          <p className="mt-2">{t('Your places are listed below with links in the meantime.')}</p>
        </div>
      )}

      {apiKey && loadError && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-400/40 rounded-2xl p-4 text-sm text-red-800 dark:text-red-200">
          <p className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{t('Could not load Google Maps')}</p>
          <p className="mt-2 break-words">{loadError}</p>
          <p className="mt-2">{t('Your places are listed below with links in the meantime.')}</p>
        </div>
      )}

      {apiKey && !loadError && (
        <>
          <div className="relative w-full rounded-2xl overflow-hidden border border-gray-200 dark:border-[#2f4069]" style={{ height: '60vh', minHeight: 320 }}>
            <div ref={mapDivRef} className="absolute inset-0" />
            {!mapReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-gray-50 dark:bg-[#0e1730] text-gray-500 dark:text-[#97a6c9] text-sm gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />{t('Loading map…')}
              </div>
            )}
          </div>
          {locating > 0 && (
            <p className="mt-2 text-xs text-gray-500 dark:text-[#97a6c9] flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {t('Locating places…')} ({locating})
            </p>
          )}
        </>
      )}

      {placeList}
    </div>
  );
}
