# Frontend Guide

Everything you need to build the SPA Ajibade & Co. website against this backend.

Written for the team building the public site and the admin dashboard. No prior knowledge of this codebase is assumed.

**Live API:** `https://spaaco-m9cs.onrender.com/api/v1`
**Browsable reference:** https://spaaco-m9cs.onrender.com/docs

This guide explains how to use the API. The `/docs` page lists every endpoint with real sample payloads. Use this to understand the shape of things; use `/docs` to look up a field.

---

## 1. The one idea

Almost every word and picture on the website comes from this API. Nothing is hard-coded in your app. The firm edits the content through the admin dashboard, and the public site reads it back.

So your job is roughly: fetch the content for the page, render it, and send the three forms back.

---

## 2. What every answer looks like

Every successful response wraps its payload in `data`:

```json
{ "data": { "slug": "tax", "title": "Tax" } }
```

Lists add a `meta` block with the paging information:

```json
{
  "data": [ ... ],
  "meta": { "page": 1, "pageSize": 9, "total": 34, "totalPages": 4 }
}
```

Errors always look like this, whatever went wrong:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [{ "path": "email", "message": "Required" }]
  }
}
```

`details` is only there for validation failures, and it tells you exactly which field the user needs to fix. You can drive your form error messages straight off it.

**Status codes you will actually see:**

| Code | What it means                                            |
| ---- | -------------------------------------------------------- |
| 200  | Fine                                                     |
| 201  | Your form submission was saved                           |
| 400  | Something in the request was wrong — read `details`      |
| 401  | Not signed in, or the token expired (admin only)         |
| 403  | Signed in, but this role is not allowed to do that       |
| 404  | No such thing, or it is not published yet                |
| 409  | Someone else saved first — see the admin section         |
| 428  | You forgot the `If-Match` header — see the admin section |
| 429  | Too many requests, slow down                             |

---

## 3. Building a page: usually one request

The site's pages each come from a single request, with everything already assembled — the page's own copy plus the attorneys, practice areas, awards and articles it displays. You do not need to stitch several calls together.

```
GET /api/v1/pages/home
```

The ten keys are:

`home` · `about` · `practice-areas` · `people` · `insights` · `careers` · `faq` · `offices` · `recognition` · `responsible-business`

For example, `/pages/home` comes back with the hero carousel, the "A Firm Built On Integrity" block, the video with its caption, the Recognition band and its award badges, the featured practice areas, the leadership trio (with the back of each card), the latest articles, and the SEO fields — all in one object.

Two keys are different: `recognition` only holds the labels every directory's award page shares (you render those pages from `/recognitions/{slug}`, which already includes them), and `responsible-business` is the CSR page's title, carousel and back link — its grid is `/insights?category=pro_bono`.

**Heroes are carousels.** Every hero has `images`, an array — three slides on Home, one elsewhere. Only the picture changes between slides; the title, subtitle and buttons stay put.

### The header and footer

Everything that appears on every page — firm name, tagline, phone, email, social links, the navigation menu (with the About Us and Insights & News dropdowns), the footer's Quick Links, practice areas, offices with their contact details, the Terms and Privacy links, the newsletter copy, and the contact call-out — comes from one request you make once and reuse:

```
GET /api/v1/site
```

Fetch it once, cache it, and render your shell from it.

**So the minimum for any page is two requests:** `/site` for the shell, `/pages/{key}` for the content.

---

## 4. When you need a list of your own

Use these when you are building something the page endpoints do not already give you — a paginated directory, a filtered article feed, a sidebar.

```
GET /api/v1/practice-areas
GET /api/v1/people
GET /api/v1/insights
GET /api/v1/offices
GET /api/v1/faqs
GET /api/v1/jobs
GET /api/v1/recognitions
```

`/recognitions` feeds the two-tab component ("Our Achievements" / "Independently Recognized By"): the directories with their wordmarks, and the awards featured on Home.

### Paging

Every list takes `?page=` and `?pageSize=`. The default page size is 9 (that is what the designs show), and the most you can ask for is 50.

### Filtering attorneys

```
GET /api/v1/people?role=partner&practiceArea=tax&page=2
```

The directory has four tabs, and `/pages/people` gives them to you as `roleFilters`: **Management**, **Partners**, **Associates** and **Consultants**. There is no "all" tab, so open on the first one. Pass the tab's `value` as `role`:

| `role`       | Who                                                                |
| ------------ | ------------------------------------------------------------------ |
| `management` | Everyone ticked as management, in the firm's own order (see below) |
| `partner`    | Managing partner, partners and associate partners                  |
| `associate`  | Senior associates, associates and trainee associates               |
| `consultant` | Consultants                                                        |

`role` also takes any single role for an exact match. A person's own `role` is one of: `managing_partner`, `partner`, `executive`, `associate_partner`, `senior_associate`, `associate`, `trainee_associate`, `consultant`. An `executive` is management who isn't a lawyer, such as the Chief Operating Officer; show their `roleLabel` (their job title), and expect them only under Management.

**Management is a checkbox, not a rank.** On the person form it is `featuredInLeadership`; label it "Management". It puts the person in the Home leadership row and the Management tab, both in the person's `order`. Ticking or unticking it is how the firm changes its management.

`practiceArea` takes a practice area's slug — it is the "Sort By" dropdown in the design, which is really a filter, headed "Practice Area". It combines with the role tab. `/pages/people` gives you the options as `practiceAreaFilters`. Every card in the list already carries its back face (`cardBio` and the practice-area chips), so flipping a card needs no request.

Because the tabs are groups, a result's `role` won't always equal the `role` you asked for: Partners returns associate partners, and Management returns whoever the firm has ticked. Render `roleLabel`.

`sort` is `seniority` (the default), `name_asc`, or `name_desc`.

### Filtering articles

```
GET /api/v1/insights?category=articles&practiceArea=tax&sort=oldest
```

Each insight has exactly one category, so it shows in exactly one tab (ADR-069). In the dashboard, make the category picker single-select: the API refuses a second category with a 400.

`category` is one of: `firm_news`, `articles`, `insights`, `regulatory_updates`, `events`, `pro_bono`.

**`pro_bono` is special.** Those are the Responsible Business stories, and they appear only when you ask for `category=pro_bono` — never in "All insights & news", another tab, the featured carousel, Home, or a practice area's or attorney's publications. It is not a tab; `/pages/insights` gives you the real tabs as `categoryFilters`.

`practiceArea` takes a practice area's slug (the "Sort By" dropdown; options in `practiceAreaFilters`), and combines with the category tab. `sort` is `newest` (the default) or `oldest`.

---

## 5. Detail pages

Most things are addressed by their slug, which is the URL-friendly version of the title:

```
GET /api/v1/practice-areas/{slug}
GET /api/v1/people/{slug}
GET /api/v1/insights/{slug}
GET /api/v1/recognitions/{slug}
GET /api/v1/legal/{key}
```

- A **practice area** comes with its hero text and images, overview, core services, approach, industries, the Practice Lead card (with LinkedIn and email), every area for the sidebar (`siblings`), and six recent publications.
- An **attorney** comes with their bio, education, memberships, `practiceAreas` (one list, primary first; head it "Practice Area" or "Practice Areas" by count, with no primary or secondary split), email, Instagram and LinkedIn, and `publications` for the Recent Publications section, which goes under Memberships. Render that list in the order given; it is the firm's own list when the profile has one and otherwise their six latest insights. Each line has `title`, `date` and `label`. Link it to the insight when `insightSlug` is set, and show plain text when it is null.
- An **insight** ends with `cta`: "Read Article" (to the external article or a PDF) or "Watch Video", or `null` when there is nothing to link to. `backLink` says where "Back to…" goes — Responsible Business for a pro bono story, Insights & News for everything else. It also has `gallery`: photos and videos to show with the story, in order, and empty when there are none. Each item is `{ "type": "image", "image": Image }` or `{ "type": "video", "video": { url, posterUrl, alt, width, height, mimeType } }`; play a video's `url` with `posterUrl` (which may be null) as the poster and `alt` as its label. The Lagos Food Bank outreach is now a pro bono insight with its photos and videos in `gallery`, so the Responsible Business grid and story page can come from `/insights?category=pro_bono` and `/insights/{slug}` instead of the copy bundled in the app.
- A **recognition directory** (`/recognitions/iflr-1000`) is the page behind each "View Awards" row on About.
- A **legal page** is `terms` or `privacy`, with an `updatedAt` for a "Last updated" line.

Jobs are the exception — they use an id:

```
GET /api/v1/jobs/{id}
```

Use the slug from the list response to build your links. Slugs are stable; the firm can change a title without the URL breaking.

---

## 6. Search

```
GET /api/v1/search?q=arbitration
```

The search term must be at least 2 characters and at most 100. Results come back grouped by type (practice areas, attorneys, articles), with up to 5 in each group — it is built for a quick drop-down, not a full results page.

Limit: 60 searches a minute from one visitor. Debounce your input.

---

## 7. The three forms

These are the only things the public site sends _to_ the backend.

| Form                       | Where it goes                         |
| -------------------------- | ------------------------------------- |
| Discuss a Mandate          | `POST /api/v1/enquiries`              |
| Contact / message the firm | `POST /api/v1/messages`               |
| Job application            | `POST /api/v1/jobs/{id}/applications` |

A successful submission returns **201** with a reference like `ENQ-2026-0041`. Show it to the person — it is what the firm will quote back to them.

### Enquiries and messages

Send JSON.

**Enquiry fields:**

| Field                | Required | Notes                                      |
| -------------------- | -------- | ------------------------------------------ |
| `fullName`           | yes      | 2–120 characters                           |
| `email`              | yes      |                                            |
| `phone`              | no       | digits, spaces, `+ ( ) -`, 7–20 characters |
| `organization`       | no       | up to 160 characters                       |
| `practiceArea`       | no       | a practice area slug                       |
| `preferredOffice`    | no       | an office id                               |
| `summary`            | yes      | **at least 20 characters**, up to 2000     |
| `consent`            | yes      | must be exactly `true`                     |
| `consentTextVersion` | yes      | see below                                  |
| `turnstileToken`     | yes      | see below                                  |
| `website`            | no       | see below                                  |

**Message fields** are the same idea, but with `subject` (optional, 160 characters) and `message` (required, at least 10 characters) instead of `organization`/`practiceArea`/`preferredOffice`/`summary`.

### Three fields that will trip you up

**`consentTextVersion`** — the firm has to be able to prove what wording someone agreed to. So along with the tick box, send a short label for the exact consent text you displayed, for example `"v1-2026-01"`. Change the label whenever you change the wording. Do not send an empty string.

**`turnstileToken`** — this is required _even though the captcha is currently switched off_. Right now any non-empty string is accepted, so send something like `"disabled"`. When the firm turns Cloudflare Turnstile on, this is where the real token goes and nothing else about your code needs to change. If you leave it out you get a 400.

**`website`** — a trap for spam bots, and the one field you should add to your form and then never let a human touch. Render it as a hidden input that stays empty. A real person never fills it; a bot fills everything. If it arrives with anything in it, the API returns a normal-looking 201 and quietly throws the submission away, so the bot has no way to tell it failed. Do not remove it, and do not put it where a browser's autofill might reach it.

### Job applications

This one is a file upload, so send it as `multipart/form-data`, not JSON.

| Field                | Required | Notes                                                    |
| -------------------- | -------- | -------------------------------------------------------- |
| `cv`                 | yes      | the CV — PDF or DOCX, maximum 5 MB                       |
| `fullName`           | yes      |                                                          |
| `email`              | yes      |                                                          |
| `phone`              | yes      | required here, unlike the other two forms                |
| `coverNote`          | no       | up to 2000 characters                                    |
| `consent`            | yes      | the **string** `"true"` — multipart has no real booleans |
| `consentTextVersion` | yes      | as above                                                 |
| `turnstileToken`     | yes      | as above                                                 |
| `website`            | no       | the same honeypot                                        |

The file field is named `cv` (not `file` — that name belongs to the admin media upload). The API checks the actual contents of the upload rather than trusting the file extension, so a `.pdf` that is really something else is rejected.

Only jobs that are open and past neither their closing date appear in `/jobs`, so a vacancy you can see is a vacancy you can apply to.

### Rate limit

Five submissions per form, per visitor, per ten minutes. If someone hits it they get a 429 — show a calm "please try again shortly" rather than a hard error.

---

## 8. Things that will surprise you

**Images come back empty until the firm uploads them.** A single image field is `null`; a carousel (`hero.images`, `csrBanner.images`, `heroImages`) is an empty array. Build your empty states properly — this is not a bug, and it is a realistic thing to develop against.

**Some buttons have nowhere to go yet.** "View Our Recognitions" on Home comes back with `href: null`, and the careers empty state gives you only the "Send your CV" label. Render them however the design wants a pending button to look; the destinations will arrive as data, not code.

**The newsletter is two small forms, and the chat assistant none.** The footer form posts `{ email, consent: true, consentTextVersion, turnstileToken, website: '' }` to `POST /newsletter/subscriptions` and shows "You're subscribed". An unsubscribe form, wherever the design puts it, posts `{ email }` to `POST /newsletter/unsubscribe` and shows "You've been unsubscribed". Both answers are the same for every address. Nothing is emailed (ADR-067). The chat assistant is not built; do not wire it to anything.

**Unpublished content does not exist as far as you are concerned.** The firm works on things as drafts. A draft attorney is not in the list and their URL returns 404. You will never accidentally show work in progress.

**A 404 is often the honest answer.** If a page or a profile is not there, it is because nothing is published under that slug. Handle it as "not found", not as a failure.

**Some text says `[PENDING FROM FIRM]`.** A handful of FAQ answers, article bodies and About paragraphs are still waiting on copy from the firm. Render them as they are — they are the firm's reminder to themselves.

**Everything is public by default.** No API key, no token, no login for any of the endpoints above. Just fetch them.

**Rate limit on reading:** 300 requests a minute per visitor. You will not hit it in normal use, but do not poll.

---

## 9. The admin dashboard

A private tool for the firm's staff, completely separate from the public site. Every person has their own account (ADR-079, ADR-080).

### Accounts: invitations, not sign-up

There is no public registration. A super admin invites someone from **Users & roles**:

```
POST /api/v1/admin/users
{ "email": "chinelo@spaajibade.com", "name": "Chinelo Okafor", "roles": ["comms_editor"], "person": null }
```

They get an email with a link (7 days, single use) to your dashboard at `ADMIN_DASHBOARD_URL`. Your "accept invitation" screen reads the token from the link, can check it first with `POST /admin/auth/links/check`, and sends `POST /admin/auth/invitations/accept` with the token and their chosen password (at least 12 characters).

"Forgot password" is `POST /admin/auth/password/forgot` with `{ email }`. It always answers 202, whether or not the address exists. The emailed link (30 minutes) leads to your reset screen, which calls `POST /admin/auth/password/reset`. Any new password signs that person out everywhere.

The four original accounts (`admin`, `editor`, `hr`, `business_dev`) still exist and still sign in by **username**. Everyone invited signs in by **email**.

### Signing in is two steps

1. `POST /api/v1/admin/auth/login` with `{ email | username, password, keepSignedIn }`. You get a **challenge**, not a token: `{ step, challengeToken, expiresIn, setup }`.
2. `POST /api/v1/admin/auth/login/verify` with `{ challengeToken, code | backupCode, trustDevice }`. This returns the access token and sets the refresh cookie.

Every account must use an authenticator app. When `step` is `two_factor_setup`, the person has not enrolled yet: show `setup.otpauthUrl` as a QR code and `setup.secret` as "enter this key instead". Their first code enrols them, and the verify response carries ten **backup codes**, shown once only. Five wrong codes burn the challenge, so send them back to the password step.

`trustDevice: true` skips step 2 on that browser for 30 days (an httpOnly cookie; send requests with `credentials: 'include'`). `keepSignedIn: true` makes the session 30 days instead of 12 hours.

Keep the access token (about 15 minutes) in memory, never `localStorage`, and send it as `Authorization: Bearer <accessToken>`. On a 401, call `POST /api/v1/admin/auth/refresh` with `credentials: 'include'` and retry. Refresh tokens are single use: if one is presented twice, the account is signed out everywhere, so queue concurrent requests behind one refresh. Signing out is `POST /api/v1/admin/auth/logout`.

### My account

- `GET` / `PATCH /admin/auth/me`: name and notification email.
- `POST /admin/auth/password`: change password (signs out other sessions).
- `POST /admin/auth/two-factor/setup` then `…/enable`: move to a new phone.
- `POST /admin/auth/two-factor/backup-codes`: a fresh set of ten.
- `GET` / `PUT /admin/me/notification-preferences`: which notifications they get, in the bell and by email.

### Who can do what

Access is by **permission**. The response to `GET /admin/auth/me` lists the person's `permissions`; show or hide screens by those, not by role name. The ten permissions and the six built-in roles follow the design's "Roles and permissions" table:

| Permission             | Covers                                                              |
| ---------------------- | ------------------------------------------------------------------- |
| `edit_pages`           | pages, settings, legal pages and content collections (save drafts)  |
| `publish_pages`        | publish, discard, schedule and unpublish those                      |
| `write_insights`       | write insights (only their own, unless they also hold the next one) |
| `approve_insights`     | publish, unpublish and delete any insight                           |
| `edit_own_profile`     | drafts of the People profile linked to their account                |
| `edit_any_profile`     | every People profile                                                |
| `bookings_messages`    | enquiries, messages, the mailing list                               |
| `careers`              | jobs, applications and CVs                                          |
| `media_library`        | the media library                                                   |
| `users_roles_settings` | users, roles, audit log, notification routing                       |

Built-in roles: `super_admin` (everything), `comms_editor`, `reviewer`, `author`, `intake`, `hr`. Super admins can add custom roles under `/admin/roles`. Managing a user: `GET /admin/users/{id}`, `POST …/role` (with an optional note), `POST …/password-reset`, `POST …/deactivate` (optionally `reassignTo` for their unpublished work), `POST …/reactivate`, `POST …/invite` (resend), `GET …/activity`.

The backend returns 403 regardless, but hide what a person cannot use.

### Editing content

The nine collections all work identically:

```
GET    /api/v1/admin/content/{collection}
POST   /api/v1/admin/content/{collection}
GET    /api/v1/admin/content/{collection}/{id}
PATCH  /api/v1/admin/content/{collection}/{id}
DELETE /api/v1/admin/content/{collection}/{id}
POST   /api/v1/admin/content/{collection}/{id}/publish
POST   /api/v1/admin/content/{collection}/{id}/unpublish
PATCH  /api/v1/admin/content/{collection}/reorder
```

where `{collection}` is one of `practice-areas`, `people`, `insights`, `offices`, `recognition-directories`, `awards`, `industries`, `faqs`, `jobs`.

Build the editor once and it works for all nine. Image lists such as `heroImages` are arrays of media ids.

Add `?status=draft` or `?status=published` to the list to filter, and `?q=` to search within it.

### Two rules for saving

**Every item carries a `revision` number, and you must send it back when you save.** Read the item, note its `revision`, and put it in a header:

```
If-Match: 3
```

If you forget the header you get **428** and nothing is saved. If someone else saved while your form was open you get **409** — the right response is to tell the user "someone else changed this", reload, and let them reapply their edit. This is what stops two people silently overwriting each other.

**An item you read is an item you can send straight back.** The admin `GET` returns exactly the fields the `PATCH` accepts, plus the read-only `id`, `revision`, timestamps, `_expanded` and `draftState`, which you leave out. So load, bind to your form, submit — no reshaping needed.

### Save draft, then publish

This is the "Save draft" and "Publish" pair in every editor of the designs (ADR-075).

- **Saving never changes the live site** once something is live (every page, settings, a published item or legal page). `PUT`/`PATCH` save a draft. The admin `GET` then shows the draft, and `draftState` tells you so: `{ hasDraft, savedAt, savedBy, scheduledFor }`. Use `hasDraft` for "Unsaved changes" chips and the Publish button. A new item is a draft as a whole until its first publish, and is edited in place.
- **Publish:** `POST …/publish` puts the changes live and refreshes the website. Send `{ "at": "2026-12-07T08:00:00+01:00" }` to schedule it instead; it goes live within a minute of that time, and `draftState.scheduledFor` shows when. Publishing with nothing saved is a 409.
- **Discard:** `DELETE …/draft` throws the changes away (the "Discard" button). **Cancel a schedule:** `DELETE …/schedule` keeps the changes but stops them going live by themselves.
- These exist for `/admin/pages/:key`, `/admin/settings`, `/admin/legal/:key` and every `/admin/content/:collection/:id`. `unpublish` still takes an item off the site at once.
- One `revision` covers both: after a draft save, send back the revision the save returned.

### History, Trash and page layout

- **Versions** (ADR-076). Every publish keeps a snapshot. `GET …/versions` lists them (who, when, note); `GET …/versions/{number}` returns one, for a compare view; `POST …/versions/{number}/restore` brings it back as a draft, or with `{ "publish": true }` straight live. Available on `/admin/pages/{key}`, `/admin/settings`, `/admin/legal/{key}` and every content item.
- **Trash** (ADR-077). Deleting a content item or a media file moves it to `GET /admin/trash` for 30 days. `POST /admin/trash/{id}/restore` brings it back with the same id (409 if its slug is now taken); `DELETE /admin/trash/{id}` purges it (super admin).
- **Section layout** (ADR-078). Each page's admin document has `layout: [{ section, hidden }]`. Reorder or hide sections by editing it like any other field; `DELETE /admin/pages/{key}/sections/{section}` hides one and keeps its content in Trash. Public page responses gain `layout`: the shown sections in order. Render sections in that order.

### Notifications, search, link picker and redirects

- **The bell** (ADR-081): `GET /admin/notifications`, `POST …/{id}/read`, `POST …/read-all`. Who receives which event (by office for mandate enquiries) is the `notifications` section of `/admin/settings`.
- **Admin search** (ADR-082): `GET /admin/search?q=` returns results grouped by people, practice areas, insights, jobs, FAQs and page sections.
- **Link picker**: `GET /admin/link-targets?q=` lists everywhere a link can point, and flags live pages with no content yet.
- **Redirects** (ADR-083): CRUD at `/admin/redirects`, each with its visits over the last 30 days. Changing a live item's slug adds a 301 automatically. **The public site** must call `GET /api/v1/redirects/resolve?path=/old/path` when a route would 404, and redirect if it gets an answer.

### Pages, people, careers and legal (A1–A2)

**For the public site** (every change is an added field; nothing you use today moves):

- **Home:** render `hero.slides` (already filtered to the ones showing now) with `hero.carousel` settings; fall back to the old `hero.title/subtitle/images` only if `slides` is empty. Show `eventFeature` when it is not null. The recognition badges, practice-area tabs, people and publications arrive already picked and ordered.
- **About Us menu:** `/site` builds it from the About page's sections. Each entry links to a fixed anchor: `#story`, `#track-record`, `#mission`, `#principles`, `#recognition`. Give those sections those ids.
- **Practice area detail:** `keyContacts` (in order; the first is also `lead`), and Core Services may have an `icon` key.
- **Profiles:** `recognition` quotes, and `publications` with `publisher`, `url`, `year` and an optional PDF.
- **Jobs:** `requirements`, and `apply: { by, email, subject, url }`. With `by: "email"` build a `mailto:` from `email` and `subject`; with `by: "form"` link to `url`. Roles that close themselves vanish from the API after 23:59 WAT on their closing date. The careers empty state gains `email`.
- **Legal pages:** any key now, not just `terms` and `privacy` (a Cookie Policy is coming). Render `sections` (already numbered, cross-references resolved) or keep using `body`, which is generated from them. When `noindex` is true, add `<meta name="robots" content="noindex">`. `updatedAt` is the date the live version was published.

