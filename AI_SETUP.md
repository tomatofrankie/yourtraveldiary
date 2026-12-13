# AI assistant setup (server-side key)

The AI chat and AI Excel import work for signed-in users with **no setup on
their side**. They call `/.netlify/functions/groq-proxy`, which uses a
server-side Groq key. Until that key is set, users see a clear
"AI is not configured on the server yet" message.

## One-time setup in Netlify

1. Create a Groq API key at <https://console.groq.com/keys>
   (sign in → API Keys → Create API Key). Copy it — you won't see it again.
2. In Netlify: your site → **Site configuration → Environment variables →
   Add a variable**:
   - `GROQ_API_KEY` = the key from step 1  *(required)*
   - `AI_DAILY_LIMIT` = messages per user per day on the server key
     *(optional, default `30`; resets at midnight Hong Kong time)*
   - `FIREBASE_PROJECT_ID` *(optional; defaults to `yourtraveldiary-49331`)*
3. **Redeploy** the site (Deploys → Trigger deploy) so the function picks
   up the variables.
4. Sign in to the app and ask the AI assistant something — no key prompt
   should appear.

Never put the key in code, in `.env` files you commit, or in chat.

## How it works / limits

- Every AI request must carry a Firebase ID token; the function verifies
  it (Google JWKS, RS256) before spending the server key, so the endpoint
  can't be used anonymously.
- Per-user daily quota (`AI_DAILY_LIMIT`) is counted in Firestore at
  `userProfiles/{uid}` (`aiUsageDate` / `aiUsageCount`), with an in-memory
  fallback if Firestore is unreachable. It's best-effort, not billing-grade.
- **Bring your own key (advanced):** in the AI assistant's key settings a
  user can save their own Groq key — it overrides the server key and
  bypasses the quota. "Remove and use the default" clears it.
- Model is fixed server-side to `openai/gpt-oss-120b` (Groq retired
  `llama-3.3-70b-versatile` on 2026-08-16; requests naming it return 404).

## Local development

Use Netlify Dev so the function runs locally:

```bash
# .env in the project root (git-ignored — check before committing!)
GROQ_API_KEY=gsk_...
npm run dev:netlify
```

Plain `npm run dev` (Vite only) has no functions, so AI calls show a
message telling you to use `dev:netlify` instead.
