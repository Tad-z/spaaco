# API Conventions & Endpoint Catalogue

`openapi/openapi.yaml` is authoritative. This document explains the conventions the spec must follow and lists every endpoint to be specified. When the two disagree, fix the spec deliberately and log the change in DECISIONS.md.

Base path: `/api/v1`. JSON everywhere except the CV upload (multipart).

The running API serves the spec as browsable documentation at **`/docs`**, and the raw YAML at `/docs/openapi.yaml` (ADR-044) — so a deployment always documents itself rather than a built copy somebody has to remember to re-upload.

## Response conventions

**Success, single resource:**

```json
{ "data": { "id": "665f...", "slug": "tax", "title": "Tax" } }
```

**Success, list:**

```json
{
  "data": [ ... ],
  "meta": { "page": 1, "pageSize": 9, "total": 84, "totalPages": 10 }
}
```

**Error:**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [{ "path": "email", "message": "Invalid email" }]
  }
}
```

The codes are `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `FILE_REJECTED` (422), `RATE_LIMITED` (429) and `INTERNAL` (500). A missing `If-Match` on a write that needs one answers **428** with the `VALIDATION_ERROR` code: nothing about the request is malformed, so it is not a 400, but the code enum stays closed. `FILE_REJECTED` means an upload was inspected and refused (today: it failed the virus scan), as opposed to a field being invalid. A 500 never leaks stack traces or messages.

**Shared shapes:**

```json
// Image: always this shape, never a bare URL
{ "url": "https://...", "alt": "Lady Justice statue", "width": 1440, "height": 662,
  "sizes": { "sm": "https://...w_480", "md": "https://...w_960", "lg": "https://...w_1440" },
  "focalPoint": { "x": 0.5, "y": 0.4 } }   // always present; the media model defaults it to 0.5/0.5

// Link / CTA
{ "label": "Discuss a Mandate", "href": "action:mandate", "kind": "action" }

// A call to action whose destination is not decided yet (href and kind both null until it is)
{ "label": "View Our Recognitions", "href": null, "kind": null }

// Document: an uploaded PDF — no sizes, no alt
{ "url": "https://...", "title": "SPA Ajibade & Co. firm profile", "bytes": 2481152, "mimeType": "application/pdf" }

// Person summary (used in cards, author blocks, leadership). Carries the card's back face too.
{ "id": "...", "slug": "babatunde-ajibade", "displayName": "Dr. Babatunde Ajibade, SAN",
  "role": "managing_partner", "roleLabel": "Managing Partner", "photo": Image, "linkedinUrl": "...",
  "cardBio": "A well-regarded authority in international arbitration…",
  "practiceAreas": [{ "slug": "dispute-resolution-arbitration", "title": "Dispute Resolution & Arbitration" }] }

// Insight author: a person, or the firm
{ "type": "person", "person": PersonSummary }
{ "type": "firm", "name": "SPA AJIBADE & Co.", "label": "Law Firm" }   // frontend renders its own logo
```

- **Dates** are ISO 8601 strings (`"2026-06-01T00:00:00.000Z"`). The frontend formats them.
- **Rich text** is sanitised HTML in fields named `body`, `bio`, `answer` and `description` (a job's; a core service's `description` is plain text).
- **Carousels** are arrays: a hero's `images`, the CSR banner's `images`. Only the picture changes between slides; the copy is shared. An empty array means nothing is uploaded yet.
- **Enums** are returned as `snake_case` values, with a sibling `…Label` field where the UI shows text (`role` + `roleLabel`, `categories` + `categoryLabels`).
- **Pagination:** `?page=1&pageSize=9` (max 50). Out-of-range pages return an empty `data` with correct `meta`, not a 404.
- **Caching:** public GET responses send `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600` and an `ETag`. Form POSTs and admin routes send `no-store`.
- **Preview:** any public content GET accepts an `Authorization: Bearer <admin access token>` together with `?preview=true`, which includes drafts. Without both, drafts are invisible.

