# Features — Get A Lawyer

Every feature, what it does, and when it counts as **done**. Rules behind each feature are in `prd.md` (section numbers in brackets).

**How to use this file**
- Build in the order of the **milestones** at the bottom.
- When a feature is finished and tested, change `[ ]` to `[x]`. Nothing else in this file changes without a reason.
- **Phase:** `MVP` = build now · `Later` = Phase 2 · `AI` = Phase 3. Only build `MVP` items.
- **Port:** ♻ = this already exists in the old repo `ToukirOfficial/getalawyer` (same stack). Read it, then adapt it to the firm model. Don't copy blindly.

---

## At a glance

```mermaid
flowchart LR
  subgraph Apps
    W[Client website]
    P[Firm portal + lawyer app]
    A[Admin panel]
  end
  subgraph API[API: all rules live here]
    B[Bookings + talk now]
    FE[Fee engine]
    V[Verification]
    J[Timers + jobs]
  end
  W --> API
  P --> API
  A --> API
  API --> S[Stripe Connect]
  API --> D[Daily video]
  API --> R[SRA API]
  API --> M[Email + SMS + push]
  API --> CAL[Google / Outlook calendar]
```

| Area | MVP features | Later | AI |
|---|---|---|---|
| Client website | 26 | 5 | 3 |
| Firm portal + lawyer app | 30 | 6 | 2 |
| Admin panel | 18 | 1 | 2 |
| System | 18 | 2 | 1 |

---

## 1. Client website

### 1.1 Finding a firm
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] C-01 | **Home page** | Shows the promise, number of lawyers online now, how it works in 3 steps, areas of law, "marketplace, not a law firm", 999 notice | MVP | ♻ |
| [ ] C-02 | **Directory** | Lists approved firms and online lawyers. Online lawyers first. Paged. | MVP | ♻ |
| [ ] C-03 | **Filters** | Area of law, language, location (town or postcode, distance), "online now", appointment mode. Filters stay in the URL. | MVP | ♻ |
| [ ] C-04 | **Firm card** | Logo, name, areas, languages, town, rating, "from £X", green badge if a lawyer is online | MVP | |
| [ ] C-05 | **Firm page** | About, offices with map link, services with prices, lawyers, reviews, SRA badge + register link, "Talk now" and "Book" buttons | MVP | |
| [ ] C-06 | **Service details** | Shows price, duration, modes, what's included and not, key stages, timescale, VAT note (SRA price-transparency format) | MVP | |
| [ ] C-07 | **Lawyer profile** | Photo, name, firm, regulator + number + register link, areas, languages, online badge, reviews | MVP | ♻ |
| [ ] C-08 | **Area-of-law pages** | `/immigration-lawyer` style pages with intro text and matching firms, good for Google | MVP | ♻ |
| [ ] C-09 | **Next available** | When nobody is online, each firm shows its next free appointment time | MVP | |

### 1.2 Talk now (prd 5.4)
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] C-10 | **Talk-now steps** | Choose 15/30/60 → summary → name, email, phone → terms → pay. Back button keeps answers. | MVP | ♻ |
| [ ] C-11 | **Crisis tick** | Shown for areas with the crisis flag; can't continue without it | MVP | ♻ |
| [ ] C-12 | **Device check** | Camera and mic tested before payment, with help text if blocked | MVP | ♻ |
| [ ] C-13 | **Wrong-browser warning** | Inside Instagram, Facebook or WhatsApp: "Open in Safari/Chrome" with copy-link button | MVP | ♻ |
| [ ] C-14 | **Card hold** | Card, Apple Pay, Google Pay. Text: "You're not charged until the call starts." | MVP | ♻ |
| [ ] C-15 | **Waiting screen** | 60-second countdown. On decline/expiry: "No charge" + list of other online lawyers | MVP | ♻ |
| [ ] C-16 | **Video call room** | Timer, 2-minute warning, mute, camera, switch camera, end. Rejoin works. Ends at zero. | MVP | ♻ |

