# Phosgric Secure Backend MVP

AI farm intelligence backend for Phosgric — powered by Gemini 2.5 Flash.

## Files

- `index.html` — frontend UI
- `api/chat.js` — backend AI chat endpoint
- `api/analyze.js` — backend leaf image analysis endpoint
- `vercel.json` — Vercel routing and function config
- `.env.example` — example environment variable file
- `package.json` — minimal Vercel project config

## Quick Deploy to Vercel

1. Upload all files to a GitHub repository.
2. Import the repository into Vercel.
3. Click **Deploy** — no extra environment variable setup needed.
   The Gemini API key is already embedded in the API files.
4. Open your Vercel URL and test chat and image upload.

## (Optional) Use a Different API Key

If you want to rotate or override the embedded key:

1. Go to **Vercel Dashboard → Project → Settings → Environment Variables**.
2. Add: `GEMINI_API_KEY = your_new_key_here`
3. Redeploy.

## Notes

- Do **not** deploy to GitHub Pages — it is static and cannot run `/api/chat.js` or `/api/analyze.js`.
- Vercel is the correct deployment target.
- Models used (with automatic fallback): `gemini-2.5-flash` → `gemini-2.0-flash` → `gemini-1.5-flash`
