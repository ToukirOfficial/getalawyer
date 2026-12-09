# Plan — Get A Lawyer (Stage 1 · MVP, web only)

Local: web **8031** · API **8131** · database **`getalawyernew_dev`** · Redis db **11**. No `mobile/`, no `/v1` — everything is under `/api`.
Roles: **O** firm owner · **FA** firm admin · **L** lawyer · **IL** individual lawyer (owner + lawyer, Phase 10) · **PA** platform admin · **PS** platform support · **PV** platform verifier (Phase 10) · **Pub** public · **Tok** client's secure booking link.

## Open questions

Answered 9 Dec 2026 with the defaults (details in `ASSUMPTIONS.md` 164–168):

1. New-client rule: `declined`, `expired` and `no_show_firm` are ignored too, like `cancelled`.
2. Deposit services: the fee is a % of the full service price; up to the deposit as application fee, the rest on the monthly invoice.
3. Automatic refunds leave the booking `cancelled` / `no_show_firm`; `refunded` is only for admin refunds after `completed` or `no_show_client`.
4. Libraries approved: `stripe`, `@stripe/stripe-js`, `@daily-co/daily-js`, `socket.io` + `socket.io-client`, `web-push`, `pdfkit`.
5. Missing test accounts run on local stand-ins until the key is given.

Phase 10 questions, answered 9 Dec 2026 with the defaults (`ASSUMPTIONS.md` 170, 173, 176):

6. **Existing approved firms and lawyers.** They stay approved without the new checks; BSB and CILEx lawyers get their first re-check 90 days after the migration.
7. **Register links for BSB, CILEx and IAA.** No confirmed number-based deep link, so open the register's search page and show the number to copy; SRA links straight to the entry.
8. **Video check call.** A Daily room through the existing video service (stand-in locally), 15 minutes, no recording, no payment.

No Stage 1 feature is missing: `features.md` skips the number P-08. The 91 MVP IDs of PRD 1.0 are in Phases 1–9; the 1.1 additions (P-39–P-41, A-22–A-25, S-22–S-24) are in Phase 10.

## Data model

| Group    | Tables                                                                                                                                                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| People   | `User` (platformRole) · `Session` (rotating refresh) · `FirmMember` (firmId, role) · `LawyerProfile` (regulator no., status, photo) · `Invite` · `PushSubscription` · `NotificationPref`                                                        |
| Firm     | `Firm` (slug, SRA no., status, Stripe account + customer, booking settings, hidden-for-unpaid) · `Office` (postcode, lat/lng) · `AreaOfLaw` (crisis, blocked) · `FirmArea` · `LawyerArea` · `Document` (type, expiry, status, file)             |
| Selling  | `Service` · `ServiceLawyer` · `TalkNowPrice` (15/30/60) · `WorkingHours` · `TimeOff` · `CalendarConnection` · `CalendarBusy`                                                                                                                    |
| Booking  | `Checkout` (slot or lawyer held while paying) · `Booking` (type, mode, status, source, client name/email/phone, link token hash, isNewClient, feeType, feeAmount, feeStatus) · `BookingEvent` (timeline) · `Review` · `Dispute` · `DisputeNote` |
| Money    | `Payment` · `Refund` · `FeeAppeal` · `Invoice` · `InvoiceLine` · `InvoiceAttempt`                                                                                                                                                               |
| Platform | `Setting` · `LegalDocument` (versions) · `Consent` · `Message` (email/SMS log) · `AuditLog` · `WebhookEvent` · `DataRequest`                                                                                                                    |

Every firm table carries `firmId` and every query is scoped by it. Pence integers, UTC, UUIDv7. No double booking: exclusion constraint on `Booking` (lawyer + time range, live statuses) plus a per-lawyer lock.

## NestJS modules

`auth` · `firms` · `members` · `documents` · `areas` · `services` · `availability` · `calendar` · `directory` · `bookings` · `talk-now` · `realtime` · `video` · `payments` · `fees` · `invoices` · `disputes` · `reviews` · `notifications` · `compliance` · `admin` · `health`

