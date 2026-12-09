# API documentation

Base URL: `https://<api-host>/api/v1`. Every JSON response has this shape:

```json
{ "success": true, "message": "Saved.", "data": { }, "meta": { } }
```

Errors use `success: false` with a `message` meant for people, plus a `code` (`BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VALIDATION`, `RATE_LIMITED`, `SERVICE_UNAVAILABLE`). Validation errors (422) include `details.errors: [{ path, label, message }]`, where `path` is the dotted field path (for example `hero.heading` or `gallery.2.caption`).

Lists return `meta: { total, page, limit, pages }`; pass `page` and `limit` as query parameters.

## Health

`GET /health` returns `{ status, database, uptimeSeconds, media }`. It is always available, even when the database is down.

## Public (no sign-in)

Only **published** content is returned. Leads, notes, users and email recipients are never exposed. Responses are cacheable for 60 s.

| Method & path | Description |
|---|---|
| `GET /public/version` | `{ contentVersion }`, a cheap check for changes |
| `GET /public/bundle` | Everything the website needs, in one call; `meta.managed` per resource |
| `GET /public/site` | Settings + navigation + SEO |
| `GET /public/settings`, `/homepage`, `/navigation`, `/seo`, `/forms` | Singletons (`/forms` excludes notification emails) |
| `GET /public/forms/inquiry` | Enquiry-form field configuration |
| `GET /public/pages`, `/pages/:slug` | Custom and built-in pages |
| `GET /public/projects?collection=&category=&featured=` | Projects |
| `GET /public/projects/:collection/:slug` | One project (`meta.canonicalPath`) |
| `GET /public/project-collections`, `/project-collections/:slug` | Collections |
| `GET /public/services`, `/services/:slug` | Services |
| `GET /public/manufacturing`, `/gallery`, `/testimonials`, `/faqs` | Lists |
| `GET /public/blogs`, `/blogs/:slug` | Journal |
| `GET /public/sitemap`, `/sitemap.xml` | Published URLs |
| `GET /public/preview?token=` | Draft content for a signed preview token (30 min) |
| `POST /public/leads` (also `/contact`, `/inquiries`) | Submit an enquiry. Rate-limited to 8 per 10 min. Returns only `{ reference, duplicate }` |
| `POST /public/events` | `{ type: "whatsapp" \| "phone" \| "email", page }`: anonymous tap counts |

Lead body: `name`, `phoneNumber` (required), `email`, `location`, `projectType`, `propertyType`, `area`, `budget`, `message`, `sourcePage`, `sourceForm`, `submissionId` (idempotency, 8–64 characters), `utm {source, medium, campaign}`, plus a honeypot field `website` that must stay empty.

## Admin (`/admin/*`)

Every admin request must include the header **`X-Swastam-Admin: 1`** and come from an allowed origin. Together these are the CSRF protection. Responses are `Cache-Control: no-store`.

### Authentication

| Method & path | Notes |
|---|---|
| `POST /admin/auth/login` | `{ email, password }` → `{ accessToken, user }`, and sets the HttpOnly refresh cookie (path `/api/v1/admin/auth`). 10 attempts per 15 min; the account locks for 15 min after 8 failures |
| `POST /admin/auth/refresh` | Rotates the refresh cookie and returns a new `accessToken`. Reusing an old token revokes the whole session family |
| `POST /admin/auth/logout` | Revokes the session |
| `GET /admin/auth/me` | Current user, role and permissions |
| `POST /admin/auth/change-password` | `{ currentPassword, newPassword }`. Signs out other devices |
| `POST /admin/auth/forgot-password` | `{ email }`. Says honestly when email isn't configured |
| `POST /admin/auth/reset-password` | `{ token, newPassword }` |

Use `Authorization: Bearer <accessToken>` (lifetime 15 min by default). Users with `mustChangePassword` get `403` everywhere except the auth routes.

### Content (schema-driven)