**For the dashboard:**

- **Home and About editors:** every field is on `/admin/pages/home` and `/admin/pages/about` (slides, carousel, event card, picked id lists, `menuName`/`showInMenu`). Drafts, publish, versions and layout work as for any page.
- **Practice areas:** the create wizard can send just `{ title }`, plus `keyContacts`; **Duplicate** and **Archive** are `POST …/duplicate` and `POST …/archive`.
- **Our People:** directory groups and card options are on `/admin/pages/people`. **Mark as left** is `GET` then `POST /admin/people/{id}/leave`. Guest authors live at `/admin/guest-authors`.
- **Careers:** jobs gain the apply fields and `autoClose`; the admin list item has a computed `closed` for the Open and Closed tabs. `workMode` is optional.
- **Legal pages:** `GET /admin/legal` for the list, `POST /admin/legal` for a new page from a template, `sections` in the editor. **Send for approval** is `POST /admin/legal/{key}/approval` (with the approver picked from `…/approvers`); the approver sends it back with `…/approval/send-back` or simply publishes. `approval` and `publishedAt` are read-only: leave them out of a PUT. Only someone with `publish_pages` can change a legal page's `status`. Notification preferences gain `legal_approval`.

### The rest of the dashboard

| What                                                                         | Where                                        |
| ---------------------------------------------------------------------------- | -------------------------------------------- |
| Site settings (phone, email, socials, nav and footer links, newsletter copy) | `/api/v1/admin/settings`                     |
| Page copy (the ten pages)                                                    | `/api/v1/admin/pages/{key}`                  |
| Terms of Service, Privacy Policy                                             | `/api/v1/admin/legal/{key}`                  |
| Media library (images and PDFs)                                              | `/api/v1/admin/media`                        |
| Enquiries inbox                                                              | `/api/v1/admin/enquiries`                    |
| Messages inbox                                                               | `/api/v1/admin/messages`                     |
| Applications inbox                                                           | `/api/v1/admin/applications`                 |
| Who changed what                                                             | `/api/v1/admin/audit-logs`                   |
| Accounts and roles                                                           | `/api/v1/admin/users`, `/api/v1/admin/roles` |

