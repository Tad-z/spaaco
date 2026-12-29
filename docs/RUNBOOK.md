# Runbook

Operational procedures for the SPA Ajibade & Co. website API. Written for
whoever is on the other end of a problem at an awkward hour, so each procedure
is a sequence you can follow without having read the codebase.

Terms used throughout: **the API** is this service; **the dashboard** is the
separate admin frontend; **the site** is the public frontend. All three are
deployed independently.

---

## 1. What this service is, in one paragraph

An Express API on MongoDB. It serves the firm's public website content, gives
the dashboard an authenticated admin API, and receives two forms — mandate
enquiries and messages (job applicants email HR, ADR-151). It stores personal
data, which is why several procedures below are stricter than they would
otherwise be. It is stateless apart from an in-process cache, so it scales
horizontally and any instance can be replaced at any time.

---

## 2. Before the first deploy

### 2.1 Things the firm must provide

The API will not start in production without these. Gather them first.

| What                  | Where it goes                                         | Notes                                                             |
| --------------------- | ----------------------------------------------------- | ----------------------------------------------------------------- |
| MongoDB Atlas cluster | `MONGODB_URI`                                         | A dedicated database, not shared with another product.            |
| Cloudinary account    | `CLOUDINARY_URL`                                      | Serves every image on the site.                                   |
| Resend account        | `RESEND_API_KEY`, `MAIL_FROM`                         | Acknowledgements and notifications.                               |
| Cloudflare Turnstile  | `TURNSTILE_SECRET_KEY`                                | Optional — see 2.4. The honeypot and rate limit apply regardless. |
| A ClamAV endpoint     | `CLAMAV_HOST`, `CLAMAV_PORT`                          | Optional — see 2.4. Needs a second always-on service.             |
| Firm mailboxes        | `NOTIFY_ENQUIRIES_TO`, `NOTIFY_APPLICATIONS_TO`       | Where "a new enquiry arrived" goes.                               |
| Frontend URLs         | `CORS_ORIGINS`, `ADMIN_DASHBOARD_URL`, `API_BASE_URL` | Exact origins, comma-separated for CORS.                          |

### 2.2 Secrets to generate

Three, none of which may be a placeholder in production — the API refuses to
start if `JWT_ACCESS_SECRET`, `ENCRYPTION_KEY` or `IP_HASH_SALT` still holds the
value from `.env.example`.

```bash
# JWT_ACCESS_SECRET — any long random string
openssl rand -base64 48

# ENCRYPTION_KEY — exactly 64 hex characters (32 bytes). Encrypts 2FA secrets.
openssl rand -hex 32

# IP_HASH_SALT — any long random string
openssl rand -base64 32

# FRONTEND_REVALIDATE_SECRET — must match the value the site expects
openssl rand -base64 32
```

Store them in the platform's secret manager, never in the repository, never in
a build argument, and never in a `.env` file inside the image.

**`ENCRYPTION_KEY`** encrypts the authenticator secret and keys the backup
codes of anyone who turned two-step on (ADR-080, ADR-095). Rotating it breaks those authenticators: such users then
need 6.5. Losing it has the same effect.

**`IP_HASH_SALT`** also keys the fingerprints of removed newsletter addresses
(ADR-142); rotating it lets a removed address sign up again.

### 2.4 The two optional protections

Both defend the public forms, and both cost money or a second service, so both
are opt-outs rather than requirements. Neither is on by default.

**Malware scanning (`VIRUS_SCAN_DRIVER`).** With `clamav`, every PDF uploaded to
the media library is scanned before it is stored, and an infected one is refused
with a 422. With `noop`, nothing is scanned — so the API
**refuses to start in production** unless you also set
`ALLOW_UNSCANNED_UPLOADS=true`, and it logs a warning on every start while that
is in force. Running ClamAV means an always-on container, which small hosting
plans do not have; the alternative worth considering is scanning at the storage
layer.

