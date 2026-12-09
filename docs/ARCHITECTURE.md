# Architecture

Swastam Interiors runs as three independent applications in one npm-workspaces repository. Each one builds and deploys on its own.

| App | Folder | What it is | Hosted as |
|---|---|---|---|
| Website | `frontend/` | React 19 + Vite, pre-rendered to static HTML (52 routes + 404) | Static host (GitHub Pages today), `swastaminteriors.com` |
| Swastam Studio | `admin/` | React 19 + Vite installable PWA: the CMS and lead CRM | Static host, e.g. `studio.swastaminteriors.com` |
| API | `backend/` | Node 22, Express 5, Mongoose 8 (MongoDB Atlas), Cloudinary | Node host (Render, Railway or a VPS), e.g. `api.swastaminteriors.com` |

```
 Visitors ──► Website (static HTML + JS) ──GET /api/v1/public/*──► API ──► MongoDB Atlas
                    ▲            │  POST /public/leads, /events          │
                    │ preview    │                                       └──► Cloudinary (media)
                    │ (iframe)   └─ fallback: built-in content            └──► SMTP (optional)
 Staff ──► Swastam Studio (PWA) ──/api/v1/admin/* (Bearer + HttpOnly refresh cookie)──► API
```

## Key principles

1. **The website never depends on the API being up.** Its current content lives in `frontend/src/data/fallback/` and is always bundled, so it is always complete (see [FALLBACK_SYSTEM.md](FALLBACK_SYSTEM.md)).
2. **No secrets in browser apps.** The website and the studio only know public URLs. Database, Cloudinary, JWT and SMTP secrets live only in the API's environment.
3. **Draft and published are separate.** Every content document holds a `draft` (being edited) and a `published` snapshot (what the website shows). Saving never changes the website; publishing validates everything first.
4. **One schema, everywhere.** `backend/src/content/resources.js` and `fields.js` describe every editable resource once. The same definition validates and sanitises on the server and generates the studio's forms (`GET /admin/schemas`), so the editor and the API cannot disagree.
5. **Honest results.** Every failure reaches the user as a clear message; the UI only reports success after the server confirms it.

## Backend layout (`backend/src`)

| Path | Purpose |
|---|---|
| `config/` | Environment parsing (`env.js`), database connection with retry (`db.js`) |
| `content/` | Field DSL, validation and sanitising (`fields.js`); resource definitions (`resources.js`) |
| `models/` | Mongoose models: content collections (`content.js`), users, sessions, leads, media, activity, notifications (`index.js`) |
| `services/` | Business logic: content workflow, public content, leads/CRM, media, auth, notifications, dashboard, deploy hook |
| `controllers/`, `routes/` | HTTP layer. `/api/v1/public/*` (anonymous) and `/api/v1/admin/*` (signed in) |
| `middleware/` | Security (helmet, CORS, rate limits, admin-origin check), auth, errors |
| `jobs/` | Follow-up reminders every 10 minutes |
| `seeders/` | Non-destructive import of the website's current content, first admin, config check |

## Website layout (`frontend/src`)

- `data/fallback/`: the complete built-in content (the "site shape").
- `services/adapters.js`: converts CMS data into the site shape. It returns `null` for anything invalid, so the built-in value stays.
- `services/content.js`: `mergeContent(fallback, overrides)` and helpers (`getProject`, `whatsappLink`, and so on).
- `context/ContentProvider.jsx`: loads content in layers: SSR snapshot → device cache → API bundle → preview.
- `entry-server.jsx` + `scripts/prerender.mjs`: build-time pre-rendering. The published content is embedded as JSON in each page.

## Studio layout (`admin/src`)

- `lib/api.js`: fetch wrapper. It keeps the access token in memory only, refreshes silently through the HttpOnly cookie, and sends the `X-Swastam-Admin: 1` header on every call.
- `components/form/FieldEditor.jsx`: the schema-driven form engine. It covers text, rich text, slug, image(s), references, lists, groups, ordered choices and the page block builder.
- `pages/ContentEditor.jsx`: the SAVE DRAFT / PUBLISH TO WEBSITE workflow, with live split-screen preview, versions, conflict detection and on-device drafts.
- `pages/Leads*.jsx`: the CRM. `pages/Media.jsx`: the media library. Users, Activity and Settings each have their own page.
- `public/sw.js`: the service worker. It caches only the app shell, never API data.

## Live preview

The studio loads the real website in an iframe at `?preview=live`. The website announces `swastam:preview-ready`. The studio then posts `{type: "swastam:preview", resource, data}` on each edit. The website accepts messages only from `VITE_ADMIN_URL`'s origin and marks the page `noindex`.

For a shareable preview, the studio asks for a signed 30-minute token (`POST …/preview-token`) and opens `?preview=<token>`.

## Villa journey (not CMS-managed)

The homepage's 3D villa walkthrough (`frontend/src/components/villa/`, `frontend/src/animation/villa/`, `frontend/src/config/villaJourney.js`) is fixed in code by design. Its text, timings, frames and buttons are not part of the CMS, Swastam Studio cannot change, hide or reorder it, and it always follows the main banner. Any villa data in the database is ignored by the website and dropped the next time the homepage is saved. To change it, edit `config/villaJourney.js` and redeploy the website.
