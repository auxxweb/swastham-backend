# Zero-downtime fallback system

**Goal:** the public website always shows complete, correct content, whatever state the CMS is in: never configured, empty, down, slow, returning errors, or holding only part of the content.

## Layers (website)

The site applies these in order. Each layer only replaces what it can prove is valid.

1. **Built-in content.** `frontend/src/data/fallback/` holds everything the site shows today: company details, navigation, homepage sections, 13 projects, 10 services, journal, FAQs, legal pages and images. It is always bundled.
2. **Pre-rendered snapshot.** At build time `scripts/prerender.mjs` fetches `/api/v1/public/bundle` (15 s timeout). If that works, the published content is embedded in every page as `<script type="application/json" id="swastam-content">` and rendered into the HTML. If the API is unreachable, the build uses the built-in content and still succeeds.
3. **Device cache.** The last good bundle is kept in `localStorage`, keyed by `contentVersion`. Only newer content is applied.
4. **Live API.** After the page loads, the site fetches `/public/bundle` (6 s timeout). Anything slow, failing or malformed is ignored.
5. **Preview** (studio only): a signed token, or live `postMessage` from the studio's origin.

## Per-resource decisions

The bundle's `meta.managed` says, for each resource, whether the CMS has taken over:

| Situation | What the website shows |
|---|---|
| API not configured (`VITE_API_URL` empty) | Built-in content |
| API down, slow, 5xx, invalid JSON | Built-in content (or the cached or pre-rendered copy) |
| Resource never published in the CMS (`managed: false`) | Built-in content for that resource only |
| A first draft saved, but nothing published yet | Built-in content (drafts never take over) |
| Resource published (`managed: true`) | CMS content |
| CMS item invalid (no slug, no image, unknown collection) | That item is dropped; valid items stay |
| CMS settings missing a field (e.g. no phone numbers) | Built-in value for that field |
| Empty menu or malformed singleton | Built-in version |

All of this is handled by `services/adapters.js`. Each adapter returns `null` when it cannot produce valid site-shaped data.

## Forms

Enquiries go to `POST /api/v1/public/leads` first. If the API is unreachable (network error, 5xx, 404), the form falls back to the existing Google Apps Script sheet (`VITE_GOOGLE_SCRIPT_URL` or `/form-config.json`), so no enquiry is lost. Validation errors from the API (422) are shown to the visitor and are **not** sent to the fallback. A `submissionId` makes retries idempotent.

## API side

- While MongoDB is disconnected, every route except `/health` answers `503` immediately (under 2 s), so the website moves to its fallback straight away.
- Public responses send `Cache-Control: public, max-age=60, stale-if-error=…`, so CDNs can keep serving the last good copy.
- The seeder imports the built-in content into the database only for resources that are empty, so switching to the CMS changes nothing visible.

## Keeping the fallback current

After real content changes in the CMS, you can refresh the built-in copy from code with `npm run export:fallback`. This regenerates the seeder data from `frontend/src/data/fallback`; edit those files to change what the site shows when the API is unavailable.

## Tests

- `frontend/test/fallback.test.mjs` (16 tests): no CMS, empty database, malformed responses, partial resources, invalid items, missing fields, homepage order and visibility, preview, network errors, timeouts, 5xx, enquiry fallback rules, pre-rendering with and without CMS content, rich-text sanitising.
- `backend/test/*.test.js` (46 tests): unmanaged resources, drafts never public, 503 when the DB is down, lead privacy, and more.
