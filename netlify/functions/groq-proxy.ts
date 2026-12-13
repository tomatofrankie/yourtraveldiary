import type { Handler } from '@netlify/functions';

/**
 * AI proxy.
 *
 * - Server key: set GROQ_API_KEY in Netlify env vars. Signed-in users can
 *   then use the AI chat with no setup, subject to a per-user daily quota
 *   (AI_DAILY_LIMIT, default 30).
 * - BYOK: if the client sends its own apiKey ("advanced" setting in the UI),
 *   that key is used instead and the quota does not apply.
 * - Auth: a Firebase ID token (Authorization: Bearer <idToken>) is required
 *   for BOTH paths, so unauthenticated callers can neither spend the server
 *   key nor use this function as an open relay. The app is login-gated, and
 *   local dev should use `netlify dev` (npm run dev:netlify) so the function
 *   runs; plain `vite dev` has no function and the UI shows a clear error.
 */

const DEFAULT_PROJECT_ID = 'yourtraveldiary-49331';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const ALLOWED_MODELS = new Set(['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
const DEFAULT_MODEL = 'openai/gpt-oss-120b'; // llama-3.3-70b-versatile was retired by Groq on 2026-08-16

function json(statusCode: number, body: unknown, headers: Record<string, string> = {}) {
  return { statusCode, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) };
}
function err(statusCode: number, message: string, extra: Record<string, unknown> = {}) {
  return json(statusCode, { error: { message, ...extra } });
}

// --- Firebase ID token verification (RS256 via Google JWKS, WebCrypto) ---
let jwksCache: { keys: any[]; fetchedAt: number } | null = null;

async function getJwks(): Promise<any[]> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < 60 * 60 * 1000) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const data: any = await res.json();
  jwksCache = { keys: data.keys || [], fetchedAt: Date.now() };
  return jwksCache.keys;
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

export async function verifyIdToken(token: string, projectId: string): Promise<{ uid: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(headerB64)));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadB64)));
  if (header.alg !== 'RS256') throw new Error('Unexpected alg');
  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now) throw new Error('Token expired');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Bad issuer');
  if (payload.aud !== projectId) throw new Error('Bad audience');
  if (!payload.sub) throw new Error('No subject');

  const keys = await getJwks();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new Error('Unknown signing key');
  const key = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key,
    b64urlToBytes(signatureB64) as BufferSource,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`) as BufferSource,
  );
  if (!ok) throw new Error('Bad signature');
  return { uid: payload.sub };
}

// --- Daily quota (server key only) ---
// Primary counter lives in Firestore userProfiles/{uid} (aiUsageDate /
// aiUsageCount), read+incremented via REST with the user's own ID token —
// the app already writes groqKey to that doc, so rules should allow it.
// If Firestore is unreachable or rules deny it we FAIL OPEN to an in-memory
// per-instance counter: a broken counter must not break the chat for
// everyone, and the in-memory limit still caps abuse per warm instance.
// (Trade-off: quota is best-effort, not billing-grade. Race between two
// simultaneous requests can under-count by one.)
const memoryUsage = new Map<string, { date: string; count: number }>();

function todayHK(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(new Date());
}

async function checkAndCountQuota(
  uid: string, idToken: string, projectId: string, limit: number,
): Promise<{ allowed: boolean; used: number }> {
  const date = todayHK();
  const docUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/userProfiles/${encodeURIComponent(uid)}`;
  try {
    const getRes = await fetch(docUrl, { headers: { Authorization: `Bearer ${idToken}` } });
    let used = 0;
    if (getRes.ok) {
      const doc: any = await getRes.json();
      if (doc.fields?.aiUsageDate?.stringValue === date) {
        used = Number(doc.fields?.aiUsageCount?.integerValue ?? 0);
      }
    } else if (getRes.status !== 404) {
      throw new Error(`Firestore read ${getRes.status}`);
    }
    if (used >= limit) return { allowed: false, used };
    const patchRes = await fetch(
      `${docUrl}?updateMask.fieldPaths=aiUsageDate&updateMask.fieldPaths=aiUsageCount`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            aiUsageDate: { stringValue: date },
            aiUsageCount: { integerValue: String(used + 1) },
          },
        }),
      },
    );
    if (!patchRes.ok) throw new Error(`Firestore write ${patchRes.status}`);
    return { allowed: true, used: used + 1 };
  } catch (e) {
    console.warn('[groq-proxy] Firestore quota unavailable, using in-memory counter:', e);
    const entry = memoryUsage.get(uid);
    const used = entry && entry.date === date ? entry.count : 0;
    if (used >= limit) return { allowed: false, used };
    memoryUsage.set(uid, { date, count: used + 1 });
    return { allowed: true, used: used + 1 };
  }
}

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') return err(405, 'Method Not Allowed');

  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const authHeader = event.headers.authorization || event.headers.Authorization || '';
  const idToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!idToken) return err(401, 'Please sign in to use the AI assistant.');

  let uid: string;
  try {
    ({ uid } = await verifyIdToken(idToken, projectId));
  } catch (e: any) {
    console.warn('[groq-proxy] token verification failed:', e?.message);
    return err(401, 'Your sign-in has expired. Please sign in again to use the AI assistant.');
  }

  let body: any;
  try { body = JSON.parse(event.body || '{}'); } catch { return err(400, 'Invalid request body.'); }
  const { apiKey: clientKey, messages, model } = body;
  if (!Array.isArray(messages) || messages.length === 0) return err(400, 'Missing messages.');
  if (messages.length > 60 || JSON.stringify(messages).length > 120_000) {
    return err(413, 'That request is too large. Please shorten it and try again.');
  }

  const usingOwnKey = typeof clientKey === 'string' && clientKey.trim().length > 0;
  const apiKey = usingOwnKey ? clientKey.trim() : process.env.GROQ_API_KEY;
  if (!apiKey) {
    return err(503, 'AI is not configured on the server yet. The app owner needs to set GROQ_API_KEY in Netlify, or you can add your own Groq key in the AI assistant settings (advanced).');
  }

  let remaining: number | undefined;
  if (!usingOwnKey) {
    const limit = Math.max(1, Number(process.env.AI_DAILY_LIMIT) || 30);
    const quota = await checkAndCountQuota(uid, idToken, projectId, limit);
    if (!quota.allowed) {
      return err(429,
        `You've reached today's AI limit (${limit} messages). It resets tomorrow — or add your own Groq key in the AI assistant settings (advanced) for unlimited use.`,
        { code: 'ai_daily_limit', limit, used: quota.used, resets: 'tomorrow (Hong Kong time)' });
    }
    remaining = Math.max(0, limit - quota.used);
  }

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL,
        messages,
        max_completion_tokens: 4096,
        reasoning_effort: 'low',
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (remaining !== undefined && data && typeof data === 'object') data.aiRemainingToday = remaining;
    return json(res.status, data);
  } catch (e: any) {
    console.error('[groq-proxy] Groq request failed:', e);
    return err(502, 'Could not reach the AI service. Please try again in a moment.');
  }
};
