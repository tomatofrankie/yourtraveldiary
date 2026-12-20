/**
 * Parsing for saved Google Maps links.
 *
 * A saved link is the user telling us exactly which place they mean, so
 * items with one are located directly from the link and never pass through
 * the name-geocoding confidence gate in TripMap. This module extracts
 * whatever a link form carries client-side:
 *
 * - exact coordinates: !3d<lat>!4d<lng> (place), ll=/center=, q=<lat,lng>
 * - viewport centre: @<lat>,<lng> (close, but not necessarily the place;
 *   used only as a fallback when no exact coords / geocodable query)
 * - a geocodable query: q=/query=/destination=/daddr=, /maps/place/<name>,
 *   /maps/search/<q>, directions final destination
 * - a place id: query_place_id / destination_place_id / place_id
 * - short links (maps.app.goo.gl, goo.gl/maps, g.co/kgs) and cid/ftid-only
 *   links carry nothing parseable; they need server-side redirect
 *   resolution (netlify/functions/resolve-maps-link.ts) because the
 *   browser cannot follow their redirects cross-origin (CORS).
 */

export interface ParsedMapsLink {
  /** Exact place coordinates from the link itself, if present. */
  coords: { lat: number; lng: number } | null;
  /** Viewport centre (@lat,lng) — fallback only, may be offset. */
  viewportCoords: { lat: number; lng: number } | null;
  /** Geocodable place query extracted from the link, if any. */
  query: string | null;
  placeId: string | null;
  /** True when nothing usable is in the URL (short link, cid-only, …). */
  needsResolve: boolean;
  isShortLink: boolean;
}

const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.co']);
const MAPS_HOSTS = new Set(['google.com', 'www.google.com', 'maps.google.com']);

/** Hosts the server-side resolver is allowed to fetch (SSRF allowlist). */
export function isAllowedMapsHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return SHORT_HOSTS.has(h) || MAPS_HOSTS.has(h);
}

export function isAllowedMapsUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (!isAllowedMapsHost(url.hostname)) return false;
    // google.com is only allowed for Maps paths, not arbitrary Google pages.
    if (MAPS_HOSTS.has(url.hostname.toLowerCase()) && url.hostname.toLowerCase() !== 'maps.google.com') {
      return url.pathname.startsWith('/maps');
    }
    return true;
  } catch {
    return false;
  }
}

const COORD_PAIR = /^(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/;

function coordPair(value: string | null | undefined): { lat: number; lng: number } | null {
  if (!value) return null;
  const m = value.trim().match(COORD_PAIR);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).trim();
  } catch {
    return s.replace(/\+/g, ' ').trim();
  }
}