## Public endpoints

| Method & path                    | Purpose                | Notes                                                                                                                                                                                                                                                                                                                 |
| -------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/health`                    | Liveness + DB ping     | `{ status, db, version }`                                                                                                                                                                                                                                                                                             |
| GET `/site`                      | Global shell           | Settings, nav, footer (includes practice areas + offices), FAQ section with FAQs, contact callout                                                                                                                                                                                                                     |
| GET `/pages/:key`                | Composed page          | `key` is one of the 10 page keys. Embeds all referenced data the page renders (below)                                                                                                                                                                                                                                 |
| GET `/practice-areas`            | All published, ordered |                                                                                                                                                                                                                                                                                                                       |
| GET `/practice-areas/:slug`      | Detail                 | Every detail field, `lead` (PersonSummary + email), `industries`, `siblings` (every published area, for the sidebar) and `recentPublications` (latest 6, never pro bono)                                                                                                                                              |
| GET `/people`                    | Directory              | `role` (a tab: `management`, `partner`, `associate`, `consultant`, or any single role; omit for all; ADR-068), `practiceArea` (slug; matches `practiceAreas` or `primaryPracticeArea`), `sort` = `seniority` (default) / `name_asc` / `name_desc`, pagination (default pageSize 9). `role` and `practiceArea` combine |
| GET `/people/:slug`              | Profile/bio            | Full person (bio, education, memberships, email, Instagram) + `practiceAreas` (primary first; ADR-071) + office + `publications` (the Recent Publications section: the firm's list, else their latest 6; ADR-070) + `recentPublications` (their latest 6, never pro bono)                                             |
| GET `/insights`                  | Listing                | `category` (enum, or omit for all public categories), `practiceArea` (slug), `sort` = `newest` (default) / `oldest`, pagination (default 9). **`pro_bono` appears only with `category=pro_bono`**                                                                                                                     |
| GET `/insights/:slug`            | Detail                 | Full body or videoUrl, author, practice areas, 3 related, `cta` (Read Article / Watch Video, or null), `backLink` and `gallery` (photos and videos, ADR-072)                                                                                                                                                          |
| GET `/recognitions`              | Recognition component  | `{ directories: [{ id, name, slug, logo }], achievements: Award[] }` — the awards flagged for Home                                                                                                                                                                                                                    |
| GET `/recognitions/:slug`        | A directory's page     | `{ directory, hero, awardsEyebrow, awards }`, awards newest year first. The shared labels come from the `recognition` page document                                                                                                                                                                                   |
| GET `/legal/:key`                | Legal pages            | Any legal page key (`terms`, `privacy`, …); `{ key, title, body, sections, noindex, updatedAt }`. Anything else, or a draft, is a 404                                                                                                                                                                                 |
| GET `/offices`                   | All offices            |                                                                                                                                                                                                                                                                                                                       |
| GET `/jobs`                      | Open jobs              | Excludes closed or past-closingDate jobs                                                                                                                                                                                                                                                                              |
| GET `/jobs/:id`                  | One job                |                                                                                                                                                                                                                                                                                                                       |
| GET `/faqs`                      | FAQ list               | Also embedded in `/site`                                                                                                                                                                                                                                                                                              |
| GET `/search?q=`                 | Header search          | `q` is 2–100 chars. Returns `{ practiceAreas: [], people: [], insights: [] }`, max 5 each                                                                                                                                                                                                                             |
| POST `/enquiries`                | Discuss a Mandate      | 201 `{ data: { reference: "ENQ-7F3K2A" } }`                                                                                                                                                                                                                                                                           |
| POST `/messages`                 | Message the firm       | 201 `{ data: { reference } }`                                                                                                                                                                                                                                                                                         |
| POST `/newsletter/subscriptions` | Footer newsletter form | `{ email, consent, consentTextVersion, turnstileToken, website }`. 201 `{ data: { status: 'subscribed' } }` for every address; nothing is emailed (ADR-067)                                                                                                                                                           |
| POST `/newsletter/unsubscribe`   | Unsubscribe form       | `{ email }`. Deletes it from the list. Always 200 `{ data: { status: 'unsubscribed' } }`                                                                                                                                                                                                                              |
| POST `/jobs/:id/applications`    | Send your CV           | multipart: `cv` file + fields. 201 `{ data: { reference } }`                                                                                                                                                                                                                                                          |
| GET `/redirects/resolve?path=`   | Old URLs               | `{ to, type }` (`type` is the status) for a path with a redirect, else 404. The site calls it before rendering its own 404; hits are counted (ADR-083)                                                                                                                                                                |

### What each `/pages/:key` embeds

- **home:** hero (3 slides), aboutFirm, videoShowcase (with `caption`), `recognitionSection` (heading, image, a pending "View Our Recognitions" CTA, and `badges`: the awards with `featuredOnHome`), `practiceAreas` (featuredOnHome cards, whose `summary` is the area's `homeSummary`), `leadership` (PersonSummary[] with card-back data), whyChooseUs, `latestInsights` (6 cards, never pro bono), plus section headers.
- **about:** hero, story (with quotePerson as PersonSummary, and `profileDownload` with the firm profile PDF), stats (computed values resolved), missionSection (bodies are HTML), principles, awardsList (rows are the recognition directories: `{ name, slug }`).
- **practice-areas:** hero, gridSection, `practiceAreas` (all), csrBanner (3 slides; its CTA goes to `/responsible-business`).
- **people:** hero, directorySection, `roleFilters` ([{ value, label }]: Management, Partners, Associates, Consultants; no "all" tab, the first is the default; ADR-068), `practiceAreaFilters` ([{ value: slug, label: title }]). Grid data comes from `/people`.
- **insights:** hero (null by design), `featured` (≤ 3 insight cards with excerpt, never pro bono), `categoryFilters` (the public categories), `practiceAreaFilters`, listingSection. Grid data comes from `/insights`. The admin document also holds `categoryCovers` (an image id per category), which the public side never shows as such: an insight card or detail with no cover of its own carries its first category's card as `coverImage` (ADR-063).
- **careers:** hero, jobsSection (with `emptyState` only when no job is open), `jobs` (all open jobs).
- **faq:** hero.
- **offices:** hero, `offices` (all).
- **recognition:** `directoryPage` (the awards eyebrow and the two hero CTAs every directory page shares). The frontend renders directory pages from `/recognitions/:slug`, which embeds these.
- **responsible-business:** `title`, `images` (the carousel), `backLink` ("Back to Practice Areas"). Its grid is `/insights?category=pro_bono`.

**Added in A1–A2 (all additive):** home `hero.slides` (shown slides only) and `hero.carousel`, `eventFeature` (null when unset or past `hideAfter`), `aboutFirm.eyebrow`, and picked badges/areas/people/publications (ADR-084); about `awardsList.paragraph`, and `/site`'s About Us menu built from each section's `menuName`/`showInMenu` (ADR-085); people `directoryCard` and `roleFilters` following the editor's groups (ADR-087); careers `emptyState.email` (ADR-088). Practice-area detail gains `keyContacts` and Core Service `icon` (ADR-086); person detail gains `recognition` and richer `publications` (ADR-087); `Job` gains `requirements` and `apply: { by, email, subject, url }`, and an `autoClose` role disappears after 23:59 WAT on its closing date (ADR-088); `LegalPage` gains numbered `sections` and `noindex`, and `updatedAt` is the publish date (ADR-089).

The FAQ section, contact callout and footer are **not** repeated in page payloads. The frontend gets them once from `/site`.

### Form request bodies

Every form includes `consent: true` (required, literal true), `consentTextVersion` (string), `turnstileToken` (string), and a honeypot field `website`, which must be empty.

- **Enquiry:** `fullName` (2–120), `email`, `phone?` (E.164 or a Nigerian local format), `organization?` (≤ 160), `practiceArea?` (slug), `preferredOffice?` (office id), `summary` (20–2000)
- **Message:** `fullName`, `email`, `phone?`, `subject?` (≤ 160), `message` (10–2000)
- **Application (multipart):** `fullName`, `email`, `phone`, `coverNote?` (≤ 2000), `cv` (PDF or DOCX, ≤ 5 MB, checked by magic bytes and not just by extension)

Rate limits per IP: 5 per 10 minutes on each form (newsletter subscribe and unsubscribe included), 60 per minute on search, and 300 per minute on other public GETs.

## Admin endpoints (`/api/v1/admin`, all require auth)

The admin spec sections are written in Phase 4/5, before those phases' code.

**Content CRUD:** the same pattern under `/content/<collection>`, for `practice-areas, people, insights, offices, recognition-directories, awards, industries, faqs, jobs`:
`GET /content/:collection` (all statuses, `?status=&q=&page=`), `GET /content/:collection/:id`, `POST /content/:collection`, `PATCH /content/:collection/:id`, `DELETE /content/:collection/:id`, `POST /content/:collection/:id/publish`, `POST /content/:collection/:id/unpublish`, `DELETE /content/:collection/:id/draft`, `DELETE /content/:collection/:id/schedule`, `PATCH /content/:collection/reorder` (body: ordered id list).

The `/content/` segment keeps these from colliding with the admin singletons (`/admin/settings`, `/admin/pages/:key`, `/admin/media/:id`), which would otherwise depend on route registration order. In `openapi.yaml` the nine collections are listed as explicit paths with their own request and response schemas, generated from one template by `npm run spec:gen`, so the dashboard gets a concrete type per collection rather than a union (ADR-033).

References to other collections are checked before a delete: a person who leads a practice area, an industry a practice area picks, a directory with awards, and a person, practice area or media item referenced elsewhere all return 409 naming what still points at them.

**Singletons:**

- `GET /pages/:key` and `GET /settings` return the editable shape (see below) plus `revision`. The ten page keys are `home, about, practice-areas, people, insights, careers, faq, offices, recognition, responsible-business`.
- **Legal pages:** `GET /legal/:key` and `PUT /legal/:key` for `terms` and `privacy`, with `If-Match`. The body is `{ status, title, body }`: `status` is how a legal page is published or withdrawn, since the singleton pattern has no publish action.
- **Legal pages (ADR-089, ADR-090):** keys are no longer fixed. `GET /legal` lists them; `POST /legal` `{ key, title, template: cookie_policy | blank }` makes a draft (409 if the key is taken). A page holds `sections` (paragraph, bullets, table and clause blocks, `{{ref:id}}` cross-references, numbered on read); `body` is rendered from them. Approval: `GET /legal/:key/approvers`, `POST /legal/:key/approval` `{ approverId, note? }`, `POST /legal/:key/approval/send-back` `{ note? }` (`publish_pages`). Publishing is the approval; a PUT that changes `status` needs `publish_pages`.
- **Practice areas (ADR-086):** create needs only `title` (the template fills the rest with `[PENDING FROM FIRM]`); `keyContacts` (ordered, ≤ 6) stays in step with profiles; `POST /content/practice-areas/:id/duplicate` `{ title, slug?, copyContent }` (`edit_pages`); `POST /content/practice-areas/:id/archive` `{ redirectTo }` (`publish_pages`) unpublishes with a 301.
- **People (ADR-087):** `GET|POST /people/:id/leave` (summary, then `{ posts: keep_name | reassign | firm, reassignTo?, removeKeyContact, removeFromHome, redirect }`); `GET|POST /guest-authors`, `PATCH|DELETE /guest-authors/:id`, `POST /guest-authors/:id/link` `{ person, keepGuest? }`. All `edit_any_profile`.
- **Jobs (ADR-088):** gain `requirements`, `autoClose`, `applyBy`, `applyEmail`, `applySubject`, `applyUrl`; admin reads gain a computed `closed`.
- `PUT /pages/:key` and `PUT /settings` replace the whole document.
- `PATCH /pages/:key` and `PATCH /settings` do **section-level merges**. Each top-level key in the body (e.g. `hero`, `stats`) replaces that section entirely; sections not in the body are untouched; arrays inside a section are replaced whole, never merged. The merged result is validated against the page's schema before saving.
- **Drafts, publish and schedule (ADR-075):** once a page, the settings, a legal page or a content item is live, PUT/PATCH save a draft (kept in the `drafts` collection) and the live record is unchanged until `POST …/publish`, which takes an optional `{ at }` to schedule it. `DELETE …/draft` discards the changes and `DELETE …/schedule` cancels a schedule. Admin reads show the draft, with a read-only `draftState`; public reads never see one. A job publishes due drafts every minute.
- **Versions (ADR-076):** every publish stores a snapshot. `GET …/versions` (newest first, no content), `GET …/versions/:number`, `POST …/versions/:number/restore` (`{ publish? }`: saves it as the draft, or publishes it) on pages, settings, legal pages and content items.
- **Trash (ADR-077):** deleting a content item or media file moves it to `GET /trash` for 30 days; `POST /trash/:id/restore` (`{ as: draft | live }`, same id, 409 if the slug is taken or its media is gone); `DELETE /trash/:id` purges (super admin). A daily job purges expired items.
- **Section layout (ADR-078):** every page document has `layout: [{ section, hidden }]`, edited through drafts like any field; `DELETE /pages/:key/sections/:section` hides a section and keeps its content in Trash. Public pages gain `layout` (shown sections, in order).
- **Notifications (ADR-081):** `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET|PUT /me/notification-preferences`; routing lives in the `notifications` section of `/settings`.
- **Search, link picker, redirects (ADR-082, ADR-083):** `GET /search?q=` (grouped results), `GET /link-targets?q=`, and `GET|POST /redirects`, `PATCH|DELETE /redirects/:id` (each with 30-day visits). A live item's slug change adds a 301 itself, without chains or loops.
- **Optimistic locking:** every PUT/PATCH sends `If-Match: <revision>`. A stale revision returns 409 `CONFLICT` with the current revision, so two editors can't silently overwrite each other. Content collection PATCHes follow the same rule.

**Media** (the admin UI's media library — images, PDF documents and MP4 videos):

- `POST /media`: multipart upload (`file`, optional `kind` = `image` (default), `document` or `video`). An **image** is a JPEG, PNG, WebP or AVIF, ≤ 10 MB, and needs `alt`. A **document** is a PDF, ≤ 20 MB, and needs `title`. A **video** is an MP4, ≤ 50 MB, virus-scanned, and needs `alt`; it comes back with a `posterUrl` (ADR-072). The type is checked by magic bytes and must match `kind`; a mismatch is a 415. SVG is rejected because it can carry scripts; export badges as PNG. Returns 201 with the media record.
- `GET /media`: library listing. Takes `?q=` (matches title/alt/original filename), `?kind=image|document|video`, `?unused=true`, `?sort=newest|oldest` and pagination (default pageSize 24).
- `GET /media/:id`: one record plus `usedBy: [{ collection, id, label, field }]`, e.g. `{ "collection": "practiceAreas", "id": "…", "label": "Tax", "field": "image" }`.
- `PATCH /media/:id`: edit `alt`, `title` and `focalPoint` without re-uploading. Takes `If-Match`, like every other admin write. Moving the focal point rebuilds the Cloudinary size URLs, whose gravity embeds it.
- `PUT /media/:id/file`: **replaces the file in place.** Takes `If-Match`: if the record moved on while the upload was in flight, the request is refused with 409 and the file just stored is removed, rather than left orphaned. The ID and alt text stay the same, so every page and record using the image updates at once. The new file gets a new URL (so browsers and CDNs can't serve the old one), the old file is deleted from storage after the swap succeeds, every referencing entity's cache tags are invalidated, and the action is audit-logged.
- `DELETE /media/:id`: allowed only when `usedBy` is empty. Otherwise it returns 409 `CONFLICT` with one `error.details` entry per usage — `path` is `usedBy` and `message` names the collection, record and field — so the UI can show where the image is still used. (`ErrorDetail` is `{ path, message }`, so the structured `usedBy` array itself cannot travel in `details`; call `GET /media/:id` for that.)

Admin media records use this shape (for a document, `sizes`, `alt`, `width`, `height` and `focalPoint` are null; for a video, `sizes` and `focalPoint` are null, and `posterUrl`, which is null for anything else, is its first frame):

```json
{ "id": "…", "kind": "image", "url": "…", "posterUrl": null, "sizes": { "sm": "…", "md": "…", "lg": "…" }, "alt": "…", "title": "…",
  "width": 1440, "height": 662, "mimeType": "image/jpeg", "bytes": 482113,
  "focalPoint": { "x": 0.5, "y": 0.4 }, "createdAt": "…", "updatedAt": "…", "usedBy": [ … ] }