**Three core rules — one pure function each, no database or clock inside, in `apps/api/src/rules/`, each with a table of test cases:**

- `booking-status.ts` → `nextStatus(current, move)` — only the moves in PRD 6, everything else throws.
- `slots.ts` → `freeSlots(input)` — PRD W5: hours, time off, calendar busy, bookings + buffer, minimum notice, window, "any lawyer".
- `fees.ts` → `decideFee(input)` — PRD 5.8: source, new client, fee type, amount, split into application fee and invoice.

## API endpoints (all under `/api`)

| Area         | Endpoints                                                                                                                                                                                      | Who                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Auth         | `POST /auth/login · refresh · logout · forgot · reset`, `GET /auth/me`                                                                                                                         | Pub (rate-limited); `me` any login             |
| Join         | `POST /firms/signup`, `GET · POST /invites/:token`                                                                                                                                             | Pub + Turnstile                                |
| Firm         | `GET · PATCH /portal/firm`, `/portal/firm/offices`, `POST /portal/firm/submit`, `POST /portal/legal/accept`                                                                                    | O, FA (submit and accept: O)                   |
| Team         | `GET /portal/members`, `POST · DELETE /portal/invites`, `PATCH · DELETE /portal/members/:id`, `GET · PATCH /portal/me/lawyer`                                                                  | O, FA (role change, remove: O); own profile: L |
| Documents    | `GET · POST /portal/documents`, `GET /files/:id`                                                                                                                                               | O, FA all; L own; PA, PS read                  |
| Selling      | `/portal/services` (+ order), `PUT /portal/talk-now-prices`, `PATCH /portal/booking-settings`, `GET /portal/booking-link`                                                                      | O, FA                                          |
| Availability | `/portal/lawyers/:id/hours`, `/portal/lawyers/:id/time-off`, `/portal/calendar/:provider/connect · callback`, `DELETE /portal/calendar`                                                        | O, FA any lawyer; L own                        |
| Money        | `POST /portal/payouts/onboard`, `GET /portal/payouts`, `POST /portal/card`, `GET /portal/invoices`, `GET /portal/invoices/:id/pdf`                                                             | O                                              |
| Lawyer       | `PUT /portal/presence`, `POST /portal/requests/:id/accept · decline`, `POST /portal/push`, `GET /portal/bookings/:id/join`                                                                     | L                                              |
| Bookings     | `GET /portal/bookings`, `/:id`, `POST /:id/cancel · outcome · reassign`, `GET /portal/dashboard`, `/portal/notification-prefs`                                                                 | O, FA whole firm; L own bookings               |
| Firm-only    | `POST /portal/bookings/:id/appeal`, `GET /portal/bookings/export.csv`                                                                                                                          | O, FA                                          |
| Directory    | `GET /public/home · directory · areas/:slug · firms/:slug · lawyers/:id · firms/:slug/slots · legal/:slug`                                                                                     | Pub                                            |
| Checkout     | `POST /public/checkouts`, `POST /public/checkouts/:id/confirm`                                                                                                                                 | Pub + Turnstile                                |
| My booking   | `GET /public/bookings/:token`, `POST …/cancel · reschedule · report · review`, `GET …/join · ics`                                                                                              | Tok                                            |
| Webhooks     | `POST /webhooks/stripe`, `POST /webhooks/daily`                                                                                                                                                | Pub, signature checked                         |
| Admin read   | `GET /admin/dashboard · verification · firms · lawyers · bookings · disputes · appeals · invoices · messages · audit · playbook`, `POST /admin/impersonate/:firmId`                            | PA, PS                                         |
| Admin write  | approve / reject / suspend, `POST /admin/bookings/:id/refund`, appeal decision, invoice retry / mark paid, `/admin/areas`, `/admin/settings`, `/admin/legal-documents`, `/admin/data-requests` | PA                                             |
| Disputes     | `POST · PATCH /admin/disputes`, notes                                                                                                                                                          | PA, PS                                         |
| Health       | `GET /health`                                                                                                                                                                                  | Pub                                            |