**Bot checking (`CAPTCHA_DRIVER`).** With `turnstile`, each form submission is
verified with Cloudflare before anything is written. With `noop`, any non-empty
token passes. This one does **not** block startup: the firm has chosen to run
without it for now (DECISIONS, ADR-041). Two defences still apply either way —
the hidden honeypot field, which answers a bot with a plausible reference and
stores nothing, and the per-form rate limit of five submissions per ten minutes
per IP. Turn Turnstile on if spam becomes a problem; it is one environment
variable.

### 2.5 Browser origins

`CORS_ORIGINS` is a comma-separated allow-list of origins that may call the API
from a browser. `*` allows any.

Open is defensible here, and worth understanding rather than just switching on:
every public endpoint is public by definition, and CORS is not what protects
the admin API. The access token lives in the dashboard's memory, which no other
origin can read, and the refresh cookie is `SameSite=Strict`, so no cross-site
request carries it. A hostile page can call the public endpoints — which it
could do from a server anyway — and gets nothing on the admin side.

Narrow it to the real frontend origins once they exist. It costs one variable
and removes a class of mistake.

Note that with `*` the API still reflects the caller's origin rather than
answering a literal `*`: browsers reject a wildcard on a credentialed request,
and a literal one would break signing in.

### 2.6 Production environment checklist

The API validates all of this at startup and prints every problem at once, so
a bad configuration fails in seconds rather than on the first upload. In
production it additionally refuses:

- `STORAGE_PUBLIC_DRIVER=local` — writes images nothing serves,
- `VIRUS_SCAN_DRIVER=noop` **unless** `ALLOW_UNSCANNED_UPLOADS=true` (2.4),
- `MAILER_DRIVER=log` — sends nothing at all,
- any of the three secrets still holding its example value.

It does **not** refuse `CAPTCHA_DRIVER=noop`; see 2.4.

`TRUST_PROXY_HOPS` must equal the number of reverse proxies in front of the
API. Get it wrong and `req.ip` becomes whatever the caller puts in
`X-Forwarded-For`: every rate limit is bypassable, and the hashed IP kept for
abuse investigation is worthless. One load balancer means `1`.

`ADMIN_DASHBOARD_URL` must be the dashboard's real address: invitation and
password-reset emails link to it (ADR-080). Those emails are the only way in
for a new user, so a working mailer is not optional either.

**Before launch, lock live to its own sites (ADR-163).** During development
both backends run with `CORS_ORIGINS=*` and `COOKIE_CROSS_SITE=true`. At launch,
on live set `CORS_ORIGINS` to the public site and the admin
(`https://spaajibade.com,https://www.spaajibade.com,<admin address>`),
`ADMIN_DASHBOARD_URL` to the admin address and `ADMIN_ALLOW_LOCALHOST=false`;
on test set `CORS_ORIGINS` to the dev site and the localhost ports the team
uses. Ideally also move the API to a firm subdomain (`api.spaajibade.com`) and
set `COOKIE_CROSS_SITE=false` there, since Safari blocks cross-site cookies.

---

## 3. Deploying

### 3.1 On Render (the current plan)

Render builds from the repository. The service is a **Web Service** on the Node
runtime:

| Setting       | Value                     |
| ------------- | ------------------------- |
| Build command | `npm ci && npm run build` |
| Start command | `npm start`               |
| Health check  | `/api/v1/health`          |

Set every variable from §2 in Render's environment settings, and
`TRUST_PROXY_HOPS=1` — Render puts one proxy in front of the service.

Two things about the free plan are worth knowing before they surprise you:

- **The disk is ephemeral.** Anything written to it is lost on every deploy and
  every restart. That is why `STORAGE_PUBLIC_DRIVER` must be `cloudinary` in
  production — with the local driver, images would vanish silently.
- **The service sleeps after inactivity** and takes ~30 seconds to wake. The
  first visitor after a quiet night waits. The daily jobs also run shortly
  after each start, so they still run; they simply run more often than daily.

**Scheduled publishing needs the process running (ADR-075).** A job inside the API publishes scheduled drafts every minute, and once at boot. On an instance that sleeps when idle, a schedule fires only when the instance next wakes, so a post scheduled for 08:00 can go live late. Use an always-on instance once the firm schedules anything.