```

A reference is checked against the kind its field expects: putting a PDF's id into an image field, or an image's into `document`, is a 400. An insight's `gallery` takes images and videos, and nothing else.

### Editable shape vs public shape

Admin GETs and public GETs return **different shapes on purpose**:

- **Public (composed):** references are expanded into what the site renders. `hero.images` is an array of Image objects; `leadership` is PersonSummary[]; computed stats are resolved.
- **Admin (editable):** references stay as IDs, exactly as the admin UI must send them back. `hero.images` is `["665f…"]` (media IDs), `story.quotePerson` is a person ID, and stats keep their `source`. To render thumbnails without extra calls, admin responses also include an `_expanded` object keyed by ID with a minimal preview of each referenced media or person (`{ url, alt }` / `{ displayName }`). **`_expanded` is rejected on write, not ignored:** the request schemas are strict, so sending it back is a 400 naming the field rather than a silent no-op.

**Content imports (ADR-059).** People and insight writes accept a write-only `legacyImport: { source: 'wordpress', legacyId }`, from the `admin` role only (anyone else gets 403). On an insight it may also carry `publishedAt`, the date the article was first published in the source system; publishing later keeps it. A read shows the stored provenance as the read-only `legacy: { source, legacyId, importedAt }`. Public responses carry neither.

**An insight's date (ADR-073).** Insight writes also take `publishedAt` directly, for a story that never came from WordPress but happened on a known day. Changing it is admin-only (403 otherwise) and audited as `insights.backdate`. Any role may send back the value a GET returned, as a no-op, so the dashboard can round-trip a record. `null` over a stored date is a 400. Publishing keeps a date already set.

Rule of thumb: whatever an admin GET returns, minus the fields the server owns, is a valid PUT body. Those fields are `id`, `slug`'s siblings `status`, `publishedAt` and `order`, plus `revision`, `createdAt`, `updatedAt`, `legacy` and `_expanded`. (`slug` itself _is_ writable — it is how an editor changes a URL.)

**Submissions:** `GET /enquiries`, `GET /enquiries/:id`, `PATCH /enquiries/:id` (status, assignedTo). The same for `/messages` and `/applications`, plus `GET /applications/:id/cv`, which returns `{ url, expiresAt }` (a signed URL with a 5-minute TTL; this access is audited).

**Newsletter (ADR-067):** `GET /newsletter/subscribers` (`?q=&page=&pageSize=`, audited), `GET /newsletter/subscribers/export` (CSV: `email,subscribedAt`; audited, and refused if the audit write fails), `DELETE /newsletter/subscribers/:id` (204). There is no admin create: an address must come with its owner's consent.

**Users, roles & audit (`users_roles_settings`):** `GET /users`, `POST /users` (invite: `{ email, name, roles, person? }`), `GET /users/:id` (plus `unpublishedItems`), `PATCH /users/:id` (`name`, `person`), `POST /users/:id/invite` (resend), `POST /users/:id/role` (`{ role, note }`, audited with the note), `POST /users/:id/password-reset` (emails a reset link), `POST /users/:id/deactivate` (`{ reassignTo? }`: ends every session and trusted device, moves their unpublished items to `reassignTo`, keeps published work credited), `POST /users/:id/reactivate`, `GET /users/:id/activity` (their audit entries), `POST /users/:id/revoke-sessions`, `GET /audit-logs`, `GET|POST /roles`, `PATCH|DELETE /roles/:key` (custom roles only; a held role cannot be deleted). Every `AdminUser` carries its resolved `permissions`, linked `person`, `status` (`invited | active | deactivated`) and `twoFactorEnabled` (ADR-079, ADR-080).

**Signing in (ADR-080).** Two steps, and two-step verification is required for every account:

1. `POST /admin/auth/login` takes `{ email | username, password, keepSignedIn? }` and answers `{ step, challengeToken, expiresIn, setup }`. `step` is `two_factor`, or `two_factor_setup` for an account that has not enrolled, in which case `setup` carries the secret and its `otpauth://` URL for the QR code. On a device trusted in the last 30 days it answers a session directly.
2. `POST /admin/auth/login/verify` takes `{ challengeToken, code | backupCode, trustDevice? }` and answers `{ accessToken, expiresIn, user, backupCodes }` — `backupCodes` (ten, shown once) only after first-time setup. It sets the refresh cookie, and with `trustDevice` the `spa_device` cookie.