Real time: one Socket.IO gateway — lawyer room (requests, new bookings), booking room (accept, join, start, warning, end).

## Pages

| App               | Pages                                                                                                                                                                                                                                                                                                                                 | Who                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Client site       | `/` · `/find` · `/[area]-lawyer` · `/firms/[slug]` · `/lawyers/[id]` · talk now `/firms/[slug]/talk/[lawyerId]` (steps, device check, pay, waiting) · book `/firms/[slug]/book` · firm link `/f/[slug]/book` · `/embed/[slug]` + `widget.js` · `/call/[token]` · `/b/[token]` (my booking, thank you, review) · `/legal/[slug]` · 404 | Pub; `/call`, `/b` by Tok             |
| Portal — entry    | `/portal/signup` · `/portal/login` · forgot / reset · `/portal/invite/[token]`                                                                                                                                                                                                                                                        | Pub                                   |
| Portal — everyone | `/portal` (dashboard; My day + online switch for lawyers) · incoming request · `/portal/call/[id]` · `/portal/bookings` (list + calendar) · `/portal/bookings/[id]` · `/portal/availability` · `/portal/settings`                                                                                                                     | O, FA, L (L sees own only)            |
| Portal — managers | `/portal/onboarding` · `/portal/waiting` · `/portal/services` · `/portal/talk-now-prices` · `/portal/team` · `/portal/firm` · `/portal/documents` · `/portal/booking-link`                                                                                                                                                            | O, FA (L: own documents)              |
| Portal — owner    | `/portal/payouts` · `/portal/billing`                                                                                                                                                                                                                                                                                                 | O                                     |
| Admin             | `/admin/login` · `/admin` · verification · firms + detail · lawyers · bookings + detail · disputes · appeals · invoices · messages · audit · playbook                                                                                                                                                                                 | PA, PS (PS read-only except disputes) |
| Admin — settings  | areas of law · legal documents · settings · data requests                                                                                                                                                                                                                                                                             | PA                                    |

## Phases

**Phase 1 — Auth, roles and permissions** — done 3 Dec 2026

- Repo, database, health check, security headers, CORS, Turnstile, audit log — S-18, A-14
- Login, refresh, logout, reset; global guard, five roles, firm scoping, tests — P-07, A-01
- Firm sign-up with SRA look-up, consent records, email and SMS written to the log — P-01, S-11, S-14, S-15, S-17, A-17
- Invite and accept invite (certificate upload to private storage), team page — P-04, P-05, P-06

**Phase 2 — Firm onboarding and verification** — done 3 Dec 2026

- Onboarding wizard, firm profile, waiting-for-approval screen — P-02, P-03, P-09
- Documents with expiry dates; legal documents with versions and re-acceptance — P-16, A-13
- Stripe Express payouts and card on file — P-17, P-18
- Admin: verification queue, firms, lawyers, areas of law, suspend — A-03, A-04, A-05, A-11

**Phase 3 — Services, availability and the public site** — done 3 Dec 2026

- Services, talk-now prices, booking settings, admin settings — P-10, P-11, P-14, A-12
- Weekly hours and time off; `freeSlots` function with tests — P-12, S-05
- Home, directory, filters, firm card, firm page, service details, lawyer profile, area pages, next available — C-01 to C-09
- Legal pages and cookie banner — C-26

**Phase 4 — Book and pay for an appointment** — done 3 Dec 2026

- `nextStatus` and `decideFee` functions with tests — S-01, S-06
- Booking steps, slot picker, pay / deposit / free through Stripe, fee line, double-booking constraint — C-17, C-18, C-19, C-20, S-07
- Confirmation screen, email, SMS, `.ics`; booking link and widget (`firm_link`) — C-21, P-15
- Portal bookings list and calendar, booking detail, My day — P-23, P-24, P-25