The other jobs inside the API, all started at boot: Trash purge (daily, ADR-077), privacy retention (daily: messages past their retention, ADR-143), job-closing revalidation (every five minutes, ADR-088), and the media link report (daily, makes up to 300 outbound requests, ADR-097). The last one refreshes the site when a role closes itself at 23:59 WAT; the API already hides it from that moment, so a sleeping instance only delays the cache refresh, not the closing.

**Legal pages after the A2 deploy:** no migration. Live Terms and Privacy keep their HTML `body` until the firm moves them to sections with `npx tsx scripts/convert-legal-sections.ts` (dry run by default; `--apply` saves drafts over the API for the firm to publish; needs `ADMIN_PASSWORD`, `ADMIN_TOTP_SECRET` and `API_URL`). Legal pages read as hidden from search engines by default, as the design asks; if the firm wants Terms or Privacy indexed, an editor sets `noindex: false` and publishes.

### 3.2 The container image

Also supported, and what CI builds. Two stages: the toolchain stays in the
build stage, and the runtime is `node:24-alpine` running as the non-root `node`
user.

```bash
docker build -t spa-ajibade-api:<git-sha> .
docker run -p 4000:4000 --env-file .env spa-ajibade-api:<git-sha>
```

### 3.3 Running the operational scripts

Three things are done from a shell, not over HTTP. They are compiled into the
build, so they run with plain `node` and need no dev dependencies.

| Task                                  | Command                                              |
| ------------------------------------- | ---------------------------------------------------- |
| Apply database indexes                | `node dist/scripts/sync-indexes.js`                  |
| Load the launch content               | `node dist/scripts/load-launch-content.js --confirm` |
| Move accounts to the new roles (once) | `node dist/scripts/migrate-roles.js`                 |
| Set up the four role accounts         | `node dist/scripts/setup-role-accounts.js`           |

Render's Shell tab is a paid feature, so on the free plan run them **from your
own machine instead** — they reach the database over the network and do not
need to run on the server. Put the production `MONGODB_URI` in a local `.env`
and use the npm scripts, which load it:

```bash
npm run db:sync-indexes
npm run load-launch-content -- --confirm
npm run db:migrate-roles
npm run db:setup-role-accounts
```

Mind which database that `.env` points at: these are the same commands you
would run against a local one.

If your network refuses SRV lookups (`querySrv ECONNREFUSED` or `ETIMEOUT`),
`mongodb+srv://` cannot be resolved. Use Atlas's non-SRV string instead —
Connect → Drivers → "Node.js 2.2.12 or later" — which lists the shard hosts and
resolves through ordinary A records. Remember to keep the database name in its
path.

#### Publishing everything, for the frontend team

The loader leaves collection content as drafts, so the public listings are
empty until somebody publishes. Before there is anyone at the firm doing that,
the frontend needs real payloads to build against:

```bash
ADMIN_PASSWORD=… ADMIN_TOTP_SECRET=… API_URL=https://spaaco-m9cs.onrender.com npm run publish-all -- --confirm
```

Sign-in needs a second step now (ADR-080): set `ADMIN_TOTP_CODE` to the six
digits the `admin` account's authenticator shows, or `ADMIN_TOTP_SECRET` to its
base32 secret. The same applies to every script that signs in over HTTP.

This one goes over HTTP, not to the database, so each publish is audited and
the page cache is invalidated.