Settings, pages and legal pages use `If-Match` too. Once a legal page is live, edits are drafts until someone with `publish_pages` publishes them; changing its `status` in a PUT also needs `publish_pages`.

### Category cover cards

The Insights page's admin document has a `categoryCovers` section: one image id per category (`firm_news`, `articles`, `insights`, `regulatory_updates`, `events`, `pro_bono`), each nullable. An insight without its own cover shows its first category's card as its `coverImage`, everywhere a card or detail appears. Its own cover always wins. The public response never says which it is, so the site needs no change. In the dashboard, show these as six image pickers on the Insights page editor.

### The media library holds PDFs and videos too

Upload with `kind=document` and a `title` (the link text) to add a PDF, such as the firm profile or an article's PDF; images need `alt` instead. The API checks the real file type, scans PDFs, and allows up to 20 MB for a PDF and 10 MB for an image. Filter the library with `?kind=image` or `?kind=document`. Putting a PDF into an image field, or an image into a document field, is refused with a 400.

Videos go in the same way, with `kind=video` and `alt` describing the clip: MP4 only, up to 50 MB. A video's record has a `posterUrl` (its first frame) to use as the thumbnail, and its `_expanded` preview is that poster. Videos are used only in an insight's `gallery`, which takes images and videos in the order the editor sets; filter the picker with `?kind=video`. An admin can also set an insight's `publishedAt` (the date it shows); other roles may send it back unchanged but not change it.