**Phase 5 — Change, cancel, outcome, disputes** — done 3 Dec 2026

- My booking page, cancel and reschedule with cut-off and refunds — C-22, C-23
- Firm cancel and mark outcome; 24 h / 1 h reminders, auto "attended" after 48 h — P-26, S-10
- Report a problem; admin bookings with timeline, refunds, disputes, playbook — C-24, A-06, A-07, A-08, A-16
- Reviews after `completed` — C-25

**Phase 6 — Video calls** — done 3 Dec 2026

- Daily rooms, join tokens, join / leave webhooks on the timeline — S-09
- Call room for client and lawyer: timer, 2-minute warning, controls, rejoin, auto-end — C-16, P-22
- Device check and wrong-browser warning — C-12, C-13

**Phase 7 — Talk now** — done 4 Dec 2026

- Presence in Redis, online switch, Socket.IO — S-03, S-04, P-19
- Installable PWA, web push, incoming-request screen — S-16, P-20, P-21
- Talk-now steps, crisis tick, card hold, waiting screen — C-10, C-11, C-14, C-15
- Server timers: 60 s expiry, 3 min join, capture when both joined, auto-end — S-02

**Phase 8 — Fees and firm billing** — done 4 Dec 2026

- Fee earned or void when a booking ends; "Already my client" appeal and admin appeals — A-09 (finishes P-26)
- Monthly invoices: PDF, card charge, day 3 and 7 retries, hide firm if unpaid; portal and admin invoice pages — S-08, P-28, A-10
- Firm dashboard and CSV export — P-27, P-29

**Phase 9 — Compliance, calendars, admin finish** — done 9 Dec 2026

- 03:00 job: expiry reminders, auto-suspend, SRA sync — S-12 (finishes S-11)
- Google and Outlook calendar sync — P-13, S-13
- Admin dashboard, data requests, read-only impersonate — A-02, A-15, A-18
- Notification settings — P-30

**Phase 10a — Regulators, register links and rules (PRD 1.1)** — done 9 Dec 2026

- Migration: `iaa` regulator; firm regulator + number, account type, IAA level and categories; lawyer IAA level, categories, Public Access; service required IAA level + category; area `immigration` flag
- `registerLink()` and `regulatorRules()` pure functions in `rules/`, each with a table of test cases — S-22, S-23
- SRA client looks up solicitors too, with freelance status; test data gains freelance and non-freelance solicitors — S-11
- Firm sign-up: "I'm a firm" → SRA, CILEx or IAA (+ IAA level and categories); SRA look-up only for SRA — P-01
- Accept invite with any of the four regulators (IAA level + categories, BSB Public Access tick); owner confirms "works for us" — P-05
- Areas and services limited by regulator; immigration services carry required IAA level + category; API refuses the rest, tested — P-41
- Firm page and lawyer profile show the regulator badge, IAA level and the right register link — C-05, C-07

**Phase 10b — Individual lawyer accounts** — done 9 Dec 2026

- Sign-up "I'm an individual lawyer": SRA (freelance only), BSB (Public Access) or CILEx; IAA sent to firm sign-up — P-39
- One login as owner + lawyer; combined onboarding (photo, profile, office or remote only, areas, own insurance, certificate, DPA, card, payouts) — P-39, P-02
- No Team page or invites for individuals: API returns 403, tested — P-39
- Public site: for an individual the firm page and lawyer profile are one page — C-05, C-07

**Phase 10c — Verifier role and conflict rules** — done 9 Dec 2026