### 1.3 Appointments (prd 5.5–5.7)
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] C-17 | **Booking steps** | Service → mode → lawyer or "any lawyer" → date and time → details → terms → pay. Max one screen per step. | MVP | |
| [ ] C-18 | **Slot picker** | Shows only truly free slots (prd W5 slot rules), in UK time, next 60 days | MVP | |
| [ ] C-19 | **Pay, deposit or free** | Paid = charged now. Deposit = deposit charged now, rest shown as "pay the firm". Free = no card. | MVP | |
| [ ] C-20 | **Fee disclosure line** | Shown on the final step and the receipt (prd 5.8.9) | MVP | |
| [ ] C-21 | **Confirmation** | Screen + email + SMS + calendar file (.ics) with time, mode, address or join link | MVP | |

### 1.4 After booking
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] C-22 | **My booking page** | Opened from a secure email link (no login). Shows details, join button, cancel, reschedule, report a problem. | MVP | ♻ |
| [ ] C-23 | **Cancel / reschedule** | Follows cut-off rules (prd 5.6). Shows refund result before confirming. | MVP | |
| [ ] C-24 | **Report a problem** | Creates a dispute for admin, with the client's message | MVP | ♻ |
| [ ] C-25 | **Review** | After `completed` only. 1–5 stars + optional comment. One per booking. | MVP | ♻ |
| [ ] C-26 | **Legal pages + cookie banner** | Terms, privacy, cookies, complaints, how fees work. Cookie choices saved. | MVP | ♻ |

### 1.5 Later and AI
| ID | Feature | Phase |
|---|---|---|
| [ ] C-27 | Client accounts and booking history | Later |
| [ ] C-28 | Intake form and document upload before a call | Later |
| [ ] C-29 | Follow-up bookings and payments for further work | Later |
| [ ] C-30 | Multi-language interface | Later |
| [ ] C-31 | Waiting list: "tell me when this lawyer is online" | Later |
| [ ] C-32 | AI Legal Help chat, 24/7 (prd 13) | AI |
| [ ] C-33 | AI summary sent to the firm (with consent) | AI |
| [ ] C-34 | "Check my AI answer with a lawyer" | AI |

---

## 2. Firm portal and lawyer app

One web app at `/portal`, installable as a PWA. What a person sees depends on their role.

### 2.1 Joining (prd W1, W2)
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] P-01 | **Firm sign-up** | Firm name, SRA number, owner name, email, phone, password. SRA lookup runs. Clear error if not found/authorised. | MVP | |
| [ ] P-02 | **Onboarding wizard** | 5 steps with progress: profile → offices & areas → insurance + DPA + card → Stripe payouts → submit for review | MVP | ♻ (lawyer wizard) |
| [ ] P-03 | **Waiting for approval screen** | Shows status and what happens next. Rejected → shows reason and "fix and resubmit". | MVP | ♻ |
| [ ] P-04 | **Invite a lawyer** | Owner/admin enters name + email. Email with 7-day link. Resend and cancel invite. | MVP | |
| [ ] P-05 | **Accept invite** | Lawyer sets password, photo, regulator + number, areas, languages, practising certificate + expiry | MVP | |
| [ ] P-06 | **Team page** | List members, role, status. Change role (admin ↔ lawyer). Remove member (future bookings must be moved first). | MVP | |
| [ ] P-07 | **Login, logout, reset password** | Email + password. Reset by email link. | MVP | ♻ |
| [ ] P-08 | **2-step login for owners** | Authenticator app code, required before payouts | MVP | |