export function parseMapsLink(link?: string | null): ParsedMapsLink {
  const empty: ParsedMapsLink = {
    coords: null, viewportCoords: null, query: null,
    placeId: null, needsResolve: false, isShortLink: false,
  };
  const raw = (link || '').trim();
  if (!raw) return empty;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // Not a URL at all (e.g. pasted place name): treat as a direct query.
    return { ...empty, query: raw };
  }

  const host = url.hostname.toLowerCase();
  const isShortLink = SHORT_HOSTS.has(host);
  const params = url.searchParams;
  const path = url.pathname;

  // Exact place coordinates: data=...!3d<lat>!4d<lng>... (also in path).
  let coords: { lat: number; lng: number } | null = null;
  const dataMatch = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (dataMatch) coords = coordPair(`${dataMatch[1]},${dataMatch[2]}`);
  if (!coords) coords = coordPair(params.get('ll')) || coordPair(params.get('center'));

  // Viewport centre @lat,lng[,zoom].
  let viewportCoords: { lat: number; lng: number } | null = null;
  const atMatch = path.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) viewportCoords = coordPair(`${atMatch[1]},${atMatch[2]}`);

  const placeId =
    params.get('query_place_id') || params.get('destination_place_id') ||
    params.get('place_id') || null;

  // Geocodable query, most specific first. Directions links (api=1
  // destination=, daddr=, /maps/dir/<from>/…/<final>) resolve to the
  // FINAL destination — that is the place the itinerary item is about;
  // intermediate stops are not pinned.
  let query: string | null = null;
  const paramQuery =
    params.get('destination') || params.get('daddr') ||
    params.get('q') || params.get('query');
  if (paramQuery) {
    const asCoords = coordPair(paramQuery);
    if (asCoords) coords = coords || asCoords;
    else query = decodeSegment(paramQuery);
  }
  if (!query) {
    const placeMatch = path.match(/\/maps\/place\/([^/]+)/);
    const searchMatch = path.match(/\/maps\/search\/([^/]+)/);
    if (placeMatch) query = decodeSegment(placeMatch[1]);
    else if (searchMatch) query = decodeSegment(searchMatch[1]);
  }
  if (!query) {
    const dirMatch = path.match(/\/maps\/dir\/(.+)/);
    if (dirMatch) {
      const segments = dirMatch[1].split('/').map(decodeSegment).filter(Boolean);
      // Drop a trailing @viewport segment if present.
      const stops = segments.filter(s => !s.startsWith('@'));
      const finalStop = stops[stops.length - 1];
      if (finalStop) {
        const asCoords = coordPair(finalStop);
        if (asCoords) coords = coords || asCoords;
        else query = finalStop;
      }
    }
  }
  // A query that is just the viewport coords adds nothing.
  if (query && coordPair(query)) {
    coords = coords || coordPair(query);
    query = null;
  }

  const needsResolve = !coords && !query && !placeId && !viewportCoords;
  return { coords, viewportCoords, query, placeId, needsResolve, isShortLink };
}

/**
 * Stable link for a place the Map confidently located by name, saved back
 * onto the itinerary item so it shows in Schedule/Info and locates
 * directly (ungated) next time. Place-id form when available (exact
 * place), otherwise the coordinates form. Both parse back through
 * parseMapsLink to the same place/coords.
 */
export function buildAutoMapsLink(place: {
  name: string; lat: number; lng: number; placeId?: string;
}): string {
  if (place.placeId) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.name)}&query_place_id=${encodeURIComponent(place.placeId)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
}

/** Normalised key tying a link opt-out to the place name it was made for. */
export function mapsLinkOptOutKey(name: string): string {
  return (name || '').trim().toLowerCase();
}


// A Maps URL stated anywhere in free text: full https:// link, or a bare
// short link pasted without the scheme (maps.app.goo.gl/xxxx — the form
// validation used to reject those, so they end up in Details/Notes).
// Host-checked so booking/shopping links never count. Country Google
// domains (google.com.hk/maps, google.co.jp/maps…) count as Maps links
// for reading/parsing; the server resolver allowlist stays narrower.
const MAPS_URL_IN_TEXT =
  /(?:https?:\/\/)?(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co|maps\.google\.[a-z.]+|(?:www\.)?google\.[a-z.]+\/maps)(?:\/\S*)?/i;

export function extractMapsUrl(text?: string | null): string | undefined {
  if (!text) return undefined;
  for (const m of text.matchAll(new RegExp(MAPS_URL_IN_TEXT.source, 'gi'))) {
    // Not a substring of some other URL/word (example.com/google.com/maps).
    const before = m.index > 0 ? text[m.index - 1] : '';
    if (/[A-Za-z0-9./-]/.test(before)) continue;
    const cleaned = m[0].replace(/[)\].,;:!?'"”’»】）」。、；：！？]+$/, '');
    const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    try {
      const url = new URL(withScheme);
      // Require a path after the host so a mere mention of
      // "maps.app.goo.gl" in prose is not treated as a stated link.
      const host = url.hostname.toLowerCase();
      if ((url.pathname === '/' || url.pathname === '') && !url.search) continue;
      // Short links need an id segment: goo.gl/maps/<id>, maps.app.goo.gl/<id>.
      if (host === 'goo.gl' && !/^\/maps\/[^/]+/.test(url.pathname)) continue;
      if ((host === 'maps.app.goo.gl' || host === 'g.co') && !/^\/[^/]+/.test(url.pathname)) continue;
      return withScheme;
    } catch {
      continue;
    }
  }
  return undefined;
}

