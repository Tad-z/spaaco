# Admin dashboard build: working context

The one place to start for phases A0–A7 (ROADMAP "Admin dashboard", ADR-074). Read this instead of re-deriving context in chat.

## Status (update when a phase lands)

| Phase                                                                                                                        | State                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A0 Foundations (drafts, versions, trash, layout, permissions, account security, notifications, search/link picker/redirects) | **Done**, on main at `ce15f20`. Full check green on main (2026-12-10). Phase docs written. |
| A1 Pages and shared blocks                                                                                                   | **Done** (ADR-084–088, 101–103)                                                            |
| A2 Legal pages                                                                                                               | **Done** (ADR-089–090)                                                                     |
| A3 Insights editorial                                                                                                        | **Done** (ADR-091–094)                                                                     |
| A4 Media library                                                                                                             | **Done** (ADR-096–097)                                                                     |
| A5 Responsible Business                                                                                                      | **Done** (ADR-121–124)                                                                     |
| A6 Inbox and site settings                                                                                                   | **Done** (ADR-141–144)                                                                     |
| A7 Bookings                                                                                                                  | **Done** (ADR-111–113)                                                                     |

**Deferred (ADR-074):** Microsoft 365 / Teams, SPAACO AI chat, newsletter sending, analytics/view counts, practice-management conflict search, SMS/WhatsApp, SSO, event RSVPs, content calendar, accessibility check, AI summaries.

**Open questions for the user:**

- The design's permission table gives Comms editor the `careers` permission, so it can now read applications and CVs (the old editor could not). Keep, or restrict applications to HR?
- Practice-area key contacts (ADR-086): removing an area from a profile removes them as a key contact, but adding an area does not make them one. Want the reverse too?
- Careers "Apply by: Link to a form" (ADR-088) is an external form link (`applyUrl`). Or should it mean the site's own application form?

## Rule: follow the design strictly (user, 2026-12-10)

Build exactly what the screens show: add nothing, drop nothing, no over-engineering. If a screen item is heavy for its value, tell the user (they ask the designer) instead of skipping it. A design audit on 2026-12-10 found extras and gaps; the `design-fixes` lane removes the extras and adds the gaps.

**Waiting on the designer** (leave as built until the user reports back):

- Heavy: nightly external link checking (D3–D4); review comments anchored to quoted text (I2–I4); duplicate-post warning (I14); nine post types and reading PDFs (I1, I6, I13); leaver byline rewriting and guest-author post moves (O6, O9); key contacts synced both ways (P3); legal self-renumbering cross-references, separate legal approval and version PDF download (L2, L1, L4); sign-in location (U2); Post to LinkedIn (I12).
- Bookings (A7): conflict check and practice-management system (B2, B5, B6); Teams/Zoom links and calendar sync (B2, B3, B8, K9, Z3); SMS/WhatsApp reminders (Z3); drafts and scheduling for email templates (K9, built as save-at-once); public holidays "already blocked" (K6) but no screen edits them, so which dates and whether to add a screen; no screen to edit or remove time off (K6); reassign only to lawyers free at that exact time.
- Two-step verification: **the user chose optional** (U4, ADR-095, 2026-12-10): password-only sign-in until a person turns it on. Don't make it required again unless the user says so.
- Contradictions: Home badges by hand (H6, as built) or newest first (A9); T2's "old links show a 404" banner vs automatic redirects (P6); "Show backup codes" can only be "New backup codes" (hashed); the SMS tick box (T1-3; SMS deferred); the announcement bar's own dates vs its Schedule button (K10).

## The design

Two claude.ai design artifacts: part 1 (pages and content) and part 2 (inbox, shared blocks, users, settings). The links are in ROADMAP. Their screens are copied locally (gitignored):

- `database-extract/admin-design/canvas-summary.txt`: every flow and screen title, grouped by page.
- `database-extract/admin-design/digest-A-condensed.txt` and `digest-B.txt`: screen text, one block per flow. **Read these first**; they are cheap.
- `database-extract/admin-design/{A,B}/project/<FLOW>-<n>-<name>.dc.html`: the raw screens, for detail (strip tags).

Flow codes: H Home, A About, P Practice areas, O Our People, I Insights, C Careers, S Responsible Business, F Our Offices, L Legal, X Other pages (part 1); B Bookings, M Messages, Q AI chats, N Subscribers, D Media, K Shared blocks, U Users, T Site settings, E Across every page, Z Extra features (part 2).

## Rules for every task