### 2.2 Firm set-up (prd 5.2, W3)
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] P-09 | **Firm profile** | Logo, about, offices, areas, languages, VAT note, website, phone | MVP | |
| [ ] P-10 | **Services** | Create, edit, hide, reorder. All fields in prd 5.2. Price checked against min/max. | MVP | |
| [ ] P-11 | **Talk-now prices** | Turn 15/30/60 on/off and set prices for the firm | MVP | ♻ (per lawyer → per firm) |
| [ ] P-12 | **Availability** | Weekly hours per lawyer + time off. Lawyers edit their own; owner/admin edit anyone's. | MVP | |
| [ ] P-13 | **Calendar sync** | Connect Google or Outlook per lawyer. Busy times block slots. Bookings appear in the calendar. | MVP | |
| [ ] P-14 | **Booking settings** | Cut-off (2–48 h), buffer, booking window, minimum notice | MVP | |
| [ ] P-15 | **Booking link + widget** | Copy link `/f/{slug}/book` and a script tag widget. Bookings from them are `firm_link`. | MVP | |
| [ ] P-16 | **Documents** | Upload insurance and certificates with expiry dates. Shows status and days left. | MVP | ♻ |
| [ ] P-17 | **Payouts** | Stripe Express onboarding, status, link to Stripe dashboard. Owner only. | MVP | ♻ (per lawyer → per firm) |
| [ ] P-18 | **Card on file** | Owner adds/changes the card used for fee invoices | MVP | |

### 2.3 Daily use (lawyers)
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] P-19 | **Online / offline switch** | One big switch. Explains why if not allowed (prd 5.3). Auto-offline after 15 min idle. | MVP | ♻ |
| [ ] P-20 | **Incoming request** | Full-screen card: client name, summary, block, price, 60 s countdown, Accept / Decline. Sound + vibration. | MVP | ♻ |
| [ ] P-21 | **Push alerts** | Requests and new bookings arrive with the app closed (web push) | MVP | ♻ |
| [ ] P-22 | **Lawyer call room** | Same room as the client with timer and controls | MVP | ♻ |
| [ ] P-23 | **My day** | Today's bookings in time order with join/call/address buttons | MVP | |

### 2.4 Bookings and money (owner/admin)
| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] P-24 | **Bookings list + calendar** | Filter by lawyer, status, date, source. Day/week calendar view. | MVP | |
| [ ] P-25 | **Booking detail** | Client details, service, payment, source, new client yes/no, fee, timeline | MVP | |
| [ ] P-26 | **Firm actions** | Cancel (auto refund), mark outcome (attended / client didn't come), "Already my client" appeal | MVP | |
| [ ] P-27 | **Dashboard** | This month: bookings, income, new clients, fees, by source. Small charts. | MVP | |
| [ ] P-28 | **Invoices** | List of monthly invoices with PDF download and paid status | MVP | |
| [ ] P-29 | **Export** | Bookings as CSV for any date range | MVP | |
| [ ] P-30 | **Notifications settings** | Which emails/pushes each member gets | MVP | |

### 2.5 Later and AI
| ID | Feature | Phase |
|---|---|---|
| [ ] P-31 | Pro: own domain and branding | Later |
| [ ] P-32 | Pro: reviews widget for the firm's website | Later |
| [ ] P-33 | Pro: reports | Later |
| [ ] P-34 | Clio and LEAP integrations | Later |
| [ ] P-35 | Native iOS and Android apps | Later |
| [ ] P-36 | Reply to reviews | Later |
| [ ] P-37 | AI summary of the client's issue before the call | AI |
| [ ] P-38 | AI call notes (with consent) | AI |

---

## 3. Admin panel

| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] A-01 | **Admin login** | Roles `admin` and `support`. 2-step login required. | MVP | ♻ |
| [ ] A-02 | **Dashboard** | Live calls, today's bookings, firms waiting, open disputes, appeals, revenue this month | MVP | ♻ |
| [ ] A-03 | **Verification queue** | Firms and lawyers waiting. Shows SRA API result and register link. Approve / reject with reason. Tick "confirmed via register contact" required to approve a firm. | MVP | ♻ |
| [ ] A-04 | **Firms** | Search, filter by status. Detail: profile, members, services, documents, bookings, invoices. Suspend / unsuspend with reason. | MVP | |
| [ ] A-05 | **Lawyers** | Search across firms. Detail and suspend. | MVP | ♻ |
| [ ] A-06 | **Bookings** | Search and filter. Detail with full timeline (every status, join/leave times, payments, fee). | MVP | ♻ |
| [ ] A-07 | **Refunds** | Full or partial refund from booking detail. Reason required. Fee reversed in proportion. | MVP | ♻ |
| [ ] A-08 | **Disputes** | List, notes, status (open / waiting / resolved), 24 h and 5-day timers shown | MVP | ♻ |
| [ ] A-09 | **Fee appeals** | List with booking source, client match info, firm note. Accept / reject with reason. | MVP | |
| [ ] A-10 | **Invoices** | All firm invoices, status, retry charge, mark paid, see failed payments | MVP | |
| [ ] A-11 | **Areas of law** | Add, edit, order, crisis flag, blocked flag (personal injury) | MVP | ♻ |
| [ ] A-12 | **Settings** | Fee %, fee minimum, processing fee, price min/max, timers | MVP | ♻ |
| [ ] A-13 | **Legal documents** | Terms, privacy, DPA, firm terms with versions. New version → firms must accept again. | MVP | ♻ |
| [ ] A-14 | **Audit log** | Every admin action and automatic suspension: who, what, when, before/after | MVP | ♻ |
| [ ] A-15 | **Data requests** | Export or delete a client's data by email | MVP | ♻ |
| [ ] A-16 | **Playbook** | Plain-English rules for refunds, disputes and appeals | MVP | ♻ |
| [ ] A-17 | **Email/SMS log** | See every message sent (or faked) with status | MVP | ♻ |
| [ ] A-18 | **Impersonate (read-only)** | See the portal as a firm to help them, read-only, logged | MVP | |
| [ ] A-19 | Pro plans and billing | — | Later | |
| [ ] A-20 | AI answer review queue | — | AI | |
| [ ] A-21 | AI trusted source library | — | AI | |

