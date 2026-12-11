# Roadmap

Work top to bottom. Do one task per session where possible. Tick `[x]` only when every acceptance criterion passes and `npm run check` is green (from task 1.1 onward). Phase 0 exists to unblock the frontend: finish it before anything else.

---

## Phase 0: Contract and mocks (frontend unblock)

- [x] **0.1 Scaffold the TypeScript repo**
  - `package.json`: `"type": "module"`, engines Node ≥ 24, and every script listed in CLAUDE.md.
  - `tsconfig.json` (typecheck src, scripts and tests): `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`, `module`/`moduleResolution: NodeNext`, `target: ES2023`, `skipLibCheck`.
  - `tsconfig.build.json`: `rootDir: src`, `outDir: dist`, excludes tests.
  - Tooling: tsx (dev and scripts), Vitest (+ `@vitest/coverage-v8`), ESLint flat config with typescript-eslint (`strictTypeChecked`), `no-explicit-any` as an error, and **layer boundary rules** implementing the table in ARCHITECTURE.md (via `eslint-plugin-boundaries` or `import/no-restricted-paths`). Also prettier.
  - `.gitignore`: node_modules, dist, .env*, !.env.example, .uploads, .private-uploads, coverage, CLAUDE.local.md.
  - Create the full folder tree from ARCHITECTURE.md with `.gitkeep`s.
  - **Accept:** `npm run lint`, `npm run typecheck` and `npm test` all pass (an empty suite is allowed); a deliberately bad import (a controller importing a model) fails lint; `npm run build` produces `dist/`.

- [x] **0.2 Write `openapi/openapi.yaml` for all public endpoints and form POSTs**
  - OpenAPI 3.1. Shared schemas go in `components` (Image, Link, PersonSummary, InsightCard, Author, Pagination meta, Error). Every endpoint gets its query params, responses (200/400/404/429), and examples that `$ref` fixture files.
  - Follow `docs/API.md` exactly. Admin endpoints are NOT in scope yet.
  - Add the `types:gen` script (openapi-typescript → `src/types/api.generated.ts`) and `types:check`. Create `src/types/api.ts` with a named alias for every component schema.
  - **Accept:** `npm run spec:lint` passes with zero errors; `npm run types:gen` then `npm run typecheck` pass.