Every challenge, code, backup code and emailed link works once; the challenge lasts 10 minutes and five wrong codes burn it. `keepSignedIn` gives a 30-day session; otherwise 12 hours with a browser-session cookie. Invitations (`POST /auth/invitations/accept`, 7 days) and resets (`POST /auth/password/forgot` → always 202, `POST /auth/password/reset`, 30 minutes) take `{ token, password }`; `POST /auth/links/check` says who a link is for without using it. A new password is at least 12 characters, not one of the last five, and signs out every session and trusted device. "My account": `POST /auth/password`, `POST /auth/two-factor/setup` (`{ password }`) then `/enable` (`{ code }`) to move to a new authenticator, `POST /auth/two-factor/backup-codes` (`{ password }`). Operator scripts sign in with `ADMIN_TOTP_CODE` or `ADMIN_TOTP_SECRET` (`scripts/admin-login.ts`).

The four ADR-043 accounts are still created at first boot from the environment, now holding the built-in roles their jobs became, and sign in by username (ADR-079):

| Username       | Role           |
| -------------- | -------------- |
| `admin`        | `super_admin`  |
| `editor`       | `comms_editor` |
| `hr`           | `hr`           |
| `business_dev` | `intake`       |

`PATCH /admin/auth/me` lets the holder set their own display name and email — the address their role's form notifications go to (enquiries and messages to `intake`, job applications to `hr`) and, for invited accounts, the sign-in identifier, so it must be unique.

