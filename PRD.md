# PRD — Get A Lawyer

> One place where UK law firms show their services and prices, take bookings and instant video calls, and pay **only when we bring them a new client**.

Owner: SETS Tech · Version: 1.1 · Date: 9 December 2026
Related files: `features.md` (every feature with "done when"), `CLAUDE.md` (how we build). Claude writes `plan.md` and `ASSUMPTIONS.md` from these.

**What changed in 1.1:** individual lawyers can join on their own ("individual account"); firms and lawyers regulated by the **IAA, CILEx Regulation and BSB** can join, not only the SRA; every account gets an identity match and a register re-check; a new `platform_verifier` role with conflict-of-interest rules. See 5.10, 5.13, W1, W1b and W11. Build this after the phases already in `plan.md`.

---

## 1. What we are building

Get A Lawyer is a **marketplace and booking system for law firms**. It is **not a law firm** and never gives legal advice itself (the AI in Stage 3 gives general legal information only — see section 13).

- A **member of the public** finds a verified firm, then either **talks now** (instant video call with a lawyer who is online) or **books an appointment** (video, phone or in person).
- A **law firm** gets a polished page with its services and fixed prices, a booking system, a lawyer app with alerts, and a booking link for its own website.
- The firm **pays nothing up front**. We charge a **new-client fee** only when we bring the firm a new client who uses the service.

### The idea in one picture

```mermaid
flowchart LR
  C[Member of the public] -- "talks now or books" --> G[Get A Lawyer]
  G -- "new client" --> F[Law firm]
  F -. "new-client fee" .-> G
  F -- "legal advice" --> C
```

---

## 2. Stages

| Stage | Name | What it adds |
|---|---|---|
| **1 · MVP** | Firm hub pilot | Firm accounts, verified firm pages, services and prices, talk now, bookings, fee engine, admin |
| **2 · Growth** | After the pilot | Pro plan (own domain, branding, reports), intake forms, documents, follow-up work, client accounts, integrations, native apps |
| **3 · AI Lawyer** | AI Legal Help | 24/7 AI legal information with official sources, hand-off to a real firm, AI summaries for firms |

**Build Stage 1 only.** Stages 2 and 3 are here so the data model leaves room for them — don't build them.

---

## 3. Words we use (glossary)

Use these exact words in code, UI and docs.