/** Normalise a link-field value: bare short link -> https URL; text with
 *  an embedded Maps URL -> that URL; anything else returned trimmed. */
export function normalizeMapsLinkInput(raw?: string | null): string {
  const v = (raw || '').trim();
  if (!v) return '';
  return extractMapsUrl(v) || v;
}

/** Remove any Maps URL (full or bare) from display/query text. */
export function stripMapsUrl(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(new RegExp(MAPS_URL_IN_TEXT.source, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-–—:：·,，]\s*/, '')
    .replace(/\s*[-–—:：·,，]$/, '')
    .trim();
}

export interface MapsLinkState {
  googleMapsLink?: string;
  // Legacy/alternate field names older imports or AI-created records may
  // carry. Canonical writes always use googleMapsLink; reads accept these.
  googleMapsUrl?: string;
  mapLink?: string;
  mapsLink?: string;
  locationUrl?: string;
  url?: string;
  link?: string;
  notes?: string;
  // Free-text fields a stated Maps link may be pasted into instead of the
  // dedicated link field (Details is `location` on schedule items).
  location?: string;
  details?: string;
  description?: string;
  address?: string;
  name?: string;
  mapsLinkAuto?: boolean;
  mapsLinkOptOutFor?: string;
}

/**
 * The saved Maps link on an item, wherever it was stored. Canonical field
 * is googleMapsLink (every form/import in the app writes it), but records
 * created by older imports/AI may carry an alias field, or a Maps URL
 * pasted into notes. Generic url/link fields only count when they point
 * at Google Maps, so a shopping/booking link is never mistaken for one.
 */
export function savedMapsLink(item: MapsLinkState | undefined | null): string | undefined {
  if (!item) return undefined;
  for (const v of [item.googleMapsLink, item.googleMapsUrl, item.mapLink, item.mapsLink, item.locationUrl]) {
    if (v?.trim()) return normalizeMapsLinkInput(v);
  }
  for (const v of [item.url, item.link]) {
    if (v?.trim()) {
      const found = extractMapsUrl(v);
      if (found) return found;
    }
  }
  // A link stated in any free-text field counts: Details/location,
  // details, description, address, notes, or the info name. This is
  // where a pasted link lands when the dedicated field was missed or a
  // bare short link was rejected by form validation.
  for (const v of [item.location, item.details, item.description, item.address, item.notes, item.name]) {
    const found = extractMapsUrl(v);
    if (found) return found;
  }
  return undefined;
}

/**
 * Resolve link provenance when the user saves an edit form.
 * - Link unchanged: keep auto flag as-is.
 * - Link added/changed by hand: manual link, auto flag + opt-out cleared.
 * - Link cleared: record opt-out for the (new) place name so the Map
 *   does not re-add a link the user just removed; renaming re-allows.
 * - Still no link: keep a previous opt-out only while the name matches.
 * Never returns undefined-valued keys: Firestore setDoc rejects them
 * (Info add failure 2026-12-18); cleared provenance is false/''.
 */
export function resolveMapsLinkEdit(
  prev: MapsLinkState | undefined,
  nextLink: string | undefined,
  placeName: string,
): MapsLinkState {
  const next = normalizeMapsLinkInput(nextLink);
  const prevLink = savedMapsLink(prev) || '';
  // Only the canonical field is edited by the form. A link stated in
  // Details/notes is not "cleared" by saving the form with an empty link
  // field, and must not record an opt-out or be overwritten.
  const prevCanonical = prev?.googleMapsLink ? normalizeMapsLinkInput(prev.googleMapsLink) : '';
  const key = mapsLinkOptOutKey(placeName);
  if (next) {
    if (next === prevCanonical) {
      return { googleMapsLink: next, mapsLinkAuto: prev?.mapsLinkAuto ?? false, mapsLinkOptOutFor: '' };
    }
    if (next === prevLink) {
      // User promoted their stated (Details/notes) link into the field:
      // it is their link, never auto.
      return { googleMapsLink: next, mapsLinkAuto: false, mapsLinkOptOutFor: '' };
    }
    return { googleMapsLink: next, mapsLinkAuto: false, mapsLinkOptOutFor: '' };
  }
  if (prevCanonical) {
    return { googleMapsLink: '', mapsLinkAuto: false, mapsLinkOptOutFor: key };
  }
  if (prevLink) {
    // Stated link elsewhere, form field empty: leave everything as-is.
    return {
      googleMapsLink: prev?.googleMapsLink || '',
      mapsLinkAuto: prev?.mapsLinkAuto ?? false,
      mapsLinkOptOutFor: prev?.mapsLinkOptOutFor ?? '',
    };
  }
  return {
    googleMapsLink: '',
    mapsLinkAuto: false,
    mapsLinkOptOutFor: prev?.mapsLinkOptOutFor === key ? key : '',
  };
}