### Permission table

Access is by permission, never by role name (ADR-079). A user's permissions are the union over their roles; custom roles (`/admin/roles`) choose any set. The built-in roles grant exactly what the design's "Roles and permissions" table ticks, and `tests/integration/admin/roles.test.ts` derives its route × role matrix from this table (`ROLE_PERMISSIONS` in `src/constants/permissions.ts`):

| Permission             | Label                        | super_admin | comms_editor | reviewer | author | intake | hr  |
| ---------------------- | ---------------------------- | ----------- | ------------ | -------- | ------ | ------ | --- |
| `edit_pages`           | Edit pages and shared blocks | ✓           | ✓            | —        | —      | —      | —   |
| `publish_pages`        | Publish pages                | ✓           | ✓            | —        | —      | —      | —   |
| `write_insights`       | Write Insights               | ✓           | ✓            | ✓        | ✓      | —      | —   |
| `approve_insights`     | Approve Insights             | ✓           | ✓            | ✓        | —      | —      | —   |
| `edit_own_profile`     | Edit own People profile      | ✓           | ✓            | ✓        | ✓      | ✓      | ✓   |
| `edit_any_profile`     | Edit any People profile      | ✓           | ✓            | —        | —      | —      | —   |
| `bookings_messages`    | Bookings and Messages        | ✓           | —            | —        | —      | ✓      | —   |
| `careers`              | Careers roles                | ✓           | ✓            | —        | —      | —      | ✓   |
| `media_library`        | Media library                | ✓           | ✓            | ✓        | ✓      | —      | —   |
| `users_roles_settings` | Users, roles and settings    | ✓           | —            | —        | —      | —      | —   |