`:resource` is one of: `homepage`, `settings`, `navigation`, `seo`, `forms` (singletons, edited at id `main`), `pages`, `projects`, `project-collections`, `services`, `manufacturing`, `gallery`, `gallery-categories`, `blogs`, `blog-categories`, `testimonials`, `faqs`.

| Method & path | Description |
|---|---|
| `GET /admin/schemas` | Field definitions, block types, homepage sections, site URL |
| `GET /admin/content/:resource?q=&status=&<filter>=` | List summaries. `status` is one of `published`, `draft`, `unpublished` or `changes`. For singletons, returns the document |
| `POST /admin/content/:resource` | `{ data }` → new draft (201) |
| `GET /admin/content/:resource/:id` | `{ id, draft, published, status, hasUnpublishedChanges, draftRevision, … }` |
| `PUT /admin/content/:resource/:id` | `{ data, baseRevision }`: save the draft. `409` if someone saved in between |
| `POST …/:id/publish` | `{ data?, baseRevision }`: validate fully and publish (keeps a version) |
| `POST …/:id/unpublish` | Take off the website (collections) |
| `POST …/:id/discard` | Drop unpublished changes |
| `POST …/:id/duplicate` | Copy as a draft |
| `DELETE …/:id` | Delete (built-in pages can't be deleted) |
| `POST /admin/content/:resource/reorder` | `{ ids: [...] }` |
| `GET …/:id/versions`, `POST …/:id/versions/:versionId/restore` | History; restoring creates a draft |
| `POST …/:id/preview-token` | `{ token, expiresIn }` |

Image values are `{ assetId, alt }` (media library) or `{ local: "project-03", alt }` (built-in website photo). Responses add `url`, `width` and `height`.

### Media

`GET /admin/media?q=&folder=&type=` · `GET /admin/media/folders` · `POST /admin/media` (multipart: `files[]` up to 30, `folder`; every file's result is reported in `{ uploaded, failed }`) · `GET|PATCH /admin/media/:id` (`title`, `alt`, `tags`, `folder`) · `POST /admin/media/:id/replace` (same id, so every page updates) · `GET /admin/media/:id/usage` · `DELETE /admin/media/:id` (`409` with `details.usage` while the file is in use).

### Leads (CRM)

`GET /admin/leads?q=&status=&source=&assignedTo=me|none|<id>&followUp=due|upcoming&from=&to=&sort=newest|oldest|followUp|name` · `POST /admin/leads` (manual lead) · `GET /admin/leads/:id` → `{ lead, notes, activities }` · `PATCH /admin/leads/:id` (`status`, `assignedTo`, `followUpAt`, contact fields) · `POST /admin/leads/:id/notes` · `DELETE /admin/leads/:id/notes/:noteId` · `POST /admin/leads/:id/activities` (`{ type: call|whatsapp|email|meeting|other, summary }`) · `DELETE /admin/leads/:id` (Super Admin; soft delete) · `GET /admin/leads/export` (CSV, same filters, formula-injection safe) · `GET|PUT /admin/leads/statuses` · `GET /admin/leads/assignable`.

### Users, dashboard, system

`GET /admin/users/roles` · `GET|POST /admin/users` · `PATCH /admin/users/:id` · `POST /admin/users/:id/reset-password` · `POST /admin/users/:id/sign-out` (the last active Super Admin can't be demoted or deactivated) · `GET /admin/dashboard` · `GET /admin/dashboard/analytics?days=7|30|90|365` · `GET /admin/activity` · `GET /admin/notifications`, `POST /admin/notifications/read` · `GET /admin/system` (what is configured, never secret values) · `POST /admin/system/rebuild`.

### Permissions

| Role | Permissions |
|---|---|
| Super Admin | dashboard, content, media, leads, settings, users, activity |
| Content Manager | dashboard, content, media |
| Lead Manager | dashboard, leads |

Every route checks permissions on the server; hiding things in the studio is only for convenience.