/** Whether the Map may auto-add a link to this item right now. */
export function mayAutoAddMapsLink(item: MapsLinkState, placeName: string): boolean {
  if (savedMapsLink(item)) return false; // never overwrite
  return item.mapsLinkOptOutFor !== mapsLinkOptOutKey(placeName);
}

/** True only when the user explicitly cleared a link for this place name. */
export function hasMapsLinkOptOut(item: MapsLinkState, placeName: string): boolean {
  return item.mapsLinkOptOutFor === mapsLinkOptOutKey(placeName);
}

export interface MapPlacePatch {
  googleMapsLink?: string;
  mapsLinkAuto?: boolean;
  geocodeSource?: 'link' | 'name' | 'rejected';
  [key: string]: unknown;
}

/**
 * Guard a Map-view save against the LATEST stored item.
 *
 * The Map keeps place snapshots (and stays mounted, hidden, while the user
 * edits items in List/Schedule). Saving `{...snapshot, ...patch}` therefore
 * rewrote the whole record from stale data — including an old/absent
 * googleMapsLink — silently overwriting a link the user had just saved
 * (Chan's 天神 shopping item, 2026-12-15). This merge is the airtight rule:
 *
 * - The patch is applied onto the latest item, never the snapshot, so
 *   user fields (link/location/notes/name/…) are never clobbered.
 * - An auto-added link in the patch is dropped if the latest item has ANY
 *   stated link (canonical, alias, or in Details/notes/bare form) or an
 *   opt-out. Auto-add only ever fills a truly link-less item.
 * - A name-geocode/rejected patch is aborted entirely if the latest item
 *   gained a stated link since the snapshot: name results must never
 *   replace link-derived coordinates.
 * - A link-derived patch is aborted if the stated link changed since the
 *   snapshot: it located the old link, not the current one.
 * Returns the merged item to save, or null to save nothing.
 */
export function mergeMapPlacePatch<T extends MapsLinkState>(
  latest: T | undefined | null,
  snapshotLink: string | undefined,
  patch: MapPlacePatch,
  placeName: string,
): T | null {
  if (!latest) return null; // deleted since snapshot: never resurrect
  const latestLink = savedMapsLink(latest);
  const snapLink = snapshotLink ? normalizeMapsLinkInput(snapshotLink) : undefined;
  const linkChanged = (latestLink || '') !== (snapLink || '');

  if (patch.geocodeSource === 'link' && linkChanged) return null;
  if ((patch.geocodeSource === 'name' || patch.geocodeSource === 'rejected') &&
      latestLink && linkChanged) return null;

  const safePatch: MapPlacePatch = { ...patch };
  if (safePatch.googleMapsLink && safePatch.mapsLinkAuto) {
    // Auto-add: only into a truly link-less, non-opted-out latest item.
    if (latestLink || hasMapsLinkOptOut(latest, placeName)) {
      delete safePatch.googleMapsLink;
      delete safePatch.mapsLinkAuto;
      // Cache identity must not claim the auto link we did not save.
      if (typeof safePatch.geocodeQuery === 'string' &&
          safePatch.geocodeQuery.startsWith('link:')) {
        delete safePatch.geocodeQuery;
        delete safePatch.geocodeVersion;
        delete safePatch.geocodeSource;
      }
      // If nothing but the blocked auto-link remained, save nothing.
      if (!Object.keys(safePatch).length) return null;
    }
  }
  return { ...latest, ...safePatch } as T;
}

