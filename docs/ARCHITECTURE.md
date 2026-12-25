# Architecture (v31)

This document describes how Subtitle Studio is built: the parts, the data flow, the API and the security model. The notes for older versions (in Bosnian) are in `ARHITEKTURA.md`.

## 1. Parts

| Part | Folder | Role |
| --- | --- | --- |
| App shell | `src/` | React + TypeScript: routing, accounts, projects, administration, settings, legal pages |
| Editor | `src/editor/` | Multi-track editor in React: timeline model, undo store, compositor, playback, export, speech, translation, AI, background removal |
| Engine | `public/legacy/js/` | Drawing of captions, titles, elements and effects, recognition, translation and clip finder (ES modules, imported as `@engine/*`); also the classic editor at `/editor/classic` |
| API | `worker/` | Cloudflare Worker with Hono: accounts, encrypted projects, usage limits, administration, speech recognition proxy |
| Storage | D1 | `users`, `sessions`, `vault`, `usage_daily`, `attempts`, `settings` (schema: `worker/db.ts`) |
| AI | Workers AI | Whisper large v3 turbo for server speech recognition |

## 2. Routes of the app

| Path | Screen |
| --- | --- |
| `/` | Home: open a video, recent projects, today's minutes |
| `/projects` | Projects on this computer and in the account (encrypted) |
| `/editor` | Start screen: format, files, recent projects |
| `/editor/:id` | The editor with one project |
| `/editor/classic` | The classic v29 editor in a frame |
| `/login`, `/register`, `/recover` | Sign-in, new account with recovery key, new password with recovery key |
| `/account` | Look (A/B/C, dark/light), language, plan and usage, password, deleting the account |
| `/admin` | Statistics, users (plan, own limit, block, delete), plans and limits |
| `/terms`, `/privacy` | Legal pages in Bosnian and English |

The Worker serves `index.html` for any of these paths (`not_found_handling: single-page-application`). `/api/*` always runs the Worker first (`run_worker_first`).

## 3. API

