# Plan — Get A Lawyer (Stage 1 · MVP, web only)

Local: web **8031** · API **8131** · database **`getalawyernew_dev`** · Redis db **11**. No `mobile/`, no `/v1` — everything is under `/api`.
Roles: **O** firm owner · **FA** firm admin · **L** lawyer · **PA** platform admin · **PS** platform support · **Pub** public · **Tok** client's secure booking link.

## Open questions (plan uses the default in each until you say otherwise)

1. **New-client rule has a hole (PRD 5.8.2).** Only `cancelled` is ignored, so a talk-now request that is `declined`, `expired` or `no_show_firm` makes the client "returning" — their retry with the same firm is fee-free. Default: also ignore `declined`, `expired` and `no_show_firm`.
2. **Deposit services: what is the fee a % of?** Default: the full service price; taken as application fee up to the deposit, the rest on the monthly invoice.
3. **Status diagram vs refund rules (PRD 6 vs 5.6, 5.7).** Automatic refunds (firm cancels, client cancels in time, firm no-show) have no move to `refunded`. Default: the booking stays `cancelled` / `no_show_firm` and the refund is recorded on the payment; `refunded` is only for admin refunds after `completed` or `no_show_client`. Phone and in-person bookings stay `confirmed` until the outcome is marked.
4. **Libraries to approve:** `stripe`, `@stripe/stripe-js`, `@daily-co/daily-js`, `socket.io` + `socket.io-client`, `web-push`, `pdfkit`. SRA, Daily, Google, Microsoft and postcode look-ups use plain `fetch`.
5. **Test accounts:** Stripe test keys (Connect on), Daily, Google OAuth client, Microsoft app, SRA API key. Default: any one that is missing runs on a local stand-in until you give me the key.

No Stage 1 feature is missing: `features.md` skips the number P-08, the 91 MVP IDs are all below.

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

**Phase 9 — Compliance, calendars, admin finish**

- 03:00 job: expiry reminders, auto-suspend, SRA sync — S-12 (finishes S-11)
- Google and Outlook calendar sync — P-13, S-13
- Admin dashboard, data requests, read-only impersonate — A-02, A-15, A-18
- Notification settings — P-30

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