---

## 4. System (behind the scenes)

| ID | Feature | Done when | Phase | Port |
|---|---|---|---|---|
| [ ] S-01 | **Booking status machine** | One function decides every status change (prd 6). Illegal moves throw. Fully tested. | MVP | ♻ |
| [ ] S-02 | **Talk-now timers** | 60 s request expiry, 3 min join, auto-end, 2-min warning — run on the server (BullMQ) | MVP | ♻ |
| [ ] S-03 | **Presence** | Online/busy/offline with Redis, idle timeout 15 min | MVP | ♻ |
| [ ] S-04 | **Real-time updates** | Socket.IO for requests, accept, join, call start/end, new bookings | MVP | ♻ |
| [ ] S-05 | **Slot engine** | One function returns free slots (prd W5). No double booking: DB constraint + lock. Tested. | MVP | |
| [ ] S-06 | **Fee engine** | One function decides source, new client, fee type and amount (prd 5.8). Tested with a table of cases. | MVP | |
| [ ] S-07 | **Payments** | Stripe Connect per firm: hold + capture (talk now), charge (appointments), refunds, application fees. Fake mode without keys. | MVP | ♻ |
| [ ] S-08 | **Monthly invoicing** | 1st of month: build invoices, email, charge card, retries on day 3 and 7, hide firm if unpaid | MVP | |
| [ ] S-09 | **Video** | Daily rooms for talk now and video appointments. Join/leave webhooks. Fake mode without keys. | MVP | ♻ |
| [ ] S-10 | **Reminders and outcome jobs** | 24 h / 1 h reminders, auto "attended" after 48 h | MVP | |
| [ ] S-11 | **SRA API client** | Lookup by SRA number + daily sync. Fake mode with demo data without a key. | MVP | |
| [ ] S-12 | **Compliance job** | Daily 03:00: expiry reminders (30 and 7 days), auto-suspend, alerts | MVP | ♻ |
| [ ] S-13 | **Calendar sync** | Google + Outlook OAuth, read busy times, write events, refresh tokens. Fake mode. | MVP | |
| [ ] S-14 | **Email** | Templates for every event in prd 8. SMTP or provider; logged + stored without keys. | MVP | ♻ |
| [ ] S-15 | **SMS** | Confirmations and reminders. Provider key or fake mode (logged + stored). | MVP | |
| [ ] S-16 | **Web push** | VAPID push to lawyer devices. Fake mode logs. | MVP | ♻ |
| [ ] S-17 | **Consent records** | Store terms version, time, IP for clients and firms | MVP | ♻ |
| [ ] S-18 | **Error monitoring + health check** | Sentry (optional key) and `/health` endpoint | MVP | ♻ |
| [ ] S-19 | Pro plan subscriptions | — | Later | |
| [ ] S-20 | Integrations API | — | Later | |
| [ ] S-21 | AI service: grounded answers, safety filter, logs (prd 13) | — | AI | |