- [x] **0.3 Create fixtures from `docs/SEED_CONTENT.md`**
  - Create `fixtures/responses/*.json`: one per endpoint response, e.g. `site.json`, `pages.home.json`, `people.list.json`, `insights.list.json`, `practice-areas.detail.dispute-resolution.json`, `search.json`, `error.validation.json`.
  - Also create `fixtures/seed/*.json` holding the raw documents per collection (used by the seed in 2.x).
  - Use the real copy. Use placeholder image URLs of the form `https://placehold.co/1440x662?text=<label>`. Missing content gets `[PENDING FROM FIRM]` placeholders.
  - **Accept:** a test validates every response fixture against its schema in the spec (ajv + the spec's components).

- [x] **0.4 Mock server + frontend handoff**
  - `npm run mock` runs Prism on port 4010, serving the spec examples.
  - Write `docs/FRONTEND_HANDOFF.md` covering the mock URL, how to run it, the conventions summary, the known placeholders, and the list of not-yet-designed endpoints.
  - **Accept:** `curl localhost:4010/api/v1/pages/home` returns the home fixture.

## Phase 1: Foundation

- [x] **1.1 Config + logger + errors**
  - `src/config/env.ts` parses `process.env` with Zod and exports a frozen, typed `config`; it fails fast with a readable error. `src/config/constants.ts` holds limits and defaults.
  - `src/core/logger.ts` sets up pino, redacting authorization/cookie/password/cv fields.
  - `src/core/errors.ts` defines AppError plus its subclasses.
  - **Accept:** unit tests cover config parse success and failure, and error serialisation.

- [x] **1.2 App factory + middleware + health**
  - `src/app.ts` exports `createApp`; `src/server.ts` is the entry point. Add the request-id, not-found, error-handler and validate middlewares, plus helmet, a cors allow-list (`CORS_ORIGINS`) and body limits. Create `src/types/express.d.ts` (the typed `req.validated`), `src/routes/index.ts`, and the health route/controller/service.
  - Route through all the layers even for `/health`; it becomes the reference example.
  - **Accept:** integration tests cover health 200, an unknown route returning the 404 error shape, and a malformed JSON body returning 400 `VALIDATION_ERROR`.

- [x] **1.3 Database + test harness**
  - `src/core/db.ts` (connect/disconnect, sensible pool options).
  - `tests/support/`: `setupTestDb()` using mongodb-memory-server, `buildTestApp()` with noop drivers, and `expectToMatchContract(res, method, path)`, which validates a response against `openapi.yaml` using ajv.
  - **Accept:** a sample contract test on `/health` passes, and the helper fails loudly on a deliberately wrong shape.

## Phase 2: Models and seed

- [x] **2.1 Shared interfaces, plugins and sub-schemas:** `interfaces/common.interface.ts` (IContentFields, ILink, IHero, IIconItem, IStat, ISeo), `models/plugins/content.plugin.ts` (slug/status/order/publishedAt/revision/audit fields/toJSON), `models/schemas/common.schemas.ts`, `constants/enums.ts`, and `helpers/slug.helper.ts`.
  - **Accept:** unit tests cover slug generation, collision handling, and toJSON output.
- [x] **2.2 Content interfaces + models:** practiceAreas, people, insights, offices, recognitions, faqs, jobs, and media (each with `interfaces/<resource>.interface.ts` + `models/<resource>.model.ts`), with all indexes from DATA_MODEL.md, plus `scripts/sync-indexes.ts` (`npm run db:sync-indexes`) and `constants/media-refs.ts`.
  - **Accept:** tests prove the validation rules (e.g. a video insight requires videoUrl; a person role must be a valid enum) and that indexes exist.
- [x] **2.3 Singletons:** settings and page interfaces + models, plus one Zod schema per page key in `validators/pages/<key>.validator.ts` (with an index mapping key → schema).
  - **Accept:** an invalid page section is rejected with a precise error path.
- [x] **2.4 Seed script:** `npm run seed` loads `fixtures/seed/*`, upserting by slug/key. It's idempotent (running it twice changes nothing), refuses to run when `NODE_ENV=production`, and creates media docs for placeholder images (dev/staging only; real images are uploaded by the firm through the admin UI).
  - **Accept:** a test runs the seed twice against the memory DB and asserts the counts are stable.

## Phase 3: Public read API

- [x] **3.1 Serializers:** `serializers/image.serializer.ts` (sizes), person (PersonSummary), insight (InsightCard: chips + author block + CTA type), and enum labels. The return types are aliases from `types/api.ts`.
  - **Accept:** the serializers compile against the generated types; unit tests in `tests/unit/serializers/` validate their output with ajv.
- [x] **3.2 `/site`:** settings + nav + footer + FAQ section, cached.
  - **Accept:** a contract test passes, and a draft FAQ is excluded.
- [x] **3.3 Collection endpoints:** practice-areas, offices, faqs, jobs (list + detail).
  - **Accept:** contract tests pass; 404 on an unknown slug; drafts excluded; closed/expired jobs excluded.
- [x] **3.4 `/people`:** role filter, sorts, pagination, and the detail endpoint with related insights.
  - **Accept:** seniority order is correct; filter + pagination meta is correct; an invalid role returns 400.
- [x] **3.5 `/insights`:** category and practiceArea filters, sorts, pagination, and the detail endpoint. The author is either the firm or a person.
  - **Accept:** a firm-authored insight returns the firm author block; a video insight carries `cta.kind` for Watch Video.
- [x] **3.6 `/pages/:key`:** all 8 composers, computed stats, preview mode.
  - **Accept:** the seeded output of every page deep-equals its fixture (ignoring ids/timestamps); preview shows drafts only with a valid admin token.
- [x] **3.7 `/search`:** text indexes across 3 collections, 5 results per group, published only.
  - **Accept:** a query of fewer than 2 chars returns 400; results are ranked by text score.
- [x] **3.8 Caching:** `core/cache.ts` (LRU), `middlewares/cache-headers.middleware.ts` (Cache-Control + ETag), `constants/cache-tags.ts`, and `services/cache.service.ts` (invalidate + revalidate).
  - **Accept:** a second request hits the cache (asserted via a spy), and `If-None-Match` returns 304.

## Phase 4: Admin auth and RBAC

- [x] **4.1 Spec first:** add the admin auth + users + audit endpoints to `openapi.yaml`.
- [x] **4.2 Users + `scripts/create-admin.ts`:** a CLI that prompts for email/password and creates the first admin.
- [x] **4.3 Login/refresh/logout/me:** rotating refresh tokens, lockout, rate limits.
  - **Accept:** tests cover rotation, reuse detection revoking the chain, and lockout after 10 failures.
- [x] **4.4 TOTP 2FA:** setup/enable, and enforced on all admin routes.
  - **Accept:** an admin route without 2FA enabled returns 403 `FORBIDDEN` with code detail `TOTP_REQUIRED`.
- [x] **4.5 `requireRole` + audit log service:** implements the role matrix from API.md.
  - **Accept:** a table-driven test covers every role × area combination.

## Phase 5: Admin content API

- [x] **5.1 Spec first:** add the admin content, pages, settings and media endpoints to the spec.
- [x] **5.2 Generic CRUD factory:** list/get/create/update/delete/publish/unpublish/reorder for a model, plus its schemas. Use it for all 7 content collections. Admin GETs use the editable shape (IDs + `_expanded`); see "Editable shape vs public shape" in API.md.
  - **Accept:** each collection has CRUD tests; publish sets publishedAt once; delete is blocked (409) when the record is referenced; a round-trip test (admin GET → PUT the same body) succeeds unchanged for every collection; a stale `If-Match` returns 409.

### Phase D: Design update v2 (do before continuing 5.3)

The second design drop (29 Sep 2026) changes the page schemas and the media kinds that 5.3 and 5.4 are built on, so it comes first. Full detail, decisions and field tables: `docs/DESIGN_UPDATE_V2.md`; copy: `docs/SEED_CONTENT_V2.md`. Where they conflict with earlier docs, they win. Nothing in §14 of DESIGN_UPDATE_V2 (chat, newsletter subscribe, the pending CTAs' behaviour, general CV submissions) goes into the spec or the code. Every task follows the standard loop: spec first, then types:gen, tests, implementation, `check`, tick, commit.

- [x] **D.1 Docs and spec.** Fold DESIGN_UPDATE_V2 into DATA_MODEL, API, PROJECT_BRIEF and SEED_CONTENT, and add ADRs for decisions 5, 6, 9, 10, 14 and 15, plus the Hero `images` change and PDF documents. Update `openapi.yaml` for every public change, then regenerate the types and update the fixtures from `SEED_CONTENT_V2.md`.
  - **Accept:** spec:lint, types:check and fixture validation pass.
- [x] **D.2 Hero, settings and FAQ.** Change Hero `image` to `images`. Add the nav, footer, legal-link and newsletter-copy changes, and the new contact callout CTA.
  - **Accept:** every page composer returns `hero.images`, and `/site` matches its fixture.
- [x] **D.3 Recognition rebuild.** Build `recognitionDirectories` and `awards`, the `recognition` page singleton, `GET /recognitions` and `GET /recognitions/:slug`, Home `recognitionSection`, and About `awardsList` from directories. Remove the old `recognitions` model.
  - **Accept:** the draft canary covers both new collections; a draft award never appears on Home or on a directory page.
- [x] **D.4 Practice areas.** Add the new fields, the `industries` collection, and the detail endpoint with siblings, lead, industries and recentPublications. Home uses `homeSummary`, and the CSR banner uses images.
  - **Accept:** the detail response for all 9 seeded areas matches the spec; a draft lead or industry is excluded (publishedPopulate).
- [x] **D.5 People.** Rename the enum to trainee_associate. Add the practiceArea filter and `practiceAreaFilters`, the new person fields, card-back data in PersonSummary, and profile `recentPublications`.
  - **Accept:** role + practiceArea filters combine correctly with pagination meta; the Partners filter includes the MP.
- [x] **D.6 Insights and Responsible Business.** Apply the new categories and relabelling, add `externalUrl` and `document`, and implement the detail `cta` and `backLink`, `practiceAreaFilters`, the `pro_bono` exclusion rule, and `GET /pages/responsible-business`.
  - **Accept:** pro_bono is absent from every default listing and present with `category=pro_bono`; the article CTA resolves from externalUrl or document; the video CTA resolves from videoUrl.
- [x] **D.7 Careers empty state and legal pages.** Add `jobsSection.emptyState`, the `legalPages` collection, `GET /legal/:key`, and the admin GET/PUT.
  - **Accept:** careers returns the empty state when no jobs are open; an unknown legal key returns 404.
- [x] **D.8 Media documents.** Only if 5.4 isn't done yet: fold PDF support into 5.4's spec (kind filter, 20 MB, magic bytes). Otherwise, add it now.
  - **Accept:** an uploaded PDF works as the profile download and as an insight document; a fake PDF returns 415; an in-use document can't be deleted.
- [x] **D.9 Reseed and review.** Reseed; confirm every `/pages/:key` fixture round-trip passes; run the api-reviewer on Phase D and fix its blockers.

### Phase 5 (continued)

5.3 and 5.4 were built before the design update and are reopened by it: both must now work with the updated page schemas (ten page keys, `images` arrays, the new sections) and with PDF documents in the media library. Re-verify them against the criteria below once Phase D is done.

- [x] **5.3 Pages + settings: GET (editable shape), PUT (replace) and PATCH (section-level merge)**, validated against the per-key schemas after merge, with `revision` + `If-Match` optimistic locking. _(Built before Phase D; reopened to re-verify against the v2 page schemas.)_
  - **Accept:** PATCHing `hero` leaves every other section byte-identical; an invalid merged result returns 400 with the section path; a stale revision returns 409; a round-trip GET → PUT succeeds for all 10 page keys (including `recognition` and `responsible-business`), for settings, and for both legal pages.
- [x] **5.4 Media library:** upload, list/search, get with `usedBy`, PATCH metadata, **replace file in place**, and delete (blocked when in use). Includes `services/media.service.ts#findUsages` over the `constants/media-refs.ts` registry, the local driver's sharp-generated sizes, and the Cloudinary driver. Follow "Media lifecycle" in ARCHITECTURE.md. _(Built before Phase D; reopened for PDF documents.)_
  - **Accept:** an SVG or a renamed .exe is rejected (415); a missing alt returns 400; replacing a file keeps the ID, changes the URL, deletes the old stored file and invalidates the tags of every entity using it; deleting an in-use image returns 409 listing `usedBy`; a test fails if a model has a Media ref field that isn't in the registry. **Documents:** a PDF uploads as `kind: document` (≤ 20 MB, `%PDF` magic bytes, `title` required, no `sizes`); the library filters by `kind`; `usedBy` and the delete guard see media ids held in arrays and in document fields.
- [x] **5.5 HTML sanitisation on write:** an allow-list of tags suitable for legal articles (p, h2–h4, ul/ol/li, a[href], strong, em, blockquote, table basics).
- [x] **5.6 Invalidation + revalidation webhook** on every write.
  - **Accept:** updating a practice area clears the `site`, `page:home` and `page:practice-areas` caches, and the webhook adapter is called with the correct tags.

## Phase 6: Forms and submissions

- [x] **6.1 Spec first** for the admin submission endpoints (the public form POSTs were already specced in 0.2).
- [x] **6.2 Enquiries + messages:** validation, honeypot, Turnstile, rate limit, reference generation, ipHash (SHA-256 with a salt), acknowledgement + notification emails, TTL index.
- [x] **6.3 Applications:** multipart via multer (memory storage, 5 MB), PDF/DOCX magic-byte check, virus scan adapter, private storage, and emails.
- [x] **6.4 Admin submissions endpoints:** list/detail/status update, a signed CV URL (5 min), and audit entries on every detail view and CV access.
- [x] **6.5 Retention job:** a daily job deleting CV files whose application has been TTL-deleted (orphan sweep).
  - **Accept (phase):** tests cover a bot (honeypot) getting 201 with nothing stored; an infected file getting 422; a CV URL for the HR role but 403 for editor; and PII absent from logs (assert on captured logger output).

## Phase 7: Hardening and deployment

- [x] **7.1 Security review:** run the `api-reviewer` agent across `src/`, fix its findings, and run `npm audit`.
- [x] **7.2 Multi-stage Dockerfile (build with tsc, run `dist/`) + `.dockerignore` + GitHub Actions CI running `npm run check` and `npm run build`.**
- [x] **7.3 Sentry integration (optional via env) + graceful shutdown test.**
- [x] **7.4 `docs/RUNBOOK.md`:** deploy, rotate secrets, restore backup, create admin, rerun revalidation.
- [x] **7.5 Launch content loader:** `scripts/load-launch-content.ts` loads the text from `fixtures/seed/*` into an **empty** production database (with no placeholder images, and image fields left empty) so the firm doesn't retype copy. It requires a `--confirm` flag and refuses to run if any content already exists. Everything is created as `draft`, so the firm reviews each item, uploads images through the admin UI, and publishes.
- [x] **7.6 Final contract audit:** every path in the spec has at least one passing contract test (`/contract-check`).

## Post-launch

- [x] **8.1 Insight gallery and video media (ADR-072, ADR-073).** The media library takes MP4 video (Cloudinary `video` resources, first-frame poster), insights gain an ordered `gallery` of images and videos, and an admin can set an insight's `publishedAt`, audited.
  - **Accept:** an MP4 uploads with alt text and a poster, and a QuickTime file is a 415; a gallery returns its photos and videos in order on the public detail, and a PDF in it is a 400; an admin-set date survives publishing and is audited, an editor may send it back unchanged but changing it is a 403.

## Admin dashboard (ADR-074)

The frontend team is building the admin dashboard from two clickable designs: part 1 (pages and content) https://claude.ai/artifact/PhobYTfVUs2zUVWxd86sgW and part 2 (inbox, shared blocks, users, settings) https://claude.ai/artifact/9Wrb5qzrcGBtcv5bhKmFEk. Phases A0–A7 make the API do everything they show. Integrations and the designs' "Extra features" (Microsoft 365 and Teams, SPAACO AI, newsletter sending, analytics, practice-management, SMS/WhatsApp, SSO, event RSVPs, content calendar, accessibility check, AI summaries) are deferred. Each phase's spec is written and handed to the frontend before it is built. Tasks for A1 onward are detailed when the phase before them closes.

### Phase A0: Foundations

- [x] **A0.1 Drafts, publish and schedule (ADR-075).** One mechanism for everything editable (pages, settings and shared blocks, content items, legal pages): an admin write saves a draft; the live version changes only on publish; publish takes "now" or a time (WAT); "discard draft" drops it. Public reads and the revalidation webhook see only published state; the admin read returns the draft with `hasDraft`, `publishedAt`, `scheduledFor`.
  - **Accept:** saving a draft leaves the public response unchanged; publishing changes it and revalidates; a scheduled publish goes live within a minute of its time; discarding restores the admin view to the live version; a stale revision is still a 409.
- [x] **A0.2 Version history (ADR-076).** Every publish stores a snapshot with who, when and a change note. List, fetch two for compare, restore (as a draft, or restore and publish).
  - **Accept:** three publishes give three versions newest first; restore brings back the old content as a draft and leaves history intact; versions are kept per entity and never shown publicly.
- [x] **A0.3 Trash (ADR-077).** Deleting a content item, a page section or a media file moves it to Trash for 30 days, then a job removes it for good. Restore as draft or live. References are checked on restore.
  - **Accept:** a deleted item disappears from public and admin lists but is listed in Trash with days left; restore brings it back; the purge job removes items older than 30 days and their stored files.
- [x] **A0.4 Section layout (ADR-078).** Each page has an ordered list of its sections with a hidden flag; sections can be moved, hidden, duplicated (where the page allows it) and deleted to Trash. Public page responses carry `layout`, in order, without hidden sections.
  - **Accept:** reordering changes `layout` order publicly after publish; a hidden section is absent publicly but editable; the existing section data is unchanged by layout edits.
- [x] **A0.5 Roles and permissions (ADR-079).** Permission-based access with the design's six roles (Super admin, Comms editor, Reviewer, Author, Intake, HR) and custom roles; a user may be linked to a People profile (an Author edits only their own profile and Insights). Existing users migrate: admin → Super admin, editor → Comms editor, hr → HR, business_dev → Intake. The roles test matrix is regenerated from the permission table.
  - **Accept:** each role can do exactly what the design's permission table ticks; a custom role with chosen permissions works; the migration is idempotent.
- [x] **A0.6 Account security (ADR-080).** Invite by email (link to set a password), password reset (30-minute link; at least 12 characters; not one of the last five; signs out other devices), two-step verification with an authenticator app (required for every admin account), 10 one-use backup codes, "trust this device for 30 days", "keep me signed in for 30 days", change role with a note, deactivate (sign out everywhere, reassign drafts, keep published work credited), reset another user's password, and a per-user activity list.
  - **Accept:** every flow in the designs' Sign in and Users & roles sections works end to end against the API; tokens and codes are single-use and expire; every security event is audit-logged.
- [x] **A0.7 Notifications (ADR-081).** In-admin bell and email, per user preferences (new bookings for my office, posts waiting for my review, mentions in comments, failed uploads), and routing by office for bookings and messages from Site settings.
  - **Accept:** each event reaches the users configured for it, by the channels chosen; the bell lists unread items and marks them read.
- [x] **A0.8 Admin search, link picker and redirects (ADR-082, ADR-083).** One admin search across people, page sections, posts, practice areas and (later) bookings. A link-target search for the link picker (pages, page sections, practice areas, people, recent posts) that flags live-but-empty pages. Redirects: CRUD, 301/302, hit counts for the last 30 days, a public resolve endpoint for the frontend, and redirects created automatically when something is renamed, archived or unpublished.
  - **Accept:** renaming a slug creates a 301 from the old path; the resolve endpoint returns the target and counts the hit; admin search finds a person by any part of their name.

### Phase A1: Pages and shared blocks

Home (per-slide text and buttons, carousel settings, event feature with show/hide dates, picked badges, tabs and people, latest-or-pinned publications), About (section names drive the About menu), Practice Areas (8-section template, key contacts synced with profiles, rename with redirect, duplicate, archive), Our People (groups, order, leaver flow, show on Home, guest authors), Careers (auto-close at 23:59 WAT, no-openings message), Our Offices, system pages (404, unsubscribe, search, newsletter panel, Discuss a Mandate labels), custom pages from the section library and templates, and the shared blocks (top bar, menu with dropdowns, announcement bar, site search, newsletter signup, FAQs shown on chosen pages, closing banner, footer and offices).

- [x] **A1.1 Home (ADR-084).** Per-slide hero text and buttons with show/hide dates, carousel settings, an event card that hides itself after its date, the intro's small label, and picked, ordered badges, practice-area tabs, people and Recent Publications (latest by type and count, or pinned).
  - **Accept:** a hidden or out-of-date slide and a past event card are absent publicly; picked lists come back in the editor's order; a Home page with no picks reads as before.
- [x] **A1.2 About (ADR-085).** Each About section's menu name and "show in menu" switch build the About Us menu in `/site`, in page order and without hidden sections; the Recognition section gains its paragraph.
  - **Accept:** renaming a section's menu entry renames it in the published menu; a hidden or switched-off section is not listed; an About page never edited this way keeps the old menu.
- [x] **A1.3 Practice areas (ADR-086).** Create from the template with only a name; ordered key contacts kept in step with profiles; Core Services icons; pinned Recent Publications; duplicate into a draft; archive with a redirect, restored by publishing.
  - **Accept:** adding a key contact adds the area to their profile and removing one takes it off; a profile that drops the area leaves its key contacts; pinned posts lead Recent Publications; an archived area 404s with its address redirected, and publishing it restores it.

- [x] **A1.4 Our People (ADR-087).** Directory groups renamed and ordered, card options, profile recognition quotes and publications (publisher or link, year, PDF), the leaver flow, and guest authors linkable to a profile.
  - **Accept:** the public People page follows the firm's groups; marking a leaver hides them, handles their posts as chosen, clears their slots and redirects; linking a guest moves their posts.

- [x] **A1.5 Careers (ADR-088).** Roles as the design's form makes them (requirements, apply by email or form link, closing on its own at 23:59 WAT), the no-openings HR email, and revalidation when a role closes itself.
  - **Accept:** a role past its closing date reads as closed in the admin and leaves the public list at 23:59 WAT; the no-openings state carries the HR email.

- [x] **A1.6 Our Offices and other pages (ADR-101, ADR-103).** Our Offices' display options and general contacts from a settings contact directory; the 404, unsubscribe, search results and Discuss a Mandate texts; custom pages from the section library with templates, menu placement and unpublish with a redirect choice; library sections on any page.
  - **Accept:** a custom page in a dropdown appears last under its menu item while live and leaves the menu when unpublished, its address redirecting as chosen; a reserved address is refused; a section added after the Careers hero is served with its place.

- [x] **A1.7 Shared blocks (ADR-102).** An editable header menu (ordered items, automatic or own dropdown links, the Discuss a Mandate button), an announcement bar with dates, colour and close, the newsletter success message, and FAQs shown on chosen pages. Top bar, closing banner and footer were already settings.
  - **Accept:** a saved menu replaces the built-in one in `/site`; the bar shows only inside its dates; an FAQ's pages come back on it publicly; with no menu saved, `/site` reads as before.

### Phase A2: Legal pages

- [x] **A2 Legal pages (ADR-089, ADR-090).** Numbered sections, sub-clauses, bullets, tables and glossary with automatic renumbering and cross-references; approval (send, approve, send back); versions with approver, compare and PDF download; new legal pages from the template; footer links; hidden from search engines. PDF download deferred; compare is two version reads; footer links are the settings' `legalLinks`.

### Phase A3: Insights editorial

Nine post types; categories as an editable list; review workflow with inline comments, resubmit with changes highlighted, approve and schedule; bulk re-tag and unpublish; unpublish options; featured carousel; listing settings; share and search settings; duplicate warning.

- [x] **A3.1 Post types and share settings (ADR-091).** Nine post types with their own fields (event details, linked profile, newsletter issue, external publication with publisher and PDF permission, linked post), and search and share settings per post.
  - **Accept:** an event's type sets its format and the public post reads as past after its date, hiding registration when chosen; an external publication offers its PDF only when allowed.
- [x] **A3.2 Categories as an editable list (ADR-092).** Add, rename, describe, show in the menu, reorder and remove categories; posts keep their keys; an idempotent migration stores the built-in six.
  - **Accept:** a new category appears last in the Insights & News menu and posts can use it; a rename shows on every card; a category in use cannot be removed.
- [x] **A3.3 Review workflow (ADR-093).** Submit to a reviewer with a note, comments on quoted text, send back with a message, resolve, resubmit with the reviewed version kept for comparison, approve and publish now or schedule; reviewer and author are notified.
  - **Accept:** a post runs submit → comment → send back → resolve → resubmit → approve with a schedule, notifying the reviewer and the author; a reviewer must hold `approve_insights`.
- [x] **A3.4 Bulk actions, unpublish options, featured, listing and duplicates (ADR-094).** Re-tag, change category or unpublish many posts; unpublish with a redirect and removal from the carousel, Home and profiles; a featured carousel picked or latest three; listing page size and filters; a duplicate-title warning.
  - **Accept:** a bulk re-tag reaches every live post and refuses a fifth practice area; an unpublished post's address redirects and it leaves the carousel; the public Insights page follows the picked posts and listing settings; a near-copy of a live post is flagged with why.

### Phase A4: Media library

Folders, tags, bulk upload with an unsupported-files list, SVG (sanitised) and the design's size limits, Trash, nightly unused-files and broken-links reports, and fixing a broken link with a library file plus a redirect.

- [x] **A4.1 Folders, tags, bulk upload, SVG and size limits (ADR-096).** Folders with counts, tags and filters, bulk upload with a result per file (HEIC listed), sanitised SVG, images 20 MB and PDFs 50 MB. Folder rename/move/delete deferred.
- [x] **A4.2 Broken and unused report (ADR-097).** Nightly broken-links check (`/wp-content/` and dead outside links), live unused-files list, bulk Move to Trash, and fixing a link everywhere with a library file or page plus an optional redirect. "Remove the link" deferred.

### Phase A5: Responsible Business

Stories as their own pages with ten sections (header, write-up with pull quotes, gallery, videos by upload or social link, links, partners, impact figures with page totals, people involved, downloads, sharing), causes, partners, pro bono highlights, featured story, and moving the pro bono insights across.

- [x] **A5.1 Stories, causes, partners and pro bono highlights (ADR-121, ADR-122).** Four content collections with the ten story sections, public `GET /stories` and `/stories/{slug}`, Community on profiles, and the client-name check. "Email me when it is live" not built.
- [x] **A5.2 Landing and featured story (ADR-123).** Intro, impact totals from the stories, causes, featured story (also on Home), pro bono, partners and Partner with us on `GET /pages/responsible-business`.
- [x] **A5.3 Tagging and moving from Insights (ADR-124).** Tag stories with a cause or partner, the move list and move with a redirect, and `npm run db:move-csr-insights` (deploy step).

### Phase A6: Inbox and site settings

Messages (reply from the admin, forward to an office, statuses), subscribers (filters, export, removal with a fingerprint, logged requests), and Site settings (general, search defaults, notifications by office, contact email directory, privacy tool to find, export or erase one person's data, retention, backup and export).

- [x] **A6.1 Messages: statuses, reply and forward (ADR-141).** M1's statuses, search and new count; reply by email kept on the message; forward to an office with a note, optionally telling the sender.
  - **Accept:** a reply is kept only if it was sent; the office's forward email carries no personal data.
- [x] **A6.2 Subscribers: status, filters, export and removal (ADR-142).** N1's tabs and counts, the export by who, removal with a one-way fingerprint and a logged privacy request.
  - **Accept:** a removed address is never added back; nothing in the log names the person.
- [x] **A6.3 Site settings: general, privacy tool, retention, content export (ADR-143, ADR-144).** Logo, favicon, share image and search defaults; find, export or erase one person's data; retention periods applied daily; download all content; the integrations list.
  - **Accept:** an erasure leaves no personal data, keeps the booking as "Erased client" and logs a note with counts only; engaged bookings outlive retention.

### Phase A7: Bookings

Discuss a Mandate as real scheduling: bookable lawyers from Our People, weekly hours, time off, public holidays, meeting rules, a public free-slots API, the pipeline (new, confirmed, met, engaged, declined, cancelled, on hold), reschedule, reassign, a manual conflict flag, notes, editable emails with placeholders and reminders, and calendar views. Calendar sync, Teams links and the practice-management conflict search wait for the integrations phase.

- [x] **A7.1 Lawyers, hours, time off, meeting rules and free slots (ADR-111).** Bookable lawyers from Our People with weekly hours, office and meeting modes; time off listing the bookings it affects; public holidays; meeting length, gap, horizon and earliest booking; public `GET /bookings/lawyers` and `GET /bookings/slots`.
  - **Accept:** slots follow the hours, skip holidays and time off, keep the gap around booked meetings and respect the earliest day and horizon, in Lagos time.
- [x] **A7.2 Booking and the inbox (ADR-112).** `POST /bookings` with the enquiry's captcha, consent and rate limit; the pipeline (new, confirmed, met, engaged, declined, cancelled, on hold) with notes, history, reschedule, reassign, list, calendar range and CSV export.
  - **Accept:** two clients racing for one slot get one booking and one 409; a move the pipeline does not allow is a 409; rescheduling or reassigning only lands on a free slot.
- [x] **A7.3 Booking emails and reminders (ADR-113).** Editable templates with placeholders (received, confirmed, lawyer, reminder), an `.ics` on confirmation and moves, and the day-before reminder job. Teams links, calendar sync and SMS deferred.
  - **Accept:** the lawyer's email carries no client details; the reminder goes once, from 09:00 Lagos the day before.