| Word | Meaning |
|---|---|
| **Firm** | The paying customer: one account on Get A Lawyer. Its `accountType` is `firm` (a law firm or IAA-registered organisation with a team) or `individual` (one lawyer working alone). |
| **Individual account** | A firm of one: the same person is the owner and the only lawyer. Cannot invite other members. |
| **Regulator** | Who authorises the firm or lawyer: `sra` (solicitors), `bsb` (barristers), `cilex` (CILEx Regulation) or `iaa` (Immigration Advice Authority). |
| **Register** | The regulator's free public list: SRA Solicitors Register, BSB Barristers' Register, CILEx Authorised Practitioners Directory (and Authorised Entity Directory for firms), IAA Adviser Register. |
| **Firm member** | A person who works for a firm and has a login. Role: `owner`, `admin` or `lawyer`. |
| **Lawyer** | A firm member who gives advice and takes calls: a solicitor, barrister, CILEx lawyer or IAA adviser. Has a regulator and a regulator number. |
| **Verifier** | Platform staff (`platform_verifier`) who check firms and lawyers against the registers. Sees verification data only. |
| **Client** | A member of the public. No account, no password. Identified by email + phone. |
| **Service** | Something a firm sells, e.g. "Spouse visa consultation, 30 min, £90". |
| **Booking** | One client getting one service from one firm. Covers **both** talk-now calls and appointments. |
| **Talk now** | A booking of type `instant`: the client calls an online lawyer straight away. |
| **Appointment** | A booking of type `scheduled`: the client picks a future time. |
| **Source** | Where the booking came from: `marketplace` (our site, SEO pages, AI) or `firm_link` (the firm's own link or widget). |
| **New client** | A client with no earlier booking at this firm (cancelled bookings don't count). |
| **New-client fee** | What the firm pays us for a new client from the marketplace. |
| **Processing fee** | A small fee on `firm_link` bookings to cover Stripe and video costs. |

---

## 4. Users and roles

| User | App | What they do |
|---|---|---|
| Client (public) | Client website | Find a firm, talk now or book, pay, join the call, review |
| Firm owner | Firm portal | Everything for the firm: profile, services, prices, members, payouts, billing |
| Individual lawyer | Firm portal + lawyer app | Owner and lawyer in one login. Everything a firm owner does except inviting members, plus going online and taking calls. |
| Firm admin (front desk) | Firm portal | Manage bookings, services, availability for all lawyers. No payouts or billing. |
| Lawyer | Lawyer app (same portal, installable PWA) | Go online, accept calls, see own bookings and calendar |
| Platform admin (SETS Tech) | Admin panel | Verify firms and lawyers, refunds, disputes, fee appeals, settings |
| Platform support | Admin panel | Read everything, handle disputes. Cannot change settings or refund. |
| Platform verifier | Admin panel | Verification queue, re-checks, firm and lawyer profiles, documents. **Cannot** see bookings, clients, income, fees, invoices, disputes or appeals, and cannot impersonate. |

**One person = one login.** A lawyer belongs to **one firm** in the MVP. An individual account that wants to add colleagues signs up again as a `firm`.

---

## 5. Business rules

All rules live in the API. **The browser is never trusted** for prices, status, time or money.

### 5.1 Money basics
- Currency **GBP**. All amounts stored as **integers in pence**.
- **Price shown = price paid.** No hidden client fees. Prices include VAT where the firm charges VAT (the firm says so on its profile).
- Payments use **Stripe Connect (Express)**. **One connected account per firm**. We use **destination charges** with an **application fee** = our fee. SETS Tech never holds client money.

### 5.2 Services and prices
- A firm creates **services**. Each service has: name, area of law, short description, duration (15–120 min, steps of 15), modes allowed (`video`, `phone`, `in_person`), price type (`paid`, `free`, `deposit`), price, deposit amount, which lawyers can deliver it, and price-transparency fields (what's included, what's not, key stages, typical timescale, VAT note).
- **Talk-now prices** are set by the firm for **15, 30 and 60-minute blocks**, the same for all its lawyers. Each block can be turned on or off.
- Every price must be between the **platform minimum and maximum** (admin settings).

### 5.3 Lawyer presence (talk now)
- Statuses: `online`, `busy`, `offline`.
- A lawyer can go **online** only if: the firm is **approved**, the lawyer is **approved**, the firm's **payouts are ready**, and the lawyer's documents are **in date**.
- When a request arrives the lawyer becomes `busy` (no second request).
- After the call, or when a request is declined or expires, the lawyer goes back to `online`.
- **15 minutes** with the app closed or idle → set `offline` automatically.

### 5.4 Talk-now rules (type `instant`)
1. Client picks an online lawyer and a block (15/30/60), writes a short summary, gives name, email, phone, accepts terms.
2. Payment is a **card hold** (not a charge).
3. Lawyer has **60 seconds** to accept. No answer or decline → hold released, client sees other online lawyers.
4. Accepted → private video room. Both have **3 minutes** to join. If not → `no_show_firm` (lawyer missing) or `no_show_client` (client missing). Either way the **hold is released, no charge**.
5. When **both** have joined → call starts, **payment captured**, timer starts.
6. Warning at **2 minutes left**. Call **ends automatically at zero**. Timer never pauses. People can rejoin until the end time.

### 5.5 Appointment rules (type `scheduled`)
1. Client picks a service, a mode, a lawyer (or "any lawyer") and a free time slot.
2. **Paid** service → card **charged at booking**. **Deposit** service → deposit charged at booking, rest paid to the firm directly. **Free** service → no payment.
3. Booking is `confirmed` straight away (no manual approval in MVP).
4. Reminders: email + SMS **24 hours** and **1 hour** before.
5. **Video** appointments use the same video room as talk now. The room opens 10 minutes before the start time. It ends at the booked end time.
6. **Phone** appointments: the lawyer calls the client's number. **In-person**: at the firm office shown on the booking.
7. After a phone or in-person appointment the firm marks the outcome: **Attended** or **Client didn't come**. If the firm does nothing within **48 hours**, it is marked **Attended** automatically.

### 5.6 Cancel and reschedule
- Client can cancel or reschedule **for free up to the firm's cut-off** (default **24 hours**, firm can set 2–48 hours). Full refund.
- After the cut-off: client cancels → **no refund** on paid bookings (deposit kept).
- Firm cancels at any time → **full refund**, automatic, client gets an email with a link to rebook.
- Reschedule = cancel + new booking, done as one action, same payment moved over.

### 5.7 No-shows
| Who didn't come | Talk now | Appointment |
|---|---|---|
| Lawyer / firm | Hold released, no charge | Full refund, automatic |
| Client | Hold released (MVP: no charge for talk now) | Paid: no refund. Free: nothing. |

The system knows who joined a **video** room. For phone and in-person, the firm marks the outcome (5.5.7). A client can report "the lawyer didn't turn up" from their booking page → creates a **dispute** for admin.

### 5.8 Fees (the fee engine)
The fee is decided **once, when the booking is created**, and stored on the booking.

```mermaid
flowchart TD
  A[Booking created] --> B{Source?}
  B -- firm_link --> P[Processing fee only]
  B -- marketplace --> N{Client booked this firm before?}
  N -- yes --> R[Returning client: no fee]
  N -- no --> F["New-client fee = max(fee % × price, fee minimum)"]
```

Rules:
1. **Source** is set when the booking is created and never changes. A booking made through the firm's link `/f/{firmSlug}/book` or the widget is `firm_link`. Everything else is `marketplace`.
2. **New client** = no earlier booking (any status except `cancelled`) at this firm with the same email **or** the same phone number.
3. **New-client fee** = the larger of (fee % × booking price) and the fee minimum. Default **20%** and **£25** (admin settings, decisions not final).
4. **Processing fee** = admin setting (default **£1**) on paid `firm_link` bookings. £0 on free `firm_link` bookings.
5. **When the fee is earned:** only if the firm keeps the client's money (`completed`, or client no-show on a paid booking) or, for free bookings, when `completed`. If the booking is cancelled or refunded, **no fee**.
6. **How we collect it:**
   - Paid bookings: as the Stripe **application fee**, up to the booking price.
   - Anything left over (free bookings, or a fee bigger than the price): added to the firm's **monthly invoice**, charged to the firm's **card on file** on the 1st of the month.
7. Failed invoice payment → retry after 3 and 7 days. Still unpaid → firm **hidden from the marketplace** until paid (its own link still works).
8. **Fee appeal:** the firm can tap "Already my client" on a booking within **14 days**. Admin checks and decides. If accepted, the fee is removed or refunded.
9. Every booking shows the client one plain line: *"Get A Lawyer is paid a fee by the firm when it gets a new client through this site."* (SRA disclosure.)

### 5.9 Refunds and disputes
- **Full refund:** lawyer/firm no-show, video failure caused by the platform, firm cancels, confirmed misconduct.
- **No refund:** only because the client didn't like the advice after a completed call.
- Refunds are done by admin (or automatically where the rules say so). A refund reverses our fee in proportion.
- Disputes: acknowledged within **24 hours**, resolved within **5 working days**.

### 5.10 Verification and compliance
**Who can sign up:**
- A **firm** (`accountType = firm`) signs up; its lawyers join by **invitation**.
- An **individual lawyer** (`accountType = individual`) signs up on their own. They are owner and lawyer in one.
- Nobody goes live until a verifier or admin has **approved** them. There is no automatic approval.

**Who is allowed, by regulator:**

| Regulator | Firm account | Individual account | Must be true on the register |
|---|---|---|---|
| `sra` | Yes (SRA-authorised firm) | Yes, only an **SRA-regulated freelance** solicitor | Firm: authorised. Solicitor: practising, and "SRA-regulated freelance" for an individual account |
| `bsb` | No (MVP) | Yes, only a **Public Access** barrister | Practising, Public Access authorised, no current suspension |
| `cilex` | Yes (CILEx Authorised Entity) | Yes (Chartered Legal Executive or CILEX Practitioner authorised to practise on their own) | Listed in the directory, authorised for the areas they offer |
| `iaa` | Yes (IAA-registered organisation, incl. a sole trader) | No: the IAA registers organisations, so a sole adviser joins as a firm with one lawyer | Organisation registered; each adviser named at a level |

Lawyers invited into a firm can be any of the four types, each checked on their own register.

**The four checks (all needed before approval):**
1. **Register check.** The verifier opens the register link the admin panel builds for that regulator and number, and ticks what they saw: name matches, practising / registered, the condition in the table above, no current suspension or disciplinary bar. SRA firms and SRA solicitors also get the **SRA data API** result shown automatically (use the API's freelance field where it has one). BSB, CILEx and IAA checks are manual in the MVP.
2. **Contact check.** The verifier confirms by calling or emailing the **contact details on the register**, never the details the applicant typed.
3. **Identity check.** The name on the applicant's **Stripe-verified payout account** must match the name on the register (shown side by side). For an individual account this is the lawyer. For a firm it is the owner, and each invited lawyer is covered by checks 1 and 2 plus the firm owner confirming they work there.
4. **Video check (individual accounts only).** A short video call with the verifier, camera on, showing photo ID that matches the register name. The verifier ticks "Video check done". No recording.

**Area-of-law limits by regulator:**
- **Immigration and asylum** services can only be delivered by: an IAA adviser at or above the service's **required IAA level** (1, 2 or 3) and in the right **category** (`immigration` and/or `asylum_protection`); a solicitor; a Public Access barrister; or a CILEx lawyer whose directory entry shows immigration authorisation.
- A firm's IAA level and categories cap what its advisers can offer. Services above that level can't be created.
- IAA firms and IAA-only advisers can offer **immigration and asylum services only**.
- **Personal injury** stays a blocked area of law for everyone (referral fee ban).

**Documents and staying valid:**
- Every account uploads **professional indemnity insurance** (with expiry). Individual accounts must show their own cover: a freelance solicitor can't rely on a firm's policy.
- Each lawyer uploads their **practising certificate or registration proof** (with expiry).
- Reminder **30 days** and **7 days** before expiry. On expiry → automatic **suspension** (hidden, can't go online, no new bookings; existing bookings stay).
- **Daily SRA sync** at 03:00 for SRA firms and SRA solicitors: no longer authorised (or no longer freelance, for an individual account) → suspend and alert admin.
- **Re-check every 90 days** for BSB, CILEx and IAA accounts and lawyers: the system creates a re-check task. The verifier repeats check 1. If it fails → suspend with reason. Overdue tasks show in red on the admin dashboard.
- Every approval, rejection, check tick, re-check and suspension is written to the **audit log** with who did it.

### 5.11 Safety
- Every page footer: *"If you or someone else is in immediate danger, call 999."*
- Areas with a **crisis flag** (Family, Criminal) show a tick box before payment: *"I understand this service is not for emergencies."*
- "Marketplace, not a law firm" wording on home page, booking flow and receipts.

### 5.12 Data protection
- The **firm is the data controller** of its client data; Get A Lawyer is the **processor**. Firms accept the **Data Processing Agreement** at sign-up.
- Client data is never used for marketing or for SETS Tech sales.
- Consent records: which terms version, when, IP address.
- Clients can ask for export or deletion (admin tool).
- Video calls are **never recorded** in the MVP.

### 5.13 Conflicts of interest (platform staff)
Platform staff may also run or work for a firm on Get A Lawyer. Firms must be able to trust that their data isn't seen by a competitor.
- Every platform user has an optional **linked firm** (the firm they own or work for), set by an admin.
- A staff member **can't act on their linked firm**: no approval, rejection, check tick, re-check, suspension, refund, dispute or fee-appeal decision. The API returns 403 and the queue shows "Needs another verifier".
- `platform_verifier` sees verification data only (5.10): firm and lawyer profiles, register numbers, register contact details, documents. **Never** bookings, client details, income, fees or invoices of any firm.
- Verifiers accept a short **confidentiality and conflict declaration** (versioned, like other legal documents) before their first login. Verification data is used only to verify; never for sales, marketing or a staff member's own firm.
- Firms see a line in the firm terms: who verifies them, and that verifiers can't see their bookings or clients.
- Every page a verifier opens about a firm is written to the audit log.

---

## 6. Booking statuses (one status list for everything)

```mermaid
stateDiagram-v2
  [*] --> requested: talk now
  [*] --> confirmed: appointment booked
  requested --> confirmed: lawyer accepts
  requested --> declined: lawyer declines
  requested --> expired: 60 s pass
  confirmed --> in_progress: both joined / start time
  confirmed --> cancelled: client or firm cancels
  confirmed --> no_show_client
  confirmed --> no_show_firm
  in_progress --> completed
  completed --> refunded: admin refund
  no_show_client --> refunded: admin refund
```

| Status | Means |
|---|---|
| `requested` | Talk now: waiting for the lawyer (max 60 s) |
| `confirmed` | Talk now accepted, or appointment booked |
| `in_progress` | Call or appointment happening |
| `completed` | Finished normally |
| `declined` | Lawyer said no |
| `expired` | Lawyer didn't answer in 60 s |
| `cancelled` | Cancelled by client or firm before it started |
| `no_show_client` | Client didn't come |
| `no_show_firm` | Lawyer/firm didn't come |
| `refunded` | Money returned after the fact (full or partial) |

Only the moves in the diagram are allowed. The API rejects every other move.

---

## 7. Workflows

Each workflow lists the steps in order. "System" means the API does it automatically.

### W1. Firm joins
```mermaid
flowchart LR
  A[1 Sign up: firm, regulator + number, owner] --> B[2 System: SRA API lookup, if SRA]
  B --> C[3 Owner: profile, offices, areas, languages]
  C --> D[4 Owner: insurance upload, DPA, card on file]
  D --> E[5 Owner: Stripe payouts set-up]
  E --> F[6 Verifier: register, contact, identity checks]
  F --> G[7 Firm is live]
```
1. Owner picks **"I'm a firm"**, then the regulator (`sra`, `cilex` or `iaa`), and enters firm name, regulator number, own name, email, phone, password. IAA firms also enter their **level** and **categories**.
2. SRA: system looks up the number; not found or not authorised → stop with a clear message. CILEx / IAA: no automatic lookup, goes to the verifier.
3. Owner completes the profile: logo, about, offices, areas of law, languages, VAT note. Areas are limited by regulator (5.10).
4. Owner uploads insurance (with expiry), accepts the DPA and firm terms, adds a card for fees.
5. Owner connects Stripe payouts (Stripe Express onboarding). This gives the verified name for the identity check.
6. A verifier (not linked to this firm, 5.13) does checks 1–3 from 5.10 in the **verification queue**, then **approves** or **rejects** (reason required).
7. Approved firm is live. Its page shows once it has at least one service and one approved lawyer.

### W1b. Individual lawyer joins
```mermaid
flowchart LR
  A[1 Sign up: I'm an individual lawyer] --> B[2 Regulator + number]
  B --> C[3 Profile, areas, insurance, certificate]
  C --> D[4 Stripe payouts]
  D --> E[5 Book video check]
  E --> F[6 Verifier: register, contact, identity, video]
  F --> G[7 Live]
```
1. Lawyer picks **"I'm an individual lawyer"**, then the regulator (`sra`, `bsb` or `cilex`; IAA advisers are sent to the firm sign-up with a short explanation), regulator number, name, email, phone, password.
2. SRA: system looks up the number; if the register doesn't show **SRA-regulated freelance**, stop with a clear message ("Individual accounts are for freelance solicitors. If you work for a firm, ask it to invite you."). BSB: lawyer ticks "I am a Public Access barrister", checked by the verifier.
3. Lawyer completes one combined profile: photo, about, office or "remote only", areas, languages, VAT note, own insurance, practising certificate (with expiry), DPA and terms, card for fees.
4. Lawyer connects Stripe payouts.
5. Lawyer picks a time for the **video check** from the verifiers' free slots (uses the normal slot system, no payment).
6. Verifier does all four checks (5.10), then approves or rejects with a reason.
7. Approved → firm page and lawyer profile are the same page. The lawyer can go online and take bookings.

### W2. Firm adds a lawyer
1. Owner or admin enters the lawyer's name and email → invite email (link valid 7 days).
2. Lawyer sets a password, adds photo, **regulator and number** (IAA: level and categories; BSB: Public Access), languages, areas, practising certificate or registration proof (with expiry).
3. Owner confirms "This person works for us". A verifier does checks 1 and 2 (5.10) for the lawyer and **approves** or **rejects**.
4. Not available to individual accounts.
5. Lawyer installs the app and turns on push alerts.

### W3. Firm sets up services and availability
1. Owner/admin creates services (5.2) and talk-now prices.
2. Each lawyer has **weekly working hours** and **time off**. Owner/admin can edit any lawyer's; a lawyer can edit their own.
3. Optional: connect **Google or Outlook calendar**. Busy times there block slots; new bookings are added there.
4. Firm settings: cut-off time (5.6), buffer between appointments (default 0), how far ahead clients can book (default 60 days), minimum notice (default 2 hours).
5. Firm copies its **booking link** and **widget code** for its own website.

### W4. Client talks now
```mermaid
flowchart TD
  A[Pick online lawyer] --> B[Choose 15/30/60 + summary]
  B --> C[Details + terms + crisis tick if needed]
  C --> D[Camera/mic check]
  D --> E[Pay: card HOLD]
  E --> F{Lawyer accepts in 60 s?}
  F -- no --> G[Hold released, show other lawyers]
  F -- yes --> H{Both join in 3 min?}
  H -- no --> I[No-show, hold released]
  H -- yes --> J[Call starts, card charged, timer]
  J --> K[Ends at zero, receipt, review]
```

### W5. Client books an appointment
```mermaid
flowchart TD
  A[Firm page or directory] --> B[Pick service]
  B --> C[Pick mode + lawyer or 'any lawyer']
  C --> D[Pick a free slot]
  D --> E[Details + terms + fee disclosure]
  E --> F{Price type}
  F -- paid --> G[Card charged]
  F -- deposit --> H[Deposit charged]
  F -- free --> I[No payment]
  G --> J[Confirmed: email + SMS, calendar invite]
  H --> J
  I --> J
  J --> K[Reminders 24 h and 1 h]
  K --> L[Appointment]
  L --> M[Outcome: attended or no-show]
  M --> N[Receipt + review request]
```
**Slot rules:** a slot is free when the lawyer is working, not on time off, not busy in their linked calendar, has no other booking (plus buffer), and the start is at least the minimum notice from now and within the booking window. "Any lawyer" = any lawyer who delivers the service and is free; the system picks the one with the fewest bookings that day.

### W6. Client changes or cancels
1. Client opens **My booking** (secure link from email, no login).
2. Before the cut-off: **Reschedule** or **Cancel** (full refund).
3. After the cut-off: Cancel shows "No refund" clearly before confirming.
4. Firm gets an email and an app notification. The calendar event is updated.

### W7. Fees and firm billing (monthly)
1. Each booking stores: `source`, `isNewClient`, `feeType` (`new_client` / `processing` / `none`), `feeAmount`, `feeStatus` (`pending` / `earned` / `void` / `appealed`).
2. When the booking ends, the system sets `feeStatus` to `earned` or `void` (5.8.5).
3. Earned fees taken as application fees are marked **collected**.
4. On the 1st of each month the system makes an **invoice** for the rest, emails it, and charges the firm's card.
5. Firm dashboard shows: bookings, income, fees this month, each booking's source and fee.

### W8. Fee appeal
1. Firm taps **"Already my client"** on a booking (within 14 days), adds a note.
2. Admin sees it in the **appeals** list with both sides: booking source, client email/phone, firm note.
3. Admin accepts (fee removed/refunded) or rejects (reason). Firm is emailed. Logged.

### W9. Refunds and disputes
1. Client reports a problem from **My booking**, or admin opens a dispute.
2. Admin sees the full booking timeline (every status change, join/leave times).
3. Admin refunds (full/partial) or closes with a reason. Client and firm are emailed.

### W10. Compliance (daily, automatic)
1. 03:00 every day: check document expiry dates and SRA status (firms and SRA solicitors, including freelance status for individual accounts).
2. 30 days and 7 days before expiry: reminder emails.
3. Expired or no longer authorised: suspend, email firm and admin, log it.
4. Create **re-check tasks** for BSB, CILEx and IAA accounts and lawyers last checked 90 days ago.
5. New valid document uploaded → verifier re-approves → suspension lifted.

### W11. Register re-check (every 90 days, BSB / CILEx / IAA)
1. Task appears in the verifier's **Re-checks** list, oldest first. Tasks for a verifier's linked firm are hidden from them.
2. Verifier opens the register link and ticks the same items as check 1.
3. Still valid → task closed, next re-check in 90 days. Not valid → suspend with reason, email the firm, log it.
4. Task not done after 14 days → shown in red on the admin dashboard.

---

## 8. Notifications

| Event | Client | Lawyer | Firm owner/admin | Platform admin |
|---|---|---|---|---|
| Talk-now request | — | Push + sound | — | — |
| Booking confirmed | Email + SMS + calendar invite | Push + email | Email | — |
| Reminder (24 h, 1 h) | Email + SMS | Push | — | — |
| Booking cancelled / rescheduled | Email | Push + email | Email | — |
| Call / appointment finished | Receipt email + review link | — | — | — |
| No-show | Email | Email | Email | — |
| Refund | Email | — | Email | — |
| Firm or individual signs up | — | — | Welcome email | Email + queue |
| Video check booked (individual) | — | Email + calendar invite | — | Email + calendar invite (verifier) |
| Re-check failed → suspended | — | Email | Email | Email |
| Approved / rejected | — | Email | Email | — |
| Document expiring / expired | — | Email | Email | Email on expiry |
| Monthly invoice | — | — | Email | — |
| Fee appeal decided | — | — | Email | — |

Until go-live, email and SMS go to the log (and a `messages` table admin can read). Real sending is added at go-live.

---

## 9. Screens

**Client website:** Home · Directory (firms + online lawyers) · Area-of-law page · Firm page · Lawyer profile · Talk now (steps) · Book (steps) · Device check · Payment · Waiting · Call room · Thank you + review · My booking (secure link) · Legal pages · 404

**Firm portal / lawyer app:** Sign up (choose "I'm a firm" or "I'm an individual lawyer", then regulator) · Book video check (individual) · Login · Firm onboarding wizard · Accept invite · Dashboard (online switch for lawyers) · Incoming request · Call room · Bookings (list + calendar) · Booking detail · Services · Talk-now prices · Availability · Team · Firm profile · Documents · Payouts · Billing & invoices · Booking link & widget · Settings

**Admin panel:** Login · Dashboard · Verification queue (checklist per regulator) · Re-checks · Verifier availability · Staff (roles, linked firm) · Firms · Firm detail · Lawyers · Bookings · Booking detail (timeline) · Disputes · Fee appeals · Invoices · Areas of law · Legal documents · Settings · Audit log · Playbook

---

## 10. Design

- Calm, trustworthy, modern. Feels like a banking app, not a legal website.
- **Mobile first.** Every client screen works one-handed on a phone.
- One main action per screen. Big tap targets. Short forms.
- Price first. Always say clearly when the card is held, charged or not charged.
- Light and dark mode. **WCAG 2.2 AA.**
- shadcn/ui + Tailwind, one shared design system. UK English everywhere.

---

## 11. Quality targets

- Public pages load in under 2 seconds on 4G.
- Lawyer gets a talk-now alert within 5 seconds.
- Video works on the latest Safari (iOS) and Chrome (Android, desktop).
- No payment captured unless the call started (talk now).
- No double bookings, ever (database constraint + lock).
- Every money, fee, booking and permission rule in section 5 has a test.

---

## 12. Pilot success measures

- 10+ verified firms live, at least 2 areas of law
- 80% of talk-now requests accepted within 60 seconds
- Under 5% of paid bookings refunded
- Under 3% of video calls with problems
- Average rating 4.5+
- Fee appeals under 10% of new-client fees
- Cost to win a new paying client tracked by channel

---

## 13. Stage 3: AI Legal Help (do not build in Stage 1)

**What it does:** a 24/7 chat that explains a person's situation, rights, options, deadlines and next steps in plain English (and community languages), with links to official sources, and hands them to a real firm (talk now or book) with a summary.

```mermaid
flowchart TD
  A[Client asks] --> B{Crisis or danger?}
  B -- yes --> C[Stop: 999 + helplines]
  B -- no --> D[AI asks a few questions, finds area + urgency]
  D --> E{Personal immigration advice needed?}
  E -- yes --> F[General GOV.UK info only + talk to a regulated firm]
  E -- no --> G[Answer from trusted sources, with links]
  G --> H[Talk now / Book / Save answer]
  F --> H
```

**Rules the AI must follow:**
1. Always says it is AI, not a lawyer. Human help is one tap away.
2. **No personal immigration advice** — that is a criminal offence unless regulated. General GOV.UK information only, then a regulated firm.
3. Answers only from a **trusted source library** (GOV.UK, legislation.gov.uk, official guidance), with links. Never cites a case it cannot verify.
4. Crisis, violence or self-harm signs → stop and show 999 and helplines.
5. Never does reserved work (court representation, litigation, probate, reserved documents).
6. Shares a summary with a firm **only with consent**. Chats are never used to train models.
7. Qualified lawyers sample and review answers; flagged answers fix the source library.
8. AI-sourced bookings count as `marketplace`.
9. Solicitor sign-off on wording, limits and terms before launch.

---

## 14. Open decisions (defaults used until decided)

| Decision | Default in the code |
|---|---|
| New-client fee % and minimum | 20%, £25 (admin setting) |
| Processing fee on firm-link bookings | £1 (admin setting) |
| Price min / max | £0 / £500 per booking (admin setting) |
| Cancel cut-off | 24 hours (firm can set 2–48) |
| Pilot areas of law | Immigration, Family, Employment, Housing |
| Allow sole practitioners | Yes: SRA sole-practice firms and IAA sole traders as a firm with one lawyer; freelance solicitors, Public Access barristers and CILEx lawyers as an individual account |
| BSB chambers / entities as firm accounts | No in MVP (barristers join as individuals) |
| Re-check interval for BSB, CILEx, IAA | 90 days (admin setting) |
| Video check for firm owners too | No (individual accounts only) |
| Paid ranking | No |

**Before go-live (not code):** solicitor review of fee model, firm terms, client terms, DPA and disclosure wording; ICO registration; DPAs with Stripe, Daily, hosting, email and SMS providers.
