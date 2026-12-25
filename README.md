# Subtitle Studio

Captions, short clips and video editing in the browser. Speech recognition, translation, social media formats and MP4 export, with free accounts whose projects are encrypted end to end.

**Live:** https://subtitle-studio.captions.workers.dev

- **The video never leaves the computer.** Decoding, editing and export run in the browser (WebCodecs).
- **Zero-knowledge accounts.** The browser derives the sign-in proof and the project key from the password. The server stores only ciphertext and hashes, so neither the server nor the administrator can read a project.
- **Free, with fair limits.** Daily speech-recognition minutes per account or guest. Users can add their own free Groq or Gemini key, or run Whisper on their own computer without limits.
- **One Cloudflare Worker.** It serves the app (static assets) and the API (Hono), with D1 for accounts and Workers AI for recognition.

## Features

| Area | What it does |
| --- | --- |
| Speech to captions | Whisper through Workers AI, Groq or in the browser (Transformers.js); word timing; almost 100 languages |
| Two ways to edit | A timeline with a magnetic main track (deleting or trimming closes the gap, captions and titles move with it), or cutting by text: delete words, pauses or fillers in the transcript and that part of the video goes |
| Clips | Mark parts (by hand, from the text or from Best parts), then export every clip with its captions in one step |
| Translation | The best available engine: Gemini with the user's key, otherwise Google, then MyMemory |
| Clips | Finds the best parts of long recordings (pauses, sentence borders, optional AI scoring) |
| Editor | Multi-track timeline (video, pictures, sound, titles, captions, effects): drag and drop, move between tracks, trim, split, remove a part, snapping, zoom to fit, undo and redo |
| Picture | Formats 9:16 / 1:1 / 4:5 / 16:9 / original, app safe zones, picture in picture with handles, crop, colour filters, motion, background removal (MediaPipe, in the browser) |
| Export | MP4 (H.264 + AAC) up to 1080p, SRT and VTT in every language, project file, everything in one ZIP |
| AI | Best parts of a long recording, titles, description and hashtags for posting, text correction (own Groq or Gemini key, or the server with a daily limit) |
| Brand | Brand kit (colours, fonts, logo) and series templates, kept in the account |
| Free material | Pexels videos and photos (author shown with each), Freesound sounds (CC0 only), DeepL translation, all with the user's own free keys through a narrow proxy (`/api/ext`) |
| Quick edits | Remove pauses in speech (jump cuts) by the sound, locally |
| Accounts | E-mail and password, recovery key, encrypted project sync, automatic saving |
| Administration | Users, plans (Free / Pro), per-user limits, guest minutes, watermark switch, statistics without access to content |
| Interface | Three looks (Studio, Creative, Clean) in dark and light, Bosnian and English, real URLs |

## Architecture

```
Browser                                                     Cloudflare
┌───────────────────────────────────────────┐          ┌──────────────────────────────────────┐
│ React app (src/)                          │  /api/*  │ Worker (worker/index.ts, Hono)       │
│  routes, accounts, projects, admin        ├─────────►│  auth · projects · usage · admin     │
│  vault.ts: PBKDF2 / HKDF / AES-GCM        │          │  /api/asr ──► Workers AI (Whisper)   │
│                                           │          │  D1: users, sessions, vault,         │
│  editor frame (public/legacy/)            │          │      usage_daily, attempts, settings │
│   WebCodecs decode/encode, canvas render  │◄─────────┤  static assets (./dist)              │
└───────────────────────────────────────────┘  assets  └──────────────────────────────────────┘
```

The full description of every module and route is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Tech stack

- **Frontend:** React 18, TypeScript, Vite, React Router, the Web Crypto API.
- **Editor:** React components over a pure timeline model (`src/editor/model.ts`) with undo and redo; projects and their files in IndexedDB; export with mediabunny (WebCodecs).
- **Engine:** the ES modules in `public/legacy/js` (drawing, captions, recognition, translation, clip finder), shared with the classic editor at `/editor/classic`.
- **Backend:** Cloudflare Workers with the Hono framework, D1 (SQLite) and Workers AI.
- **Tests:** Vitest (crypto, plans), Node tests (caption logic, worker), Playwright (UI).

## Project layout

```
src/                 React app
  editor/            the editor: model, store, compositor, playback, export, speech, translation, AI, background removal
  editor/ui/         timeline, preview, inspector, library panels, export, settings and help windows
  pages/             Home, Projects, Auth, Account, Admin, Legal
  components/        Layout (header, editor frame), ui (buttons, switches, dialogs, toasts)
  lib/               api, session (accounts), vault (encryption), bridge (editor messages), local projects, prefs
  styles/            design tokens for three looks in dark and light, app styles
public/legacy/       the engine modules and the classic editor (in a frame at /editor/classic)
public/_headers      security headers (CSP)
worker/              index.ts (routes), db.ts (schema), plans.ts (limits), legacy.js (speech recognition, model files)
migrations/          the D1 schema for reference (the Worker creates tables on first use)
tests/               unit, worker and UI tests
```

## Run locally

```bash
npm install
npm run build          # builds the app into ./dist
npx wrangler dev       # app and API on http://localhost:8787 (local D1)
npm test               # unit and worker tests
npm run test:ui        # classic editor UI tests (Playwright, Chrome)
```

For work on the React app with hot reload, run `npm run dev` (Vite) next to `npx wrangler dev`. Vite sends `/api` to the Worker.

## Deploy

The repository is connected to the Cloudflare Worker `subtitle-studio` (Workers Builds). Every commit to `main`:

1. installs the dependencies,
2. runs `npx wrangler deploy`, which first runs the `build` command from `wrangler.jsonc` (`npm run build`),
3. uploads `./dist` and the Worker.

Bindings in `wrangler.jsonc`:

| Binding | Purpose |
| --- | --- |
| `AI` | Workers AI, for server speech recognition |
| `DB` | D1 database `subtitle-studio`: accounts, encrypted projects, usage, settings |
| `ADMIN_EMAIL` | the e-mail that becomes administrator; empty means the first account to register |
| `SECRET` (optional secret) | salt for hashed network addresses and decoy salts; set with `npx wrangler secret put SECRET` |

## Security model

| Data | Where it is | Who can read it |
| --- | --- | --- |
| Video and sound | the user's computer (IndexedDB of the browser) | the user only (sound pieces go to the chosen recognition engine) |
| Password | never stored or sent | nobody |
| Sign-in proof | SHA-256 of an HKDF output of PBKDF2-SHA256 (310 000 rounds) | nobody (one-way) |
| Project key | wrapped with AES-GCM by the password key and by the recovery key | the user only |
| Projects | AES-256-GCM ciphertext in D1 | the user only |
| Caption text for AI | sent only when an AI tool is used, to the chosen model | not stored (only the count of requests) |
| Usage | seconds and AI requests per day per account, or per hashed network address | the administrator (numbers only) |

Sessions use an HttpOnly, Secure, SameSite=Lax cookie. Changes are accepted only from the same origin. Sign-in, registration and recovery attempts are rate limited.

## Licence and credits

Fonts: SIL Open Font License 1.1 (licences in `public/legacy/fonts/licenses`). Libraries: mp4-muxer (MIT), mediabunny (MPL-2.0), React (MIT), Hono (MIT), MediaPipe Tasks Vision (Apache-2.0, loaded from jsDelivr when background removal is turned on). The legal pages (`/terms`, `/privacy`) describe how the service handles data. Have them reviewed before a public launch.