### CVs are handled carefully

A CV is somebody's personal data, and Nigerian law takes that seriously. They are never on a public URL. To let an HR user open one, ask for a link:

```
GET /api/v1/admin/applications/{id}/cv
```

You get back a URL that works for five minutes and then stops. Every single time one is issued it is written to the audit log. So: fetch the link when the user clicks, open it, and never store or share it.

---

## 10. Every endpoint at a glance

### Public — no login needed

| Method | Path                      | What it gives you                                           |
| ------ | ------------------------- | ----------------------------------------------------------- |
| GET    | `/site`                   | Header, footer, navigation, firm details                    |
| GET    | `/pages/{key}`            | A whole page, assembled                                     |
| GET    | `/practice-areas`         | List                                                        |
| GET    | `/practice-areas/{slug}`  | One practice area                                           |
| GET    | `/people`                 | Attorney directory (`role`, `practiceArea`, `sort`, paging) |
| GET    | `/people/{slug}`          | One attorney                                                |
| GET    | `/insights`               | Articles (`category`, `practiceArea`, `sort`, paging)       |
| GET    | `/insights/{slug}`        | One article                                                 |
| GET    | `/recognitions`           | Directories and featured awards                             |
| GET    | `/recognitions/{slug}`    | One directory's awards page                                 |
| GET    | `/legal/{key}`            | Terms of Service or Privacy Policy                          |
| GET    | `/offices`                | The three offices                                           |
| GET    | `/faqs`                   | Questions and answers                                       |
| GET    | `/jobs`                   | Open vacancies                                              |
| GET    | `/jobs/{id}`              | One vacancy                                                 |
| GET    | `/search?q=`              | Grouped quick results                                       |
| POST   | `/enquiries`              | Discuss a Mandate form                                      |
| POST   | `/messages`               | Contact form                                                |
| POST   | `/jobs/{id}/applications` | Job application with CV                                     |
| GET    | `/health`                 | Is the API up                                               |

