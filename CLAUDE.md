# CLAUDE.md — how we build Get A Lawyer

Read this first, every session. Then read `prd.md` (what and why) and `features.md` (every feature, with "done when").

## 1. The one rule

**Keep it simple.** Every function does one thing, has a clear name, and can be understood in one read. If a reviewer can't explain a workflow in 5 plain sentences, it is too complex — split it.

## 2. Source of truth

| File | Holds | Who changes it |
|---|---|---|
| `prd.md` | Business rules, workflows, statuses | Only when the owner agrees. Ask first. |
| `features.md` | Feature list, "done when", milestones | Tick `[x]` when a feature is done and tested |
| `CLAUDE.md` | How we build | Only when the owner agrees |
| `docs/decisions.md` | Short log of decisions made while building | Add a line for every decision |

- If code and `prd.md` disagree, **prd.md wins**. Fix the code or ask.
- If something is missing or unclear in `prd.md`, **stop and ask**. Don't invent business rules.
- Only build `MVP` features. Never build `Later` or `AI` features unless asked.

## 3. Stack

| Part | Tech | Folder |
|---|---|---|
| Web (client site, portal, admin) | Next.js 16, React 19, TypeScript, Tailwind v4, shadcn/ui | `apps/web` |
| API | NestJS 12, Prisma 7, PostgreSQL 18, Redis, BullMQ, Socket.IO | `apps/api` |
| Shared | Zod schemas, enums, types, constants | `packages/shared` |
| Config | ESLint, tsconfig, Prettier | `packages/config` |
| Monorepo | pnpm 10 workspaces + Turborepo, Node 24 | root |
| Providers | Stripe Connect (Express), Daily (video), SRA data API, Google + Microsoft calendar, SMTP email, SMS provider, web push (VAPID), Sentry | behind adapters in `apps/api/src/providers` |

The old repo `ToukirOfficial/getalawyer` uses the same stack and already has the talk-now flow, presence, timers, Stripe hold/capture, Daily video, PWA push, admin basics. When `features.md` marks a feature ♻, read the old code first and adapt it to the firm model.

## 4. Folder layout

```
apps/
  api/src/
    modules/            one folder per domain (see list below)
    providers/          stripe/, daily/, sra/, calendar/, email/, sms/, push/  (real + fake)
    jobs/               BullMQ workers and schedules
    common/             guards, pipes, errors, audit helper
    prisma/             schema.prisma, migrations, seed.ts
  web/src/
    app/(public)/       client website
    app/portal/         firm portal + lawyer app (PWA)
    app/admin/          admin panel
    components/ui/      shadcn components
    components/         shared components
    lib/                api client, hooks, formatters
packages/shared/src/    schemas/, enums.ts, constants.ts, money.ts, time.ts
docs/decisions.md
```

**API modules (one job each):**
`auth` · `firms` · `members` (invites, roles) · `verification` · `services` · `availability` · `slots` · `bookings` (status machine) · `talk-now` (presence, requests) · `video` · `payments` · `fees` · `invoices` · `reviews` · `disputes` · `appeals` · `notifications` · `calendar-sync` · `areas` · `settings` · `legal-docs` · `audit` · `data-requests`

## 5. Rules for code

**Simplicity**
- One function = one job. Aim for under 40 lines. Name it as a plain verb phrase: `createBooking`, `calculateFee`, `findFreeSlots`.
- No clever abstractions, no generic "engines" beyond the three named in features.md (status machine, slot engine, fee engine).
- Each of those three lives in **one pure function file** with no database calls, so it is easy to read and test:
  - `bookings/booking-status.ts` → `canMove(from, to)` and `nextStatus(event)`
  - `slots/find-free-slots.ts` → takes hours, time off, busy times, bookings, settings → returns slots
  - `fees/calculate-fee.ts` → takes source, isNewClient, price, settings → returns `{ feeType, feeAmount }`
- Write a short comment at the top of every service file: what it does in 1–3 lines.