All responses are JSON. Errors are `{ "error": { "message", "code" } }`. Requests that change data must come from the same origin.

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/health` | anyone | `{ ok, hasAI, accounts }` |
| `GET /api/config` | anyone | the plans and guest minutes (public part) |
| `GET /api/auth/salt?email=` | anyone | salt and rounds for the e-mail (a decoy salt for unknown e-mails) |
| `POST /api/auth/register` | anyone | `{ email, salt, auth, wrap, recAuth, rwrap }`, sets the session cookie |
| `POST /api/auth/login` | anyone | `{ email, auth }` returns `{ wrap }`, sets the session cookie |
| `POST /api/auth/logout` | user | ends the session |
| `GET /api/auth/me` | user | user, plan limits, today's usage, the values that unlock the project key |
| `POST /api/auth/password` | user | `{ oldAuth, salt, auth, wrap }` |
| `POST /api/auth/recover/start` | anyone | `{ email, recAuth }` returns `{ rwrap }` |
| `POST /api/auth/recover/finish` | anyone | `{ email, recAuth, salt, auth, wrap }` |
| `POST /api/auth/delete` | user | `{ auth }` deletes the account and its projects |
| `GET /api/projects` | user | `[{ id, meta, size, updated }]` (meta is ciphertext) |
| `GET, PUT, DELETE /api/projects/:id` | user | one project (`{ meta, body }`, both ciphertext; at most 600 KB) |
| `GET /api/usage` | anyone | `{ day, asrSec, limitSec, guest }` |
| `POST /api/asr` | anyone | speech recognition of one sound piece, counted against the daily limit (code `daily-limit` when used up) |
| `GET, POST /api/ext/:host/*` | this site only | passes a request with the user's own key to DeepL, Pexels or Freesound (fixed list of hosts; nothing stored) |
| `POST /api/ai` | anyone | `{ prompt }` to the server's language model, counted against the daily AI requests (code `daily-limit`) |
| `GET /api/hf/*` | anyone | the Whisper model files for recognition in the browser |
| `GET /api/admin/stats` | admin | counts: users, active today, minutes today, projects and bytes |
| `GET /api/admin/users?q=` | admin | users with plan, limits, usage and project counts (never content) |
| `PATCH, DELETE /api/admin/users/:id` | admin | `{ plan, blocked, role, limits }`, or delete |
| `GET, PUT /api/admin/settings` | admin | the plans and limits |

## 4. Accounts and encryption

```
password + salt ─PBKDF2-SHA256, 310 000 rounds─► master
master ─HKDF "ss-auth"─► auth        (sent at sign-in; the server stores SHA-256(auth))
master ─HKDF "ss-enc" ─► kek         (wraps the project key: AES-GCM)
project key: 32 random bytes, made at registration
recovery key (24 characters, 120 bits) ─HKDF─► recAuth, rkek (a second wrap of the project key)
project ─AES-256-GCM(project key)─► ciphertext in D1
project id = HMAC-SHA256(project key, local key), so the server does not learn the video name
```

- All key derivation runs in the browser (`src/lib/vault.ts`). The Worker only hashes and compares, which keeps it within the free plan's CPU time.
- After sign-in the project key is kept in IndexedDB. Another browser asks for the password again to unlock it (`/api/auth/me` returns the wrap).
- A forgotten password uses the recovery key: it proves the account and unwraps the project key, so the projects stay readable. There is no e-mail reset, because a reset without a key could not decrypt anything.
- The first account becomes administrator, or the account whose e-mail matches `ADMIN_EMAIL`.

## 5. Plans and limits

`worker/plans.ts` holds the defaults; the administrator changes them in `/admin` (table `settings`).

| | Free | Pro (ready, off) | Guest |
| --- | --- | --- | --- |
| Server speech recognition | 15 min/day | 120 min/day | 5 min/day per hashed network address |
| Projects in the account | 20 | unlimited | none |
| Export height | 1080p | 1080p | 1080p |
| Watermark | off (switch) | off | as Free |
| Server AI requests | 20/day | 200/day | 3/day |

When the minutes are used up, `/api/asr` answers 429 with code `daily-limit`. In automatic mode the editor then moves to the next engine (the user's Groq or Gemini key, or the computer). A user's own limits (set by the administrator) override the plan.

## 6. Editor

| Module | Role |
| --- | --- |
| `types.ts`, `model.ts` | The project: media, tracks (video, audio, text, captions, fx) of items with start, length, source offset, box, effects. Pure functions for adding, splitting, trimming, moving, removing a part, snapping and captions (tested in `tests/v31`). The main video track is magnetic: `deleteMain`, `trimMain`, `reorderMain` and `insertMain` keep it without gaps and move attached items with it; `detachAudio`, `coverWith` and `Project.clips` serve the menu and the clip export |
| `ui/TextEdit.tsx`, `ui/ClipsPanel.tsx` | Edit by text (word spans from the caption word times, pause and filler removal through `removeRange`) and the list of clips for batch export |
| `store.ts` | The state with undo and redo (edits with the same label close together become one step) and a separate clock for the playhead |
| `db.ts`, `media.ts` | Projects and their files in IndexedDB; probing files, thumbnails, waveforms, reading sound |
| `compose.ts` | Draws one frame of the timeline: background, video tracks bottom up, effects, titles, captions, watermark. The same for the preview and the export |
| `playback.ts` | Real-time preview: a media element per item, kept in step with the playhead |
| `exporter.ts` | MP4 with mediabunny: frames decoded exactly where needed, sound mixed with volumes and fades; SRT/VTT; ZIP |
| `speech.ts`, `translate.ts`, `ai.ts` | Recognition engines (Groq, server, browser) with the best one chosen automatically, translation engines, language model help |
| `bgremove.ts` | MediaPipe selfie segmenter, loaded on first use |
| `ui/` | Timeline, Preview, Inspector, Library (media, text, captions, sound, effects, AI, brand), Export, Settings, Help, Start |

Saving: half a second after a change the project goes to IndexedDB; with automatic saving on and signed in, a few seconds later it goes to the account, encrypted (key `ss31:<project id>`, without the media files). The brand kit and the series templates are one more encrypted entry (`ss31:kit`).

The classic editor stays at `/editor/classic` and talks to the app through `postMessage` (`src/lib/bridge.ts`: `ready`, `open-file`, `lang`, `plan`, `project`, `saved`).

## 7. Design system

`src/styles/global.css` defines the tokens: surfaces (`--bg`, `--pan`, `--pan2`, `--raise`), lines, text, two accents, radii and motion curves. Three looks (`data-look="a|b|c"`) each have a dark and a light mode (`data-mode`). `public/theme-boot.js` applies the saved look before the app starts, so the page does not flash. The motion rules: route changes fade up, switches slide a pill, buttons ripple, language changes fade the text. All motion stops under `prefers-reduced-motion`.

## 8. Tests

| Command | Covers |
| --- | --- |
| `npx vitest run` | `tests/v30/`: encryption, recovery keys, plans and limits; `tests/v31/`: the timeline model |
| `npm run test:legacy` | the caption, clip, scene and worker logic of the editor |
| `npm run test:ui` | the editor in Chrome (Playwright), about 460 checks |