### Admin — needs a token

| Method | Path                                                                            |
| ------ | ------------------------------------------------------------------------------- |
| POST   | `/admin/auth/login` · `/login/verify` · `/refresh` · `/logout`                  |
| POST   | `/admin/auth/invitations/accept` · `/password/forgot` · `/password/reset`       |
| —      | `/admin/auth/me` · `/admin/auth/password` · `/admin/auth/two-factor/…`          |
| —      | `/admin/content/{collection}` and its `{id}`, `publish`, `unpublish`, `reorder` |
| —      | `/admin/settings` · `/admin/pages/{key}` · `/admin/legal/{key}`                 |
| —      | `…/draft` · `…/schedule` · `…/versions` on each of those                        |
| —      | `/admin/trash` · `/admin/redirects` · `/admin/search` · `/admin/link-targets`   |
| —      | `/admin/notifications` · `/admin/me/notification-preferences`                   |
| —      | `/admin/media` and `/admin/media/{id}`                                          |
| —      | `/admin/enquiries` · `/admin/messages` · `/admin/applications`                  |
| GET    | `/admin/applications/{id}/cv`                                                   |
| —      | `/admin/users` · `/admin/roles` · `/admin/audit-logs`                           |

Full parameters and sample payloads for all of these are at **https://spaaco-m9cs.onrender.com/docs**.

---

## 11. Before you go live

- The API currently accepts requests from **any** website. Once your domains are known, tell the backend team and they will lock it to just those.
- Nothing is cached aggressively yet. If you are using a framework that rebuilds pages on a schedule, there is a webhook available that tells your site when content changes — ask the backend team to point it at you.
- The hosting is a free plan, so the API goes to sleep after a period of no traffic and the first request after that takes a few seconds. This disappears on a paid plan. Do not design around it, but do not be alarmed by it either.

## 12. Who to ask

If a field you need is missing, or a response shape does not suit the design, say so rather than working around it. The API is meant to fit the site. Changing a response is a small job at this stage and an awkward one later.