**Correctness**
- The **server** decides prices, statuses, times and money. Never trust values from the browser.
- Money is **integers in pence** (`amountPence`). Never floats. Format only in the UI with `formatMoney()`.
- Store times in **UTC**; show them in **Europe/London**. Use the helpers in `packages/shared/time.ts`.
- Every status change goes through `bookings/booking-status.ts`. Never set `status` directly anywhere else.
- Every booking insert runs in a transaction with a lock on the lawyer + time, and the DB has an exclusion constraint so double bookings are impossible.
- Validate every request body with the Zod schema from `packages/shared`. Same schema in the web form.
- Every admin action and automatic suspension writes to the **audit log** (`audit.record(...)`).
- Check roles in a guard on every route: `client` (secure link token), `lawyer`, `firm_admin`, `firm_owner`, `support`, `admin`. A firm member can only ever see their own firm's data — add a test for this on every firm route.

**Providers and fake mode**
- Every outside service has an interface and two versions: **real** and **fake**. If its key is empty in `.env`, the fake is used. The app must run fully with **no keys at all**.
- Fakes behave like the real thing: fake Stripe returns the same states; fake Daily gives a demo room using the device camera; fake email/SMS/push are logged and saved in the `messages` table; fake SRA returns seeded demo firms.

**Web**
- Mobile first. One main action per screen. Use shadcn/ui components only; no other UI kits.
- Every form: labels, error text under the field, disabled submit while sending.
- Every list: empty state, loading state, error state.
- Every money screen says clearly whether the card is **held**, **charged** or **not charged**.
- WCAG 2.2 AA: keyboard, focus rings, contrast, alt text, ARIA on custom controls.
- UK English in all text ("cancelled", "organisation", dates as "3 Dec 2026, 14:30").

**Tests (required)**
- Unit tests for the status machine, slot engine and fee engine using **tables of cases** that match `prd.md`.
- API tests for every route: happy path, wrong role, wrong firm, bad input.
- One Playwright end-to-end test per main workflow in `prd.md` section 7 (W1–W10), using fake providers.
- A feature is not done until its tests pass.

## 6. Commands

```bash
pnpm install
docker compose up -d                       # PostgreSQL + Redis
pnpm --filter api prisma migrate dev       # migrate
pnpm --filter api prisma db seed           # demo data (wipes first)
pnpm dev                                   # web :3000 + api :4000
pnpm lint && pnpm typecheck && pnpm test   # must pass before every commit
pnpm --filter web test:e2e                 # Playwright
```

## 7. Seed data (always available)

- Admin `admin@getalawyer.test`, support `support@getalawyer.test`
- 3 approved firms (immigration, family, employment), 1 firm waiting for approval, 1 rejected
- Each approved firm: owner, admin, 2 lawyers, 3 services (paid, deposit, free), talk-now prices, weekly hours
- Bookings in every status, from both sources, new and returning clients
- Password for every seed user: `Password123!` (local only)

## 8. Definition of done (every feature)

1. Matches the "done when" line in `features.md` and the rules in `prd.md`.
2. Works on a phone-sized screen and with keyboard only.
3. Works with **no keys** (fake mode) and with **test keys**.
4. Tests written and passing; `pnpm lint && pnpm typecheck && pnpm test` green.
5. Empty, loading and error states done.
6. `features.md` ticked; any decision written in `docs/decisions.md`.
7. Small commit with a clear message: `feat(bookings): cancel with cut-off rule (C-23)`.

## 9. How to work

- Work **one milestone at a time** (features.md section 6). Finish and test before moving on.
- Before coding a feature, write 3–6 bullet steps of what you'll do. Then do it.
- Prefer changing existing code over adding new layers.
- Never commit secrets. `.env` is ignored; keep `.env.example` up to date with every key and a comment.
- Never delete or rewrite migrations that are already committed. Add a new one.
- If a test is hard to write, the code is probably too complex — simplify the code.
- When unsure about a business rule: ask. When unsure about a technical choice: pick the simpler one and note it in `docs/decisions.md`.
