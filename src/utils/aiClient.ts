import { auth, db } from './firebase';
import { doc, getDoc, setDoc, deleteField } from 'firebase/firestore';

/**
 * Shared AI client. By default the server-side key (Netlify GROQ_API_KEY)
 * is used via /.netlify/functions/groq-proxy — no user setup needed.
 * A user's own Groq key (advanced setting) overrides it and bypasses the
 * daily quota. Every request carries the Firebase ID token; the proxy
 * verifies it before spending either key.
 */

export const GROQ_KEY_STORAGE = 'groq_api_key';
export const AI_MODEL = 'openai/gpt-oss-120b'; // llama-3.3-70b-versatile was retired by Groq on 2026-08-16

export class AiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The user's own (BYOK) key, if they saved one. Local first, then Firestore. */
export async function loadOwnKey(): Promise<string | null> {
  const local = localStorage.getItem(GROQ_KEY_STORAGE);
  if (local) return local;
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const snap = await getDoc(doc(db, 'userProfiles', user.uid));
    return snap.data()?.groqKey ?? null;
  } catch {
    return null;
  }
}

export async function saveOwnKey(key: string): Promise<void> {
  const trimmed = key.trim();
  const user = auth.currentUser;
  if (user) {
    await setDoc(doc(db, 'userProfiles', user.uid), { groqKey: trimmed }, { merge: true });
    localStorage.removeItem(GROQ_KEY_STORAGE);
  } else {
    localStorage.setItem(GROQ_KEY_STORAGE, trimmed);
  }
}

/** Remove the user's own key so the server default is used again. */
export async function clearOwnKey(): Promise<void> {
  localStorage.removeItem(GROQ_KEY_STORAGE);
  const user = auth.currentUser;
  if (user) {
    try {
      await setDoc(doc(db, 'userProfiles', user.uid), { groqKey: deleteField() }, { merge: true });
    } catch (e) {
      console.error('[aiClient] Failed to clear key in Firestore:', e);
    }
  }
}

export interface AiMessage { role: string; content: string }

/**
 * Send a chat completion through the proxy. Returns the assistant text.
 * Throws AiError with a user-friendly message (sign-in, quota,
 * server-not-configured, rate limit, network).
 */
export async function callAi(
  messages: AiMessage[],
  opts: { ownKey?: string | null; signal?: AbortSignal } = {},
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new AiError('Please sign in to use the AI assistant.', 401);
  const idToken = await user.getIdToken();

  let res: Response;
  try {
    res = await fetch('/.netlify/functions/groq-proxy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        ...(opts.ownKey ? { apiKey: opts.ownKey } : {}),
        messages,
        model: AI_MODEL,
      }),
      signal: opts.signal,
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new AiError(
      'Could not reach the AI service. If you are running locally, use "npm run dev:netlify" so the AI function is available.',
      0,
    );
  }

  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message;
    if ((res.status === 404 && !msg) || !data) {
      // Plain `vite dev` has no Netlify functions — the path 404s with HTML.
      const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
      throw new AiError(
        isLocal
          ? 'AI is not available here. If you are running locally, use "npm run dev:netlify" so the AI function runs.'
          : `AI function not found on the server (${res.status}). Please redeploy the site including Netlify functions, then hard-refresh.`,
        res.status,
      );
    }
    throw new AiError(msg || `AI request failed (${res.status}). Please try again.`, res.status, data?.error?.code);
  }
  return data?.choices?.[0]?.message?.content ?? 'No response received.';
}
