# Deployment

The three apps live in three repositories and deploy **separately**:

| App | Repository | Hosted on | Address now | Suggested final address |
|---|---|---|---|---|
| Website | `auxxweb/swastham-frontend` | GitHub Pages (workflow `pages.yml`) | `https://auxxweb.github.io/swastham-frontend/` | `https://swastaminteriors.com` |
| Swastam Studio | `auxxweb/swastham-adminpanel` | GitHub Pages (workflow `pages.yml`) | `https://auxxweb.github.io/swastham-adminpanel/` | `https://studio.swastaminteriors.com` |
| API | `auxxweb/swastham-backend` | Any Node 22 host (Render, Railway, VPS) | not deployed yet | `https://api.swastaminteriors.com` |

Keeping all three on the same registrable domain lets the refresh cookie use `SameSite=Lax`. While the studio runs on `github.io` and the API elsewhere, set `COOKIE_SAMESITE=none` (HTTPS required).

## GitHub Pages (website and studio)

Each repository has `.github/workflows/pages.yml`, which builds and publishes on every push to `main`.

1. **One-time setting in each repo:** Settings → Pages → Build and deployment → Source: **GitHub Actions**. Then re-run the workflow (Actions → the failed run → Re-run all jobs) if it ran before this was set.
2. Optional repository **variables** (Settings → Secrets and variables → Actions → *Variables*). These are public values, never secrets:

| Variable | Website | Studio |
|---|---|---|
| `BASE_PATH` | default `swastham-frontend`. Set `/` when using a custom domain | default `swastham-adminpanel`. Set `/` when using a custom domain |
| `VITE_API_URL` | the API, e.g. `https://api.swastaminteriors.com/api/v1`. Unset = built-in content only | the API (required to sign in) |
| `VITE_SITE_URL` | default `https://swastaminteriors.com` (canonical URLs and sitemap) | default `https://auxxweb.github.io/swastham-frontend` (live preview, built-in images) |
| `VITE_ADMIN_URL` | default `https://auxxweb.github.io` (the studio's origin; allows live preview) | n/a |
| `VITE_GOOGLE_SCRIPT_URL` | enquiry-sheet backup (otherwise `public/form-config.json`) | n/a |

**Custom domains:** set the domain in Settings → Pages, create the DNS record GitHub shows, then set `BASE_PATH` to `/` and re-run the workflow.

The website workflow deletes `CNAME` from the build on purpose, so publishing never claims `swastaminteriors.com` until you choose to. Move the live domain only when you're ready to switch from the current site.

The website workflow also runs on `repository_dispatch: cms-publish`. With the API's `DEPLOY_HOOK_URL` set to `https://api.github.com/repos/auxxweb/swastham-frontend/dispatches` (plus a fine-grained token with *Actions: write* in `DEPLOY_HOOK_TOKEN`), publishing refreshes the pre-rendered HTML a couple of minutes later. Visitors see published changes within about a minute either way.

The studio build writes `404.html` (a copy of the app), so deep links such as `/leads/123` work on GitHub Pages. Its service worker caches only the app shell, never API data.

## MongoDB Atlas

1. Create a cluster and a database user with read/write on one database (for example `swastam`).
2. Under Network Access, allow the API host's outbound IPs. Use `0.0.0.0/0` only if your host has no fixed IPs; the strong password then matters.
3. Copy the connection string into the API's `MONGODB_URI`.

## Cloudinary

Create an account and copy the cloud name, API key and API secret into the API's environment **only**. Optionally set `CLOUDINARY_ROOT_FOLDER=swastam`. Uploads go through the API; the browser never sees the secret.

## API (`swastham-backend`)

On Render, for example: New Web Service from the repo. Build: `npm ci --omit=dev`. Start: `npm start`. Health check path: `/api/v1/health`.

Set the environment variables from `.env.example`:

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV=production` | yes | |
| `MONGODB_URI` | yes | Atlas connection string |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET` | yes | 32+ random characters each, all different |
| `CLIENT_URL`, `ADMIN_URL`, `API_BASE_URL`, `SITE_URL` | yes | Public addresses, no trailing slash, paths allowed (e.g. `ADMIN_URL=https://auxxweb.github.io/swastham-adminpanel`, used in password-reset links). CORS allows only their origins |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | yes in production | The API refuses to start in production without them (or with JWT/cookie secrets shorter than 32 characters) |
| `COOKIE_SAMESITE` | | `lax` (same site) or `none` (different sites, HTTPS required) |
| `TRUST_PROXY=1` | behind a proxy | Correct client IPs for rate limits |
| `SMTP_*`, `LEAD_NOTIFY_EMAILS` | optional | Email for new leads, follow-ups and password resets |
| `DEPLOY_HOOK_URL`, `DEPLOY_HOOK_TOKEN` | optional | See above |
| `LEGACY_SHEET_URL` | optional | Also copy leads to the existing Google Sheet |

Then, once, from a machine with the production environment loaded:

```bash
npm run check                    # what is / isn't configured (never prints secrets)
npm run seed -- --dry-run        # validate the import, writes nothing
npm run seed                     # import current website content into EMPTY collections only
npm run create-admin             # first Super Admin (INITIAL_ADMIN_* vars); refuses if one exists
```

Remove `INITIAL_ADMIN_PASSWORD` from the environment once you have signed in and changed the password.

## Order of switching over

1. Deploy the API, then run `check`, `seed` and `create-admin`.
2. Set the studio's `VITE_API_URL` and re-run its workflow. Sign in, change the temporary password, and review the imported content.
3. Set the website's `VITE_API_URL` and `VITE_ADMIN_URL`, then re-run its workflow.

Nothing on the website changes visibly, because the CMS now holds the same content. If anything goes wrong, remove `VITE_API_URL` and re-run: the site falls back to its built-in content.