/** True when the item's saved link was auto-generated by the Map view. */
export function isAutoMapsLink(item: MapsLinkState | undefined | null): boolean {
  if (!item) return false;
  if (item.mapsLinkAuto) return true;
  const link = item.googleMapsLink?.trim();
  if (!link) return false;
  // Auto form built by buildAutoMapsLink (place-id or coords search URL).
  // Only treated as auto when provenance flag is absent but the exact
  // generated shape matches; a user link in any other form is manual.
  return /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=(?:[^&]*&query_place_id=[^&]+|-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)$/.test(link);
}

export interface GuardedMapsLinkSave<T> { item: T; blocked: boolean }

/**
 * Storage-layer monotonic guard (defence in depth, 2026-12-15): a
 * non-explicit save must never replace a user's saved Maps link with an
 * empty or auto-generated one, nor with a different (stale-snapshot)
 * link. Only explicit user link edits (edit forms, JSON editor) may
 * change/clear a user link. Auto links may be replaced freely.
 */
export function guardMapsLinkSave<T extends MapsLinkState>(
  existing: T | undefined | null,
  incoming: T,
  explicitLinkEdit = false,
): GuardedMapsLinkSave<T> {
  if (explicitLinkEdit || !existing) return { item: incoming, blocked: false };
  const existingLink = savedMapsLink(existing);
  if (!existingLink || isAutoMapsLink(existing)) return { item: incoming, blocked: false };
  const incomingLink = savedMapsLink(incoming);
  if (incomingLink === existingLink) return { item: incoming, blocked: false };
  const item: T = {
    ...incoming,
    googleMapsLink: existing.googleMapsLink?.trim() ? existing.googleMapsLink : existingLink,
    mapsLinkAuto: existing.mapsLinkAuto ?? false,
    mapsLinkOptOutFor: existing.mapsLinkOptOutFor ?? '',
  };
  // Cache identity must not claim an auto link we refused to save.
  const q = (item as Record<string, unknown>).geocodeQuery;
  if (typeof q === 'string' && q.startsWith('link:') && q !== `link:${existingLink}`) {
    delete (item as Record<string, unknown>).geocodeQuery;
    delete (item as Record<string, unknown>).geocodeVersion;
    delete (item as Record<string, unknown>).geocodeSource;
  }
  return { item, blocked: true };
}

/**
 * Sync merge for one item: a user link beats an empty/auto link
 * regardless of updatedAt (a Map auto-save or a stale cloud copy must
 * not win over a link the user pasted, even if its timestamp is newer).
 * Two different user links: newer updatedAt wins.
 */
export function mergeSyncedMapsLink<T extends MapsLinkState & { updatedAt?: number }>(
  local: T | undefined | null,
  fetched: T,
): T {
  if (!local) return fetched;
  const localLink = savedMapsLink(local);
  const fetchedLink = savedMapsLink(fetched);
  if (!localLink || isAutoMapsLink(local)) return fetched;
  if (fetchedLink && !isAutoMapsLink(fetched)) {
    // Both user links: trust the newer record.
    // Newer local record wins whole (incl. self-healed coords); older
    // local keeps only its link provenance over the fetched record.
    return (local.updatedAt ?? 0) > (fetched.updatedAt ?? 0)
      ? { ...fetched, ...local, googleMapsLink: local.googleMapsLink?.trim() ? local.googleMapsLink : localLink }
      : fetched;
  }
  if (fetchedLink === localLink) {
    // Same user link both sides: a newer local record (e.g. coords just
    // self-healed from the link, cloud write still in flight) must not
    // be rolled back to stale fetched coords by a sync.
    return (local.updatedAt ?? 0) > (fetched.updatedAt ?? 0) ? { ...fetched, ...local } : fetched;
  }
  return {
    ...fetched,
    googleMapsLink: local.googleMapsLink?.trim() ? local.googleMapsLink : localLink,
    mapsLinkAuto: local.mapsLinkAuto ?? false,
    mapsLinkOptOutFor: local.mapsLinkOptOutFor ?? '',
  };
}