What each permission opens:

| Routes                                                                          | Permission                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET/PUT/PATCH /pages/:key`, `/settings`, `GET/PUT /legal/:key`                 | `edit_pages`                                                                                                                                                                                                |
| `…/publish`, `…/draft`, `…/schedule` on pages, settings and legal pages         | `publish_pages`                                                                                                                                                                                             |
| `/content/jobs/…`                                                               | `careers`                                                                                                                                                                                                   |
| `/content/insights/…`                                                           | read: `write_insights` or `approve_insights`; create, edit, discard draft: `write_insights` (own only without `approve_insights`); publish, unpublish, cancel schedule, delete, reorder: `approve_insights` |
| `/content/people/…`                                                             | `edit_any_profile` for everything; `edit_own_profile` reads the list and edits (drafts) only the linked profile                                                                                             |
| other `/content/…` collections                                                  | `edit_pages`; publish, unpublish, cancel schedule: `publish_pages`                                                                                                                                          |
| `/media/…`                                                                      | `media_library`                                                                                                                                                                                             |
| `/enquiries/…`, `/messages/…`, `/newsletter/subscribers/…`                      | `bookings_messages`                                                                                                                                                                                         |
| `/applications/…` (and CVs)                                                     | `careers`                                                                                                                                                                                                   |
| `/users/…`, `/roles/…`, `/audit-logs`                                           | `users_roles_settings`                                                                                                                                                                                      |
| `…/versions`, `…/versions/:number` on pages, settings, legal pages              | `edit_pages`                                                                                                                                                                                                |
| `…/versions/:number/restore` on pages, settings, legal pages                    | `publish_pages` (a restore can publish)                                                                                                                                                                     |
| `/content/:collection/:id/versions…`                                            | list and read: the collection's read permission; restore: its publish permission                                                                                                                            |
| `DELETE /pages/:key/sections/:section`, `GET /trash`, `POST /trash/:id/restore` | `edit_pages`                                                                                                                                                                                                |
| `DELETE /trash/:id` (purge)                                                     | `users_roles_settings`                                                                                                                                                                                      |
| `/search`, `/link-targets`, `/redirects/…`                                      | `edit_pages`                                                                                                                                                                                                |
| `/notifications/…`, `/me/notification-preferences`                              | any signed-in account (`allowSignedIn`), scoped to the caller                                                                                                                                               |

An insight is a user's **own** when its `author` is the person their account is linked to, or they created it. `?preview=true` works for any user holding a content permission (not `edit_own_profile` alone, nor `bookings_messages`). Changing an insight's date and content imports (ADR-059, ADR-073) remain `super_admin` only.
