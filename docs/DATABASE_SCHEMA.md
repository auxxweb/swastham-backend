# Database schema (MongoDB Atlas)

Mongoose models live in `backend/src/models/`. Collections are created automatically and indexes are built at start-up. There are **no destructive migrations**. The seeder only inserts into empty collections and never overwrites.

## Content collections

These share one shape, defined in `models/content.js`:

| Collection | Resource | Kind |
|---|---|---|
| `homepage_content`, `website_settings`, `navigation`, `site_seo`, `form_configurations` | homepage, settings, navigation, seo, forms | singleton (`singletonKey: "main"`, unique) |
| `pages`, `projects`, `project_collections`, `services`, `manufacturing_processes`, `gallery_images`, `gallery_categories`, `blogs`, `blog_categories`, `testimonials`, `faqs` | pages, projects, project-collections, services, manufacturing, gallery, gallery-categories, blogs, blog-categories, testimonials, faqs | collection |

| Field | Type | Meaning |
|---|---|---|
| `draft` | Mixed | What editors are working on (may be incomplete) |
| `published` | Mixed \| null | Validated snapshot the website shows |
| `status` | `draft` \| `published` \| `unpublished` | Indexed |
| `hasUnpublishedChanges` | Boolean | Draft differs from published |
| `draftRevision` | Number | +1 on every save. Optimistic locking (`409` on conflict) |
| `publishedVersion`, `publishedAt`, `publishedBy` | | Publishing metadata |
| `order` | Number | Manual ordering (indexed) |
| `lastEditedBy` | ObjectId → AdminUser | |
| `mediaRefs` | [ObjectId] | Media used by draft or published content (safe delete). Indexed |
| `seedKey` | String | Set on imported items; unique when present |
| timestamps | | `createdAt`, `updatedAt` |

The fields inside `draft` and `published` are defined in `backend/src/content/resources.js`.

`page_versions` (`PageVersion`): `{ resource, docId, version, title, data, publishedBy, publishedByName, createdAt }`. One per publish, used for history and restore.

## Operational collections

| Collection | Model | Main fields |
|---|---|---|
| `admin_users` | AdminUser | `name`, `email` (unique), `passwordHash` (bcrypt, not selected by default), `role` (superadmin, content or leads), `active`, `mustChangePassword`, `tokenVersion`, `failedLogins`, `lockUntil`, `resetTokenHash`, `resetTokenExpires`, `lastLoginAt`, `passwordChangedAt` |
| `admin_sessions` | Session | Refresh sessions: `user`, `tokenHash` (SHA-256 only), `family`, `expiresAt`, `revokedAt`, `replacedBy`, `userAgent`, `ip` |
| `leads` | Lead | `leadNumber` (`SW-00001`, unique), `name`, `phone`, `email`, `projectType`, `location`, `propertyType`, `area`, `budget`, `message`, `source`, `sourcePage`, `sourceForm`, `submissionId` (unique sparse, idempotency), `status`, `assignedTo`, `followUpAt`, `lastContactedAt`, `utm`, `deletedAt` (soft delete), timestamps |
| `lead_notes` | LeadNote | `lead`, `text`, `user`, `userName` |
| `lead_activities` | LeadActivity | `lead`, `type` (created, status, assigned, followup, note, call, whatsapp, email, meeting, update, other), `summary`, `from`, `to`, `user`, `userName` |
| `crm_settings` | CrmSettings | `key: "main"`, custom `statuses [{ key, label, color, closed, won }]` |
| `media_assets` | MediaAsset | `provider` (cloudinary or local), `publicId`, `url`, `resourceType`, `format`, `width`, `height`, `bytes`, `duration`, `folder`, `title`, `alt`, `tags`, `originalName`, `version`, `uploadedBy`, `uploadedByName` |
| `activity_logs` | ActivityLog | `user`, `userName`, `action`, `resource`, `resourceId`, `summary`, `ip`, `createdAt` (auditing; no secrets or passwords are logged) |
| `notifications` | Notification | `type`, `title`, `body`, `link`, `user` (or null for everyone with `permission`), `permission`, `readBy`, `dedupeKey` |
| `counters` | Counter | `{ _id: "lead", seq }` for lead numbers |
| `click_events` | ClickEvent | `{ day, type, page, count }`: anonymous daily tap counts, no personal data |

## Backups

Use Atlas automated backups (M10+) or a scheduled `mongodump`. Before importing, run `npm run seed -- --dry-run -w backend`, which validates everything and writes nothing.