**Mind the insight dates.** The loader leaves `publishedAt` empty, so publishing
stamps every insight with the moment it was published, and the admin API does
not let anyone set it afterwards. If the insights should carry the dates in
`fixtures/seed/insights.json` (the designs' dates), set those directly in the
database after publishing — only `publishedAt`, only on published insights —
then make any admin edit to an insight so the cached pages are cleared. This was
done for the v2 reload on 29 Sep 2026. It is reversible per item from the dashboard, or
by `POST /api/v1/admin/content/{collection}/{id}/unpublish`.

With Docker, or on a plan that has a shell:

```bash
docker run --rm --env-file .env spa-ajibade-api:<sha>   node dist/scripts/sync-indexes.js
```

### 3.4 Rolling out

1. **Apply indexes first.** They are declared in the models but not created
   automatically in production.
   ```bash
   node dist/scripts/sync-indexes.js
   ```
   Safe to run repeatedly; it creates what is missing and leaves the rest.
2. **Deploy.**
3. **Run the release's one-off steps, if any.** From a machine whose `.env` points at the production database, after the deploy. All are idempotent:
   - `npm run db:sync-indexes` (every release that adds or drops indexes; A6 drops the old booking and message TTLs).
   - `npm run db:migrate-roles` (A0.5 and the design fixes: one `role` per account; round 4: the four roles of ADR-147). **Until it runs, accounts see nothing.**
   - `npm run db:setup-role-accounts` (round 4, ADR-161), after `db:migrate-roles`: renames `editor` to `business_dev` and creates any missing `admin`, `business_dev`, `coo`, `hr` account with its one-time password (`ADMIN_TEMP_PASSWORD`, `BUSINESS_DEV_TEMP_PASSWORD`, `COO_TEMP_PASSWORD`, `HR_TEMP_PASSWORD` in that local `.env`). Hand each one-time password to the account holder; they choose their own at first sign-in.
   - `npm run db:migrate-categories` (A3).
   - `npm run db:migrate-messages` (A6: `in_review` → `new`, `closed` → `handled`).
   - `npm run db:migrate-unsubscribed` (round 4, ADR-159: rebuilds the subscriber indexes, then unsubscribed people keep only a fingerprint of their address).
   - `npm run db:move-csr-insights` lists, then `npm run db:move-csr-insights -- --apply` moves the pro bono posts into stories (A5).
   - `npm run db:migrate-round4-settings` (round 4, ADR-150 and ADR-152): renames the routing list `notifications.bookingsByOffice` to `enquiriesByOffice`, keeping the firm's choices, and drops `notifications.reviews`. Idempotent.
   - Round 4 (ADR-150 to ADR-154): unused now and safe to drop by hand: the `bookings`, `bookinglawyers` and `bookingsettings` collections, `bookingsNotEngagedDays` in `privacysettings`, `records.bookings` in `privacyrequests`, and `notificationPreferences.new_booking` on `users`; the `applications` collection and, if it was used, the private S3 bucket of CVs (ADR-151; export first if the firm wants to keep them). Also `review` on `insights`, `notifications.reviews` in `settings`, and `notificationPreferences.review_requested` and `.comment_mention` on `users` (ADR-152); `db:sync-indexes` drops the `review.state` index. Also `approval` on `legalpages` and `notificationPreferences.legal_approval` on `users` (ADR-153). Nothing for ADR-154: practice areas a profile gained through key contacts stay in its `practiceAreas` until edited.
4. **Watch the health check.** `GET /api/v1/health` answers without touching
   the database, so a slow Atlas connection does not read as a dead service.
5. **Confirm.** `GET /api/v1/site` should return the firm's settings, and
   `GET /api/v1/pages/home` the composed home page.

### 3.5 Rolling back

Redeploy the previous commit or image tag. The API makes no destructive schema
changes on startup, so a rollback needs no database step — with one exception:
if the deploy you are rolling back from added a field the dashboard has already
written, that data stays and is ignored.

### 3.6 Zero-downtime notes

On `SIGTERM` the API stops accepting connections, lets in-flight requests
finish, closes the database and exits — up to ten seconds, then it exits
anyway. Give the platform a termination grace period of at least 15 seconds, or
it will `SIGKILL` an editor's save mid-write.

---

### 3.7 The test backend (ADR-162)

The dev site (spa-ajibade-dev.vercel.app) must never write to live. It uses a second Render service, on the same account, with its own database (`spaaco-test`) and its own Cloudinary folder.

**Render service:** same repo and build settings as live. Environment, differing from live:

- `MONGODB_URI`: the `spaaco-test` database.
- `CLOUDINARY_URL`: the same account as live. `CLOUDINARY_FOLDER=spa-ajibade-test`: test uploads go there, and the test backend never deletes a file outside it, so copied live images are safe.
- `NODE_ENV=staging`, `MAILER_DRIVER=log` (no email is sent; reset links are in `GET /admin/test-mailbox`).
- `CORS_ORIGINS=*`, `COOKIE_CROSS_SITE=true`, `ADMIN_DASHBOARD_URL=https://spa-ajibade-dev.vercel.app`, `API_BASE_URL` = the test service's own URL.
- `REVALIDATE_DRIVER=noop`, so test edits never clear the live site's cache.
- Leave `ADMIN_PASSWORD`, `EDITOR_PASSWORD`, `HR_PASSWORD`, `BIZDEV_PASSWORD` unset; the copy script makes the accounts.
- New secrets for `JWT_ACCESS_SECRET`, `ENCRYPTION_KEY`, `IP_HASH_SALT` (and any other secret in §2.2), not live's.

**Filling and refreshing it** (from a laptop whose `.env` points at live):

```bash
TEST_MONGODB_URI="<the spaaco-test connection string>" npm run db:copy-live-to-test
```

It copies every content collection, leaves out messages, enquiries, subscribers, privacy requests, the activity log, notifications and sign-ins (emptying the test copies), syncs the indexes and creates `admin`, `business_dev`, `coo` and `hr` with the one-time passwords in `ADMIN_TEMP_PASSWORD`, `BUSINESS_DEV_TEMP_PASSWORD`, `COO_TEMP_PASSWORD` and `HR_TEMP_PASSWORD`. It refuses a target that is the live database or whose name lacks "test". Everything in the test database is replaced; run it again whenever the team asks for a refresh. In PowerShell: `$env:TEST_MONGODB_URI="…"; npm run db:copy-live-to-test`.

The dev Vercel project points `NEXT_PUBLIC_API_BASE_URL` at the test service.

### 3.8 Old addresses and starting versions (ADR-164)

Once per database (live, then test), after the deploy. Each is a dry run first; add `--apply` when the counts look right. Both are safe to run again.

```bash
npm run db:load-legacy-redirects -- --file database-extract/import-runs/production/redirects.json
npm run db:load-legacy-redirects -- --file database-extract/import-runs/production/redirects.json --apply
npm run db:baseline-versions
npm run db:baseline-versions -- --apply
```

The next nightly link report then lists what is still broken; editors fix those from the media library.

## 4. Accounts

Staff sign in by picking their role account and typing its password (ADR-161).
There are four role accounts, on the four built-in roles (ADR-147):

| Username       | One-time password variable   | Role           |
| -------------- | ---------------------------- | -------------- |
| `admin`        | `ADMIN_TEMP_PASSWORD`        | `super_admin`  |
| `business_dev` | `BUSINESS_DEV_TEMP_PASSWORD` | `business_dev` |
| `coo`          | `COO_TEMP_PASSWORD`          | `coo`          |
| `hr`           | `HR_TEMP_PASSWORD`           | `hr`           |

`npm run db:setup-role-accounts` creates any that are missing with the
one-time password from its variable (an unset variable is skipped and said so),
and renames an old `editor` account to `business_dev`. It never touches an
existing account's password, except `npm run db:setup-role-accounts -- --reset <username>`,
which sets that account's one-time password again. A one-time password must be
replaced at the first sign-in: until then the account can only read
`/admin/auth/me` and change its password (`PASSWORD_CHANGE_REQUIRED`). Passwords
are never logged.

The IT manager can also add people from the dashboard with a one-time password
(`POST /admin/users`), and give anyone who forgot theirs a new one
(`POST /admin/users/:id/temporary-password`), which signs them out everywhere.
There are no invitation emails any more. "Forgot password?" emails a reset link
only to an account with an email, usually just the IT manager.

At first boot the API still creates `admin`, `hr` and `business_dev` from
`ADMIN_PASSWORD`, `HR_PASSWORD` and `BIZDEV_PASSWORD` if they are missing (no
longer `editor`; `EDITOR_PASSWORD` is unused).

Worth knowing:

- **Two-step verification is required for everyone.** Each of the four
  enrols at its next sign-in after the A0 deploy; whoever signs in first owns
  that authenticator, so do it deliberately. Store `admin`'s base32 secret
  (shown at enrolment as "enter this key instead") in the firm's password
  manager: the operator scripts need it as `ADMIN_TOTP_SECRET`.
- **An account whose password variable is unset is not created**, and an
  existing account is never touched by a restart.
- **Form notifications** go through the notification routing in
  `/admin/settings` (ADR-081), falling back to the first active `business_dev`
  account (enquiries, messages) or `hr` account (applications). Each person
  sets their notification email on My account.
- Once people have their own accounts, consider deactivating the shared ones.

## 5. Loading the firm's launch content

Once, into an empty database, so nobody retypes the website copy.

```bash
node dist/scripts/load-launch-content.js --confirm
```

It refuses to run if any content already exists, so it cannot overwrite the
firm's work, and a run that fails partway undoes itself rather than leaving a
half-loaded database the guard would then refuse to fix.

**Collections** — practice areas, industries, people, offices, insights,
recognition directories, awards, FAQs and jobs — are created as **drafts**
with **no images** (carousels empty, no firm profile PDF), and vacancies are
created closed. The two legal pages are created as drafts too, so neither goes
live before the firm has approved its text. The pro bono demo repeats in
`fixtures/seed/insights.demo.json` are never loaded. The firm reviews each item, uploads the real photographs, and
publishes.

**Pages and settings are the exception, and it matters.** They are singletons
with no draft state — the site has no shell without them — so the page copy is
**live the moment the loader runs**, including any `[PENDING FROM FIRM]`
markers left by the transcription. Run this _before_ the domain points at the
site, and review the page text early. The script says so when it finishes.

---

## 6. Rotating secrets

### 6.1 Rotatable without ceremony

`JWT_ACCESS_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `CLOUDINARY_URL`,
`FRONTEND_REVALIDATE_SECRET`, `SENTRY_DSN`.

Set the new value and redeploy. Rotating `JWT_ACCESS_SECRET` signs everyone out
immediately — every access token becomes unverifiable — which is exactly what
you want during an incident. Rotating `FRONTEND_REVALIDATE_SECRET` must be done
on the site at the same time, or revalidation silently stops.

### 6.2 A password

People change their own password on My account, or use "Forgot password" if
their account has an email. Otherwise the IT manager gives them a new one-time
password (`POST /admin/users/:id/temporary-password`, or
`npm run db:setup-role-accounts -- --reset <username>`); a reset link
(`POST /admin/users/:id/password-reset`) needs an email. Every new password
signs that account out everywhere.

For the four environment accounts, the API never overwrites an existing
account, so changing the variable alone does nothing: change the password in
the dashboard, then update the variable so a rebuild from an empty database
matches.

### 6.3 Somebody has left the firm

Deactivate their account: `POST /admin/users/:id/deactivate`, optionally with
`reassignTo` to hand their unpublished work to someone else. It ends every
session and trusted device at once; their published work stays credited to
them. If they knew a shared account's password, change that too (6.2).

### 6.4 `IP_HASH_SALT`

Rotating it makes existing hashed IPs uncomparable with new ones. That is
acceptable — they exist only for abuse investigation — but say so in the change
record so nobody later reads the discontinuity as tampering.

### 6.5 Someone lost their authenticator

If they still have a backup code, they sign in with it and re-enrol from My
account. If they have neither phone nor backup codes, there is deliberately no
API for it: a super admin sends a reset link (6.2) and a developer clears the
flag in the database, after confirming who is asking:

```js
db.users.updateOne(
  { email: 'person@spaajibade.com' },
  { $set: { twoFactorEnabled: false, totpSecret: null, totpPendingSecret: null, backupCodes: [] } }
);
```

They enrol again at their next sign-in.

---

## 7. Incidents

### 7.1 A compromised administrator account

1. **End their sessions.** `POST /admin/users/:id/revoke-sessions`, as an
   administrator. It revokes the refresh chain _and_ invalidates the access
   tokens already issued, so a stolen bearer token stops working on its next
   request rather than at the end of its fifteen minutes. It needs no password
   and is audit-logged.
2. **Deactivate the account.** `POST /admin/users/:id/deactivate`. This also
   takes effect on the next request: the API reloads the user on every
   authenticated call. Do this if you are not yet sure the account is safe to
   keep open.
3. **Reset the password** (6.2), and if their authenticator may be compromised
   too, have them re-enrol (6.5).
4. **Read the audit log.** `GET /admin/audit-logs?actor=<id>` shows what they
   reached. Every read of a single submission is recorded there with a
   timestamp.

### 7.2 A suspected data disclosure (NDPA 2023)

Nigeria's Data Protection Act obliges the firm to assess and, where required,
report. The API's part is evidence:

- `auditLogs` records who read which submission and when. Export the relevant
  window before anything expires.
- Enquiries are deleted by a TTL index at `RETENTION_ENQUIRY_DAYS`. **Preserve what you need before it
  expires**; the deletion is MongoDB's and cannot be paused selectively. To hold
  everything, drop the TTL index and restore it afterwards, recording why.

The firm's data protection officer leads; this document does not replace their
judgement.

### 7.3 The site is showing stale content

The API caches composed pages in process for five minutes and asks the site to
revalidate after every write.

1. Check the API is returning fresh data: `GET /api/v1/pages/home` directly.
2. If the API is fresh and the site is not, revalidation is failing. It is
   fire-and-forget by design — the firm saving a page must not fail because the
   site is down — so look for `frontend revalidation failed` in the logs.
3. Check `FRONTEND_REVALIDATE_URL` and that the secret matches the site's.
4. To force it, make a trivial edit and save; that re-sends the tags.
5. Restarting the API clears its own cache, which is the blunt instrument.

### 7.4 Uploads are failing

- **415** — the file is not what it claims. The check reads magic bytes, so a
  renamed `.pdf` fails correctly.
- **413** — over the limit: 20 MB for images, 50 MB for PDFs and videos.
- **500 on a PDF upload** — usually the virus scanner is unreachable. The API
  refuses rather than storing an unscanned file. Check the ClamAV endpoint.

### 7.5 Everything is 500

1. `GET /api/v1/health` — if that answers, the process is alive and the
   database is the suspect.
2. Check Atlas: connection limit, IP allow-list, cluster paused.
3. Check the logs for `failed to start`; a configuration error names every
   problem at once.
4. Errors are reported to Sentry if `SENTRY_DSN` is set, tagged with the route
   pattern and the release.

---

## 8. Backups and restore

Atlas continuous backup, retained per the firm's policy. The API holds no state
outside MongoDB except uploaded files, which live in Cloudinary and have
their own durability.

### 8.1 Restoring

1. **Stop writes.** Scale the API to zero, or put the platform in maintenance.
   Restoring under live traffic produces a database that disagrees with itself.
2. Restore the snapshot in Atlas, to a new cluster if you want to inspect it
   first.
3. Point `MONGODB_URI` at the restored cluster and deploy.
4. Run `scripts/sync-indexes.ts` — a restore does not always bring indexes.
5. **Reconcile the files.** A restore rewinds the database but not the buckets,
   so:
   - images uploaded after the snapshot are in Cloudinary but not in the
     database — harmless, invisible, and removable by hand.
6. Check `GET /api/v1/site` and sign in to the dashboard before reopening
   traffic.

### 8.2 What a restore loses

Everything written after the snapshot: submissions, content edits, media
records, audit entries. Say so plainly to the firm — a lost enquiry is somebody
who thinks they have contacted a lawyer and has not.

---

## 9. Routine maintenance

| Task                       | When      | How                                              |
| -------------------------- | --------- | ------------------------------------------------ |
| Dependency advisories      | Weekly    | CI fails on a high-severity production advisory. |
| Review admin accounts      | Quarterly | Remove leavers. `GET /admin/users`.              |
| Confirm backups restore    | Annually  | A backup nobody has restored is a hypothesis.    |
| Rotate `JWT_ACCESS_SECRET` | Annually  | Signs everyone out; do it out of hours.          |

---

## 10. Where to look next

- `docs/API.md` — endpoints, conventions, the role matrix.
- `docs/ARCHITECTURE.md` — layers, request flow, media lifecycle, caching.
- `docs/DECISIONS.md` — why things are the way they are, including every
  security finding and its fix.
- `.claude/rules/submissions.md` — the personal-data rules, in full.
- `openapi/openapi.yaml` — the contract. It is the source of truth for shapes.