1. **Don't over-engineer.** Build only what a design screen uses. Reuse A0 instead of new frameworks. Keep ADRs short. Tests are the CLAUDE.md minimum (happy path with a contract assertion, one 400, a 404 where it applies) plus genuinely distinct logic. Anything not on a screen is deferred and noted in the ADR.
2. **Reuse A0:**
   - Drafts/publish/schedule: `draft.service.ts`, `content-draft.service.ts`, `singleton.service.ts`. Pages, settings and live items stage edits automatically.
   - Versions and trash come for free on publish and delete.
   - Section `layout`: `constants/page-sections.ts`.
   - Permissions: `middlewares/require-permission.middleware.ts`.
   - `notify()`: `notification.service.ts`.
   - Redirects: `redirect.service.ts`; renaming a slug already redirects.
3. **Contract first:**
   - Edit `openapi/openapi.yaml`. The 9 content collections' admin paths and schemas are generated from `scripts/generate-admin-content-spec.ts`: change the hand-written `<Name>Admin` schema or the generator, then run `npm run spec:gen`.
   - Then `npx prettier --write openapi/openapi.yaml fixtures/responses`, `npm run spec:lint`, `npm run types:gen`.
   - Public responses may only **gain** fields (ADR-074); admin shapes may change.
4. **Guard every new admin route:**
   - Singletons and most routes use `requirePermission(...)`: edit = `edit_pages`, publish/discard/schedule = `publish_pages`, media = `media_library`, inbox = `bookings_messages`, applications = `careers`, users/settings admin = `users_roles_settings`.
   - Content routes use `requireContentPermission(action)`. Per-user routes use `allowSignedIn()`.
   - Add every new route to the MATRIX in `tests/integration/admin/roles.test.ts` and register new routers in `tests/support/routes.ts`.
5. **Media fields** must be registered in `src/constants/media-refs.ts` (a test enforces it).
6. **Checks while working:** only the touched tests, plus `npx eslint src tests scripts` and `npm run typecheck`.
   - Before the final commit: `npm run docs:bundle` (docs.test needs it), `npm test`, `npx prettier --check src tests scripts openapi fixtures docs`, `npm run spec:lint`, `npm run types:check`.
   - **Do not run `npm run lint`:** an untracked editor file in `.github/modernize` breaks it.
7. **Pitfalls:**
   - No CRLF: use the Edit tool, or Python with `newline=''`; run Prettier before committing.
   - Tests that edit a live page or item must call `…/publish` before reading the public side.
   - `createTestUser` makes 2FA-enrolled users; the default role is `super_admin`.
   - Settings fixtures need the `notifications` section.
8. **Per task:** one Conventional Commit ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, the next free ADR number, the ROADMAP box ticked. API.md, FRONTEND_GUIDE, PROGRESS and RUNBOOK are updated **once per phase** by the lead. Never push.

## Running parallel lanes (lead)

```bash
cd /c/Users/user/Documents/spaaco
git worktree add -b <branch> C:/Users/user/Documents/spaaco-wt/<lane> <main-sha>
cmd //c mklink //J "C:\Users\user\Documents\spaaco-wt\<lane>\node_modules" "C:\Users\user\Documents\spaaco\node_modules"
```