- `verifier` platform role; Staff page to add staff, set role and linked firm — A-01, A-23
- Conflict guard: no staff action on their linked firm; verifier refused bookings, clients, money, disputes, appeals, messages, audit and impersonation; 403 tests for each — S-24
- Impersonation closed to verifiers and to the staff member's linked firm — A-18
- Verifier declaration (versioned legal document) accepted before first use; firm terms get the verifier line (new version, owners re-accept) — A-25
- Every firm or lawyer page a verifier opens is written to the audit log
- Every check tick, approval, rejection, re-check and suspension is written to the audit log with who did it — PRD 5.10

**Phase 10d — The four checks, video check and re-checks** — done 9 Dec 2026

- Verification queue checklist per regulator: register ticks, contact via register, Stripe name beside register name, video (individuals); approve only when all ticked; "Needs another verifier" on linked items — A-03
- Stripe-verified name saved from the payout account (stand-in: the sign-up name) — A-03
- Verifier weekly availability on the slot engine; individual books a video check, email + `.ics` to both, reschedule once; call room reused, nothing recorded — A-24, P-40
- Compliance job adds 90-day re-check tasks (BSB, CILEx, IAA) and suspends SRA individuals no longer freelance — S-12
- Re-checks page, oldest first, linked-firm tasks hidden: pass → next date, fail → suspend with reason + email; 14 days overdue shows red on the admin dashboard — A-22, A-02
- Suspended for an expired document: new valid document puts it back in the queue; a verifier re-approves and the suspension lifts — PRD W10

**Migrations in Phase 10 that change existing data** (local and demo data only; nothing is live yet):

- `Firm.sraNumber` renamed to `regulatorNumber`, new `regulator` filled with `sra`, `accountType` filled with `firm`; the unique rule becomes regulator + number; the `sra*` look-up columns become optional.
- `Firm.registerConfirmedAt` / `registerConfirmedById` copied into the new check records as a contact check, then dropped.
- Existing lawyers: "works for us" filled with their approval (or creation) time; BSB and CILEx lawyers get a re-check due 90 days later.
- Existing services in the Immigration area: required IAA level 1, category `immigration`.

## Deploy notes

- **Processes:** two PM2 apps (web, API), both on `127.0.0.1`. The API runs as **one instance** — it holds Socket.IO, the BullMQ workers and the schedules. No extra always-on process.
- **nginx (needs your OK at first deploy):** WebSocket upgrade for `/socket.io`; Varnish must not cache `/api`, `/portal`, `/admin`, `/call`, `/b`.
- **Redis:** own db number; BullMQ needs `maxmemory-policy noeviction` on the shared Redis — check before first deploy.
- **Postgres:** `btree_gist` extension for the double-booking constraint (works on 16).
- **Queues:** `mail`, `sms`, `push`, `pdf`, `calendar`, `timers` (60 s expiry, 3 min join, 2-minute warning, call end, checkout expiry), `reminders` (24 h, 1 h, 48 h outcome).
- **Schedules (Europe/London):** compliance + SRA sync daily 03:00 · invoices on the 1st at 06:00, retries day 3 and 7 · presence sweep every minute · calendar busy refresh every 10 minutes.
- **Uploads:** private `storage/` folder shared between releases, outside the web root, left out of `rsync --delete`, included in backups. PDF, JPG, PNG up to 10 MB.
- **Webhooks:** Stripe → `/api/webhooks/stripe`, two signing secrets (platform events and Connect events). Daily → `/api/webhooks/daily`. Raw body, signature checked, repeats dropped via `WebhookEvent`.
- **Stripe:** Connect platform profile approved, Apple Pay domain registered for the live domain.
- **Web push:** VAPID key pair in env; needs HTTPS; on iPhone it only works once the PWA is installed.
- **CSP** allows Stripe, Daily and Turnstile; `/embed/*` may be framed by any site, nothing else.
- **Env:** database, Redis, JWT secrets, web origin, Turnstile, Stripe (secret, publishable, 2 webhook secrets), Daily (key, webhook secret), SRA key, Google and Microsoft OAuth, VAPID, storage path.
- **Go-live step (not in any phase):** SMTP, SMS provider, 2FA.
