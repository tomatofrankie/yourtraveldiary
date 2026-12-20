import type { Handler } from '@netlify/functions';
import { isAllowedMapsUrl, parseMapsLink } from '../../src/utils/mapsLink';
import { verifyIdToken } from './groq-proxy';

/**
 * Resolve a saved Google Maps short link (maps.app.goo.gl, goo.gl/maps,
 * g.co/kgs, cid-only links) to the place it points at.
 *
 * The browser cannot follow these redirects itself (CORS), so the client
 * posts the saved link here; we follow redirects server-side and return
 * the final URL plus whatever coordinates / query / place id it carries.
 * The client then pins directly from that — saved-link items never pass
 * through the name-geocoding confidence gate.
 *
 * SSRF safety: only allowlisted Google Maps hosts may be fetched, every
 * redirect hop is re-validated against the same allowlist, redirects are
 * capped, and each hop times out. Auth matches groq-proxy: a Firebase ID
 * token is required, so this is not an open redirect oracle.
 */

const DEFAULT_PROJECT_ID = 'yourtraveldiary-49331';
const MAX_REDIRECTS = 5;
const HOP_TIMEOUT_MS = 8000;

function json(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}
function err(statusCode: number, message: string) {
  return json(statusCode, { error: { message } });
}

export interface ResolvedMapsLink {
  finalUrl: string;
  coords: { lat: number; lng: number } | null;
  viewportCoords: { lat: number; lng: number } | null;
  query: string | null;
  placeId: string | null;
}

type FetchFn = (url: string, init?: Record<string, unknown>) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
}>;

/**
 * Follow redirects from an allowlisted Maps URL, validating every hop.
 * Throws on disallowed hosts, redirect loops/overruns, or timeouts.
 */
export async function resolveMapsLink(
  rawUrl: string,
  fetchFn: FetchFn = fetch as unknown as FetchFn,
): Promise<ResolvedMapsLink> {
  let current = rawUrl.trim();
  if (!isAllowedMapsUrl(current)) {
    throw new Error('URL is not an allowed Google Maps link');
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchFn(current, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(HOP_TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; YourSimpleTravelDiary/1.0)' },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error('Redirect without Location header');
      const next = new URL(location, current).toString();
      if (!isAllowedMapsUrl(next)) {
        throw new Error('Redirect to a non-Maps host refused');
      }
      current = next;
      continue;
    }
    if (res.status >= 400) throw new Error(`Maps link fetch failed: ${res.status}`);
    const parsed = parseMapsLink(current);
    return {
      finalUrl: current,
      coords: parsed.coords,
      viewportCoords: parsed.viewportCoords,
      query: parsed.query,
      placeId: parsed.placeId,
    };
  }
  throw new Error('Too many redirects');
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return err(405, 'Method Not Allowed');

  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const authHeader = event.headers.authorization || event.headers.Authorization || '';
  const idToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!idToken) return err(401, 'Please sign in to resolve Maps links.');
  try {
    await verifyIdToken(idToken, projectId);
  } catch {
    return err(401, 'Please sign in to resolve Maps links.');
  }

  let url = '';
  try {
    url = String(JSON.parse(event.body || '{}').url || '').trim();
  } catch {
    return err(400, 'Invalid JSON body');
  }
  if (!url || url.length > 2048) return err(400, 'Missing or oversized url');
  if (!isAllowedMapsUrl(url)) return err(400, 'URL is not an allowed Google Maps link');

  try {
    const resolved = await resolveMapsLink(url);
    if (!resolved.coords && !resolved.query && !resolved.placeId && !resolved.viewportCoords) {
      return err(422, 'Link resolved but carried no place information');
    }
    return json(200, resolved);
  } catch (e) {
    return err(502, e instanceof Error ? e.message : 'Could not resolve Maps link');
  }
};