- Launch general-purpose agents **without** `isolation: worktree` (it fails on this machine's drive-letter case).
- Each agent works only in its folder, never runs `npm install`, rebases onto main when done, and reports.
- The lead fast-forwards main and re-runs the full check.
- Max 2–3 lanes at once; more hits the usage limit.
- When a lane stops on a limit or network error, resume it with SendMessage; its work is saved in the worktree.

## Phase specs

Each bullet is roughly one task. Codes refer to the design flows.

### A1 Pages and shared blocks

- **A1.1 Home** (H1–H14): hero slides become objects `{ image, alt, headline, paragraph, primaryButton, secondaryButton (label, link, style solid|outline), hidden, showFrom, hideAfter }`. Keep the old `hero.title/subtitle` publicly too (add fields only). Carousel settings: autoplay, interval, pause on hover, arrows, dots. Event feature: `{ flyer, label, title, caption, link, buttonText, hideAfter }`, auto-hidden after the date. Recognition badges picked and ordered. Practice-area tabs picked. Our People section: four people picked and ordered. "Why choose us" points. Recent publications: `mode latest|pick`, count, types, pinned. FAQs from the shared list.
- **A1.2 About** (A1–A9): hero, story (quote person, paragraphs, firm-profile PDF), stats, Mission/Vision/Values items, principles, recognition bodies. Each section has a `menuName` and `showInMenu`, and the About dropdown is built from them.
- **A1.3 Practice areas** (P1–P8): create from the 8-section template (name/slug, key contacts, card, then a draft page); key contacts kept in sync with people's practice areas; core services with an icon; approach; industries; publications (auto plus pinned); card and SEO settings. Rename makes a redirect (already done). Duplicate makes a draft copy. Archive takes the page off the site with a redirect target and hides the tag. Landing grid order and Home tabs.
- **A1.4 Our People** (O1–O9, E1): directory groups (rename, order), order within a group, card options. Profile sections: header (role label, group, portrait crop 4:5), practice and contact, bio, recognition quotes (quote, source, year), education, memberships, publications (title, publisher or link, year, optional PDF). Leaver: hide, choose what happens to their posts (keep name, move to someone, credit the firm), remove key-contact and Home slots, redirect. Show on Home replacing someone. Guest authors as a list, later linkable to a profile (moves their posts).
- **A1.5 Careers** (C1–C5): roles `{ title, office, practiceArea, type, description, requirements, closingDate, autoClose, applyBy email|form, cvEmail, subject }`. Auto-close at 23:59 WAT (computed at read, plus revalidation). No-openings message, HR email, button label. Hero.
- **A1.6 Our Offices and other pages** (F1, X1–X4): Our Offices page (header, office display options, general contacts from a settings contact directory). System pages' text: 404 with suggested links, unsubscribe, search results, newsletter panel, Discuss a Mandate labels. Custom pages: name, slug, template (blank|landing|legal), menu placement, `sections` from the section library (hero, text, image+text, event details, agenda, speakers, gallery, video, FAQs, CTA, logos, form-placeholder), unpublish with a redirect choice.
- **A1.7 Shared blocks** (K1–K4, K10): top bar (phone, email, socials); header menu items with dropdowns, order, links (link picker); announcement bar (text, link, start/end, colour, dismissible); site search texts; newsletter signup texts; FAQs with `showOn` pages and order; closing banner; footer (offices order, quick links, practice areas shown, legal links, copyright). Most already live in settings; restructure only where the design needs it.

### A2 Legal pages (L1–L5, T3)

Sections as structured data (heading; paragraphs, bullets or sub-clauses; glossary table) with automatic numbering, so the contents list and cross-references follow. Approval: send to an approver with a note; approve or send back. It goes live only when approved, and "last updated" is set on publish. Versions record the approver (A0 versions plus `approvedBy`); compare; download a version as PDF (simple HTML-to-PDF or defer). New legal page from the template (cookie policy), footer link, noindex.

### A3 Insights editorial (I1–I15, Z4)

- Post types: article, announcement (linked profile card), regulatory update, event (date, time, venue, registration link, auto "past"), photo gallery (uses `gallery`), newsletter issue (PDF), external publication (publisher, link, PDF allowed flag, authors → their profile publications), video (YouTube/Vimeo URL), essay entry.
- Categories as a collection (name, description, menu flag, order), migrated from the enum.
- Review: submit to a reviewer with a note → in review; comments anchored to quoted text; send back; resolve; resubmit; approve, then publish now or schedule (`notify` reviewer and author).
- Bulk actions: re-tag practice areas, change category, unpublish.
- Unpublish options: redirect, remove from Home/featured.
- Featured: pick or latest 3. Listing settings: page size, practice-area filter on/off.
- Share and search settings: share image, title, description. Duplicate-title warning.

### A4 Media library (D1–D4)

Folders and tags; bulk upload with per-file results (unsupported files such as HEIC are listed); SVG allowed but sanitised; the design's size limits (images 20 MB, PDF 50 MB). Trash is already done. A nightly report of unused files and broken links (`/wp-content/` and dead external links found in content). Fix a broken link by pointing it at a library file and adding a redirect.

### A5 Responsible Business (S1–S12)

- Stories collection with 10 sections: header (title, dates, location, cover, summary), write-up with pull quotes, gallery (captions, cover = first), videos (upload or YouTube/Instagram/LinkedIn/Facebook link, poster, caption), links, partners, impact figures (labels from impact measures; page totals), people involved (shown on their profiles), downloads, sharing.
- Causes (icon, description) and partners (logo, website, description) collections.
- Pro bono highlights (no client names).
- Featured story, also on Home. Move pro bono insights into stories. Schedule.
- Public `/responsible-business` landing and story detail.
- The existing Lagos Food Bank draft insight moves to a story.

### A6 Inbox and site settings (M1–M2, N1–N2, T1–T5)

- **Messages:** statuses new, replied, forwarded, handled. Reply by email from the admin, kept on the message. Forward to an office with a note, optionally telling the sender.
- **Subscribers:** filters, CSV/Excel export, removal that keeps a one-way hash so they aren't re-added, logged as a data request.
- **Settings:** general (site name, logo, favicon, default share image), search defaults, contact email directory, legal pages link.
- **Privacy tool:** find by email or phone across bookings, messages, subscribers, consent log and chats; export a zip; erase with a no-PII note kept; retention settings.
- Export of all content.

### A7 Bookings (B1–B8, K6–K9, Z3)

- Bookable lawyers from Our People, with weekly hours, office, and meeting mode (Teams or in person).
- Time off (leave, court, other), with the bookings it affects flagged. Public holidays.
- Meeting rules: length, gap, horizon, earliest booking.
- Public free-slots API and booking creation (the Discuss a Mandate steps: info, staff, time).
- Statuses: new → confirmed → met → engaged | declined; cancelled; on hold (manual conflict flag with a note).
- Reschedule to a free slot; reassign to a free lawyer; internal notes; history.
- Emails: received, confirmed, lawyer new booking, reminder the day before. Editable templates with placeholders, plus an `.ics` attachment.
- Calendar views: bookings in a date range by lawyer. CSV export.
- Teams links and calendar sync are deferred. Notifications go through `notify()` routing by office.

## Designer answers (2026-12-15 and 2026-12-22): round 4

These settle every open design question and override the screens where they differ.

- **Roles:** four roles: IT manager (`super_admin`), Business development (`business_dev`, the old comms editor: edits and publishes all content, plus messages and subscribers), HR (`hr`: jobs, and edits and publishes the Careers page only), COO (`coo`: starts like Business development). Author, Reviewer and Intake go. The IT manager picks which pages (permissions) each person can use. Site settings are IT manager only.
- **Insights:** no review flow (content is reviewed offline). Topics alongside practice areas, with an Untagged filter. PDF button "Read the full article (PDF)", at the top. Duplicate warning matches the title only. Keep all nine post types.
- **Activity log:** `GET /admin/activity`; content lists changed fields and links to the version comparison; settings, users and roles store old and new values. No edits or deletes.
- **Bookings:** removed entirely. The client sends a request (the mandate enquiry), it goes to email, lawyers book in their own calendars.
- **Careers:** CV upload and Applications removed; applicants email HR.
- **Legal:** publishing is publishing (no approval); cross-references edited by hand; no version PDF.
- **Leaver:** keep their name on old posts, credited to the firm, not linked to a profile. Key contacts set on the practice area only.
- **Removed:** sign-in location, Post to LinkedIn, "Email me when it is live", the pro bono client-name check, integrations and backup status (hidden until set up), the separate announcement Schedule step (its own dates only).
- **Kept as built:** email templates save-at-once, CSR keyword suggestions, one shared "since last export" marker, the content export as one JSON backup file, library sections only duplicate.
- **Changed:** Home badges by hand, About awards newest first. Story cover is its own image, defaulting to the first gallery photo. Unsubscribed people: fingerprint only, N1 shows a count. Personal-data exports are CSV. Broken-link report: our own links and unused files only (and stop flagging other sites' `/wp-content/`). Privacy tool includes enquiries.
- **Waiting:** the full old `wp-content/uploads` backup (firm/TLS), then upload, fix links and add redirects for the 220 dead PDF links. Part 2 of the 2026-12-22 PDF (temporary passwords, mustChangePassword, new sign-in) waits for the user.

## State (2026-12-22)

Every phase A0–A7 is on main, plus the design fixes (ADR-131–137), optional two-step (ADR-095) and round 4 (ADR-145–161, the designer's answers above). Remaining: the old WordPress PDFs once the firm sends the full `wp-content/uploads` backup. Frontend docs: `docs/FRONTEND_GUIDE.md` §9 is partly older than the design fixes; `/docs` (the spec) is the truth.

More for the designer (A5/A6): "Email me when it is live" on scheduling (S12); name check is a heuristic (S10); CSR candidates by keywords (S11); cover vs first photo (S1/S2); duplicating fixed sections (E4-1); unsubscribed emails "fingerprint only" (T5) vs listed (N1, as built); Excel and zip exports (N1, T5; CSV and JSON built); integrations connect flows and backup status (T1, T4); enquiries included in the privacy tool though T5 doesn't list them; job applications not included.

## Lane plan from here

- **Round 1:** A1.1–A1.3 (lane 1), A1.4–A1.5 (lane 2), A2 (lane 3).
- **Round 2:** A1.6–A1.7 (lane 1), A3 (lane 2), A4 (lane 3).
- **Round 3:** A5 (lane 1), A6 (lane 2), then A7.
- After each round: merge, full check, phase docs, update the status table above.
