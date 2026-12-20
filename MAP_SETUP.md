# Google Map setup

The Home Map view works without a key (it lists your places with Google Maps links),
but the interactive map needs a Google Maps API key owned by you.

## 1. Create the key in Google Cloud
1. Go to https://console.cloud.google.com/ and create (or pick) a project.
2. Enable billing for the project (Google requires it; Maps Platform includes
   monthly free caps/credits — a small personal app with cached coordinates
   should normally stay within them, but check current pricing in the console).
3. APIs & Services → Library: enable **Maps JavaScript API** and **Geocoding API**.
4. APIs & Services → Credentials → Create credentials → API key.

## 2. Restrict the key (important)
Edit the key and set:
- Application restrictions: **HTTP referrers (web sites)**
  - `https://your-simple-travel-diary.netlify.app/*`
  - `http://localhost:5173/*` (Vite dev server)
  - `http://localhost:8888/*` (Netlify dev)
  - Note: Google does not accept a wildcard port (`localhost:*` is rejected);
    each local port must be listed exactly as above.
  - Add your custom domain the same way if you get one.
- API restrictions: restrict to **Maps JavaScript API** and **Geocoding API** only.

A browser Maps key is visible in page source by design; the referrer + API
restrictions are what stop other sites spending it. Never commit the key to git.

## 3. Give the app the key
- Netlify: Site configuration → Environment variables → add
  `VITE_GOOGLE_MAPS_API_KEY` = your key, then redeploy.
- Local: copy `.env.example` to `.env` and fill in the same variable
  (`.env` is gitignored).

## How it behaves
- Places come from Schedule items plus hotel/restaurant entries in Info.
- Each place is geocoded once; coordinates are cached on the item
  (`lat`/`lng`/`placeId`) and sync via Firestore, so repeat views cost nothing.
- A saved Google Maps link on a schedule item is located directly from
  that link (exact coordinates / place query), with no confidence gate —
  even for generic titles like "Check in". Short links
  (`maps.app.goo.gl`, `goo.gl/maps`, `g.co/kgs`) are resolved by the
  `resolve-maps-link` Netlify function, which follows the redirect
  server-side (allowlisted Google Maps hosts only, Firebase sign-in
  required, no extra env vars). Under plain `vite dev` there are no
  Netlify functions, so short-link items are listed as needing the
  deployed site instead of being guessed from their name; use
  `npm run dev:netlify` locally or test those on production.
- Places that cannot be located are listed under the map with the reason.
- If the map shows a key/referrer error, re-check steps 1–2: both APIs enabled,
  billing on, and the exact site origin in the referrer list.