---

## 5. Key rules at a glance (from prd)

| Rule | Value |
|---|---|
| Talk-now blocks | 15, 30, 60 min |
| Lawyer must accept in | 60 seconds |
| Both must join in | 3 minutes |
| Call warning | 2 minutes left |
| Idle → offline | 15 minutes |
| Cancel cut-off | 24 h default (2–48 h) |
| Reminders | 24 h and 1 h before |
| Auto "attended" | 48 h after a phone / in-person appointment |
| Fee appeal window | 14 days |
| New-client fee | max(20% × price, £25) — admin setting |
| Processing fee | £1 on paid firm-link bookings — admin setting |
| Invoice day | 1st of the month, retries day 3 and 7 |
| Document reminders | 30 and 7 days before expiry |
| Money | GBP, integers in pence |

---

## 6. Milestones (build order)

```mermaid
flowchart LR
  M0[M0 Setup] --> M1[M1 Data + auth]
  M1 --> M2[M2 Firm onboarding + verification]
  M2 --> M3[M3 Services, availability, firm page]
  M3 --> M4[M4 Bookings + payments]
  M4 --> M5[M5 Talk now + video]
  M5 --> M6[M6 Fee engine + invoices]
  M6 --> M7[M7 Notifications + calendar]
  M7 --> M8[M8 Admin complete]
  M8 --> M9[M9 Polish + go-live]
```

| # | Milestone | Features | Done when |
|---|---|---|---|
| M0 | Setup | repo, CI, design system | `pnpm dev` runs web + API, CI green, empty pages for every screen |
| M1 | Data + auth | database, roles, P-07, P-08, A-01 | All tables migrated, seed data, every role can log in |
| M2 | Firm onboarding + verification | P-01–P-06, P-16, P-17, P-18, S-11, A-03, A-04, A-05 | A seeded firm can sign up, be verified, invite and get a lawyer approved |
| M3 | Services, availability, firm page | P-09–P-15, S-05, C-01–C-09 | A client can see a firm page with services and free slots |
| M4 | Bookings + payments | C-17–C-23, S-01, S-07, P-23–P-26 | A client can book, pay, cancel, reschedule; firm sees it |
| M5 | Talk now + video | C-10–C-16, P-19–P-22, S-02–S-04, S-09 | Full talk-now call works end to end in fake and test modes |
| M6 | Fee engine + invoices | S-06, S-08, P-27–P-29, A-09, A-10, C-20 | Fees are right for every case in the test table; invoices charge |
| M7 | Notifications + calendar | S-10, S-13–S-16, P-30, C-21 | Every event in prd 8 sends the right message |
| M8 | Admin complete | A-02, A-06–A-08, A-11–A-18, C-24, C-25, S-12, S-17 | Admin can run the pilot without touching the database |
| M9 | Polish + go-live | C-26, S-18, accessibility, speed, deploy | Quality targets in prd 11 met, deployed with live keys |
