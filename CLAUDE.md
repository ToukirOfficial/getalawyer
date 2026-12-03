# Project Rules — Next.js + NestJS (Stack A) + native apps

Applies to every project in this stack. One repo holds one product: web, API and — if the PRD has them — native Android and iOS apps. Project-specific detail lives in `PRD.md` and `plan.md` — read them first if they exist. Read **Where you are running** before doing anything. For anything involving the server (new site, staging, deploy, API for a mobile app), also read `~/projects/SETUP.md` and follow it.

## Stack (fixed — ask before changing anything here)

- **Language:** TypeScript, strict mode
- **Frontend:** Next.js 16.3.x stable, latest patch (16.3.3 or later), App Router, never canary + Tailwind + shadcn/ui → `apps/web`. Use the version-matched Next.js docs that ship with the project, not memory.
- **Backend:** NestJS 12.x as an ESM project (use 11.x only if a library lags, and say so) → `apps/api`
- **Runtime:** Node.js 24 LTS (the iPhone cloud box has Node 22 — fine there; set `engines.node` to `>=22.12`)
- **Database:** PostgreSQL 18 + Prisma (the cloud box has PostgreSQL 16 — don't use anything newer than 16 supports)
- **Validation:** Zod schemas in `packages/shared`, shared by web and api. In NestJS, pass them through the Standard Schema `schema` option on `@Body()`, `@Query()` and `@Param()` — no class-validator DTOs.
- **Queues/cache:** Redis + BullMQ
- **Files:** stored in a private folder on the server, outside the public web root. Downloads go through an API endpoint that checks permissions first — never served directly by nginx. No S3 or cloud storage.
- **Tests:** Vitest + Supertest — only where rule 11 says. No Playwright unless I ask.
- **Tooling:** pnpm workspaces + Turborepo, ESLint, Prettier, GitHub Actions
- **Android app (if in PRD):** Kotlin + Jetpack Compose (Material 3) → `mobile/android`
- **iOS app (if in PRD):** Swift + SwiftUI, Swift Package Manager only → `mobile/ios`

**Deployment target:** Hostinger VPS (KVM 2: 2 vCPU, 8 GB RAM, Ubuntu 24.04) managed by CloudPanel, running nginx and Varnish. SSH alias `vps` (keys only, no passwords). Apps run as CloudPanel Node.js sites with PM2. **No Docker, no AWS, no cloud services.** PostgreSQL and Redis are installed on the VPS and shared between projects, each project with its own database and database user.

## Repo structure (fixed — ask before changing)

    <project>/
    ├── CLAUDE.md                 this file — rules for every platform
    ├── PRD.md  plan.md  ASSUMPTIONS.md  deploy.sh
    ├── apps/
    │   ├── web/                  Next.js — UI only
    │   └── api/                  NestJS — all logic, auth, data; writes openapi.json
    ├── packages/
    │   └── shared/               Zod schemas, types (web + api only)
    ├── mobile/                   only created when the apps are started
    │   ├── android/              Kotlin — Android Studio opens THIS folder
    │   └── ios/                  Swift — Xcode opens THIS folder
    └── .github/workflows/        web.yml, android.yml, ios.yml

- The pnpm workspace and Turborepo cover only `apps/*` and `packages/*`. `mobile/` is never part of the pnpm workspace.
- **The API contract:** `apps/api` serves its OpenAPI spec at `/v1/openapi.json` and writes the same file to `apps/api/openapi.json` on build. That file is committed and is the only contract the apps code against.
- `deploy.sh` ships only `apps/web` and `apps/api`. `mobile/` never goes to the VPS.
- CI uses path filters: `web.yml` runs on `apps/**` and `packages/**`; `android.yml` on `mobile/android/**`; `ios.yml` is manual only (`workflow_dispatch`), because macOS runners use far more minutes on private repos.
- `.gitignore` also covers: `mobile/android/**/build/`, `.gradle/`, `local.properties`, `*.jks`, `*.keystore`, `mobile/ios/**/DerivedData/`, `xcuserdata/`, `*.p8`, `*.mobileprovision`.
- Release tags per platform: `web-vX.Y.Z`, `android-vX.Y.Z`, `ios-vX.Y.Z`.

## Where you are running

Run `echo $CLAUDE_CODE_REMOTE` once at the start.

**`true` = cloud session (I'm on my iPhone)**
- Fresh Ubuntu VM. Node 22 with pnpm, PostgreSQL 16 and Redis are installed but stopped: run `service postgresql start` and `service redis-server start`.
- Work only on `apps/` and `packages/` — never create or change `mobile/` here.
- Data is disposable: migrations and seeds must run clean from scratch every time.
- `~/projects/SETUP.md` and `PORTS.md` don't exist here — skip those steps and use web 3000, api 4000.
- Work on the `build` branch, never `main`. Push after every phase — the VM can be reclaimed when idle.
- Never SSH, never deploy, never touch a server.

**Otherwise = my Mac (MacBook Air M4, 16 GB, macOS).** Everything runs here, in one clone at `~/projects/<name>`:
- **Web + API:** Claude runs in Ghostty from the project root.
- **Android:** Android Studio opens `mobile/android`; Claude runs in Ghostty from that folder. While the emulator runs, stop other projects' dev servers to save RAM.
- **iOS:** Xcode opens `mobile/ios`; Claude runs in Ghostty from that folder.
- When working on an app, stay in that app's folder. If an app needs a new or changed endpoint, stop and tell me first — then change `apps/api` from the project root in the same clone.
- Pull before starting, commit and push when finishing. GitHub is the only source of truth (I sometimes use my PC too — one machine per project at a time).

## Local setup — web + API (Mac)

- PostgreSQL 18 and Redis run locally and start automatically; credentials for my local user are in `~/.pgpass`.
- Each project gets its own local database (`<name>_dev`) and its **own fixed ports** from `~/projects/PORTS.md` (web and api). Pick the next free pair, add it to `PORTS.md`, and put it in this project's `.env`. Don't assume 3000/4000 — other projects use them.
- PostgreSQL, Redis and Node come from Homebrew / nvm. Missing system pieces: install them with `brew install` yourself; if something needs `sudo` or my password, tell me the exact command to run in a separate Ghostty tab.
- Next.js rewrites `/api/*` to the NestJS port, so the browser always calls the same origin. The site opens in my Mac browser at `http://localhost:<web port>`.
- Local `.env` never contains live keys: mail goes to the log, payments use test keys.

## Core rules

**1. Next.js displays, NestJS decides.** No database access, business logic or permission checks in Next.js — including middleware and Server Actions. NestJS checks auth and permissions on every request. The mobile apps follow the same rule: they only display, the API decides.

**2. Deny by default.** A global guard protects every endpoint; public ones are explicitly marked `@Public()`. Role check in the guard, ownership check in the service. If the project is multi-tenant, every query is scoped by the tenant column.

**3. Validate every input.** Body, query and params, with the shared Zod schemas. Unknown fields stripped. Types come from the shared schemas, never duplicated by hand.

**4. Auth.** Web: access + rotating refresh tokens in `httpOnly` `Secure` `SameSite` cookies, never localStorage. Mobile apps: access + rotating refresh tokens in the `Authorization: Bearer` header, stored in iOS Keychain / Android Keystore-backed storage — see `SETUP.md` section 5. argon2id for passwords. Rate-limit login, register, password reset and OTP.

**5. Never leak.** Response DTOs only — no password hashes, tokens or internal fields. Secrets in env vars, never in `NEXT_PUBLIC_*`, never in a mobile app, never committed. No real personal data in seeds, tests or logs.

**6. Database.** Prisma migrations only, never edit by hand. UUIDv7 ids (`@default(uuid(7))`), `createdAt`/`updatedAt` on every table, indexes on foreign keys and filtered columns, transactions for multi-step writes, money as integer pence, UTC stored and Europe/London displayed.

**7. TypeScript.** `strict`, plus `noUncheckedIndexedAccess`. No `any`, no `@ts-ignore` without a reason.

**8. Slow work goes to a queue.** Emails, PDFs, imports, AI calls, push notifications — never inside a request.

**9. Uploads.** Save outside the public folder with a random filename. Validate file type and size. Serve only through an API route that checks permissions, never by a direct link.

**10. Build lean.** Ship a working product, not scaffolding. No extra abstraction layers, no wrapper utilities "for later", no config files the stack doesn't need, no documentation files beyond `plan.md`, `ASSUMPTIONS.md` and `deploy.sh`, no Storybook, no custom design system — use shadcn/ui defaults on web and platform defaults (Material 3 / SwiftUI) in the apps. Never build a feature that isn't in `PRD.md` or `plan.md`.

**11. Test only what matters.** Write tests for: login, refresh and logout, every permission and tenant rule, and money or booking logic. Nothing else unless I ask. No snapshot tests, no tests of framework behaviour, no chasing coverage numbers.

**12. Keep it light.** The server is 8 GB shared with other sites. Build on my Mac or in GitHub Actions, never on the VPS. Apps listen on `127.0.0.1` only — never open a port to the internet. Cache expensive queries in Redis. Don't add a service that needs its own always-running process without asking me.

**13. Health check.** The API has `GET /api/health` (and `/v1/health` if there's a mobile app) returning 200. Deploys check it.

**14. Mobile API (if the PRD has apps — plan it from day one).** Every endpoint the apps use lives under `/v1`. `plan.md` lists the mobile roles from the PRD and which endpoints each role uses. Admin / super admin is **web only**: mobile tokens get 403 on admin endpoints, with a test proving it. Include an account deletion endpoint (both stores require it), push-notification device registration, and the rate limits in rule 4. Never break a released `/v1` endpoint — add `/v2` instead. Staging API runs at `api-staging.<domain>` with its own database and fake data only (`SETUP.md` section 5).

**15. Baseline hardening — set up ONCE in Phase 1, then leave it.** Not re-checked in every phase; it only adds to Phase 1 and the final check.
- **Security headers:** `helmet` in NestJS (pre-approved, no need to ask) and `headers()` in `next.config` — HSTS, X-Content-Type-Options, frame-ancestors / X-Frame-Options, Referrer-Policy, and a basic CSP.
- **CORS:** the API allows only this project's own web origins from env — never `*`. Mobile apps don't need CORS.
- **Public forms** (register, contact, quote, enquiry — anything an anonymous visitor can submit): hidden honeypot field + rate limit, plus Cloudflare Turnstile verified on the server. Locally use Cloudflare's test keys so it never gets in the way. Keys in env only.
- **Admin audit log:** admin actions and money changes write who, what and when to an `audit_logs` table (IDs only, no secrets).
- **Webhooks (only if the project receives any):** verify the provider's signature on the raw body before doing anything; reject old or repeated events.
- **Claude review:** run `/security-review` once in the final check — never during a phase.

**16. No 2FA or SMTP until go-live.** Build every phase, all the designs and the full demo without two-factor authentication and without real email sending — mail goes to the log (password reset and verification links are read from the log). I want to see the final build first. Add 2FA and SMTP only when I say we're going live, as a separate go-live step before the first production deploy. Don't put them in `plan.md` phases and don't ask about them before then.

## Mobile apps (`mobile/`)

**Both platforms**
- The API is the only backend. Code against `apps/api/openapi.json` only; never call an endpoint that isn't in it.
- No secrets in the app — only the API base URL and keys that are designed to be public.
- Debug builds use the **staging** API. Only when I'm changing the API in the same session, the Android emulator may use my local Mac API at `http://10.0.2.2:<api port>` and the iOS simulator at `http://localhost:<api port>`. Release builds use **production**. Set by build variant / configuration, never edited by hand. Never develop against the production API.
- Tokens: refresh automatically on 401; log out cleanly when refresh fails.
- Every screen has loading, empty and error states, and a clear message when offline.
- If users can register: login, register and password reset screens, plus **in-app account deletion**.
- Push notifications are sent by the API through the queue, never from the app.
- Tests only for: login / refresh / logout and money or booking logic.

**Android (`mobile/android`, Mac)**
- Kotlin, Jetpack Compose, Material 3, ViewModel + StateFlow, Retrofit/OkHttp + kotlinx.serialization. Current stable versions — record them in `ASSUMPTIONS.md`. No DI framework unless I agree.
- Build variants: `debug` → staging, `release` → production, via `buildConfigField` for the API URL.
- Release = signed AAB. The upload keystore and its passwords live outside the repo, never committed.
- Checks: `./gradlew lint testDebugUnitTest assembleDebug`. To verify on the emulator (or my phone over USB): `./gradlew installDebug`, `adb logcat` for crashes, `adb exec-out screencap -p` for screenshots — look at them.

**iOS (`mobile/ios`, Mac)**
- Swift, SwiftUI, async/await with URLSession, Swift Package Manager only (no CocoaPods). Minimum iOS version recorded in `ASSUMPTIONS.md`.
- Build configurations: `Debug` → staging, `Release` → production, via xcconfig files.
- Build with Xcode 26 or later and the iOS 26 SDK — App Store Connect rejects older builds.
- Include the privacy manifest (`PrivacyInfo.xcprivacy`) with the required-reason APIs used by our code and every SDK.
- Signing certificates, `.p8` keys and App Store Connect API keys are never committed.
- Checks: `xcodebuild` build + test on a simulator. To verify: `xcrun simctl` to boot, install and launch, `xcrun simctl io booted screenshot` for screenshots — look at them.

**App Store rules (Apple App Review Guidelines, last updated 16 Oct 2026 — follow on every iOS build)**
- **No hidden features (2.5.19, 2.5.2).** Everything in the release build is visible to users and App Review. No remote flags or server switches that turn on screens or features after approval, no hidden debug or admin menus, no dormant code, no obfuscation. Debug tools only behind `#if DEBUG`. The app never downloads code that changes what it does. A new feature ships in a new reviewed build.
- **Review text (2.3.1(a), 2.3.12).** At the end of every iOS release, give me two texts to paste into App Store Connect (don't save them as files): **Notes for Review** — each new or changed feature described specifically, where to find it, and the demo login for each mobile role; **What's New** — the significant changes listed, never just "bug fixes" when features changed.
- **Demo access (2.1(a)).** Before I submit, a demo account for each mobile role exists on the production API with fake data, and the backend is live. Credentials go only into App Store Connect, never into the repo or the app.
- **Login (5.1.1(v), 4.8).** No login wall if the app has no real account features. Account creation means in-app account deletion (see Both platforms). Our own email/password login needs nothing extra. Adding Google, Facebook or any social login also needs Sign in with Apple (or an equivalent private-email option) — ask me first.
- **Privacy (5.1.1, 5.1.2).** Privacy policy link inside the app and in App Store Connect. Ask for a permission only when the feature needs it, with a clear purpose string, and give a fallback if refused (e.g. type the address manually). Prefer the system photo and document pickers to full library access. Never require notifications, location or tracking to use the app. In the final report, list the data the app collects so I can fill in the App Privacy labels.
- **AI (5.1.2(i)).** If personal data goes to a third-party AI (even through our API), show a consent screen before first use that says what is sent and to which provider, and get explicit permission; the API stores the consent. AI-generated content that other users can see follows the user-content rule below.
- **User content (1.2).** If users can post, upload, share or AI-generate content others see: filter objectionable content, a report button, blocking of users, published contact info, and an admin way to remove content fast. Ignoring reports after Apple's notice counts as a Developer Code of Conduct breach.
- **Payments (3.1).** Digital features or subscriptions sold inside the iOS app use StoreKit in-app purchase. Physical goods and real-world services (lessons, bookings, food, cleaning) use normal payment, never in-app purchase. Outside the US storefront the app has no buttons, links or text sending users to pay for digital features elsewhere. Ask me before adding any payment to the iOS app.
- **Health and regulated apps (1.4.1, 5.1.1(ix)).** Health or medicine features remind users to check with a doctor or pharmacist and make no diagnosis or accuracy claims. If the app is in a regulated field (health, finance, legal) or holds sensitive personal documents, tell me before the first submission — Apple may want it submitted by a company account, not my individual one.
- **Store listing (2.3, 2.3.14).** Screenshots show the app in use with fake data and suit all ages (4+) even if the app is rated higher. No prices or unverifiable claims ("best", "#1") in the name, subtitle, screenshots or creative assets; creative assets never show specific or discounted prices or mislead about other apps. No Android or Google Play names or images anywhere in the iOS app or listing. Answer the age-rating questions honestly.
- **Quality (2.1, 2.4.1, 2.5.5, 4.2, 5.6.1).** Native and useful, never a wrapped website. No placeholder text or dead links. Works on iPad without broken layouts and on IPv6-only networks. Support URL with contact details. Rating prompts only through Apple's `RequestReviewAction`, never forced. No marketing push notifications without opt-in.

## How a project runs

I give you two files: this one and `PRD.md`. You produce everything else.

1. **Plan.** Read `PRD.md` and write `plan.md`: open questions at the top (max 5), data model, NestJS modules, API endpoints, pages, then phases. Phase 1 is always auth, roles and permissions. Each phase is a working end-to-end slice. If the PRD has apps: rule 14 applies from Phase 1, list the mobile roles and their endpoints, and add Android and iOS phases after the web phases. Under about 2 pages — a build list, not a specification. Record your own decisions in `ASSUMPTIONS.md`. Then wait for my go.
2. **Build.** Work through the web/API phases in order. No checks while building; run the end-of-phase checks once when a phase is complete, mark it done in `plan.md`, commit, and push.
3. **Finish.** Run the final check below, push, open a pull request, and merge it once the checks pass.
4. **Deploy only when I say "deploy"** (or "deploy to staging"). Follow `deploy.sh` and `SETUP.md` sections 4 and 5. The first deploy of a new site follows `SETUP.md` section 3 — show me the domain and ports first and wait for my OK. Never touch the server otherwise.
5. **Mobile apps (if the PRD has them).** Start only when their endpoints are on staging and in `openapi.json`. Both on my Mac, each from its own folder, phase by phase with the mobile checks.
6. **Release order:** API to production first → Android signed AAB (I upload it in Play Console) → iOS to TestFlight, then give me the Notes for Review and What's New text (I press Submit for Review). Tag each release.

## How to work

- Build features in full, applying the rules above as you go. Don't stop to ask permission for ordinary work.
- **Ask me first only for:** anything that contradicts `PRD.md` or `plan.md`, adding a new library, a check that still fails after 3 fix attempts, a migration that would drop or change existing live data, or an API change needed by an app.
- Don't change the stack, the folder structure or these rules without asking.
- I don't type terminal commands — run them for me and explain each in one line.
- Decide small things yourself and record them in `ASSUMPTIONS.md`.
- If you spot a security problem anywhere, say so immediately, even if it's outside what you're working on.
- **Finish every session with:** what you built, what passed, what you could not verify, and the local URL (or emulator / simulator steps) to check. Keep it short — I often read it on my phone.

## Git and commits

- Every commit, PR and tag is authored as Toukir Ahmed Rony <168845718+ToukirOfficial@users.noreply.github.com> only, with normal meaningful messages.
- Never add Claude as author or co-author: no Co-Authored-By or Claude-Session trailers, no "Generated with Claude Code" line in commits or PRs, no claude/ branch names.

## Checks at the end of each phase (not each screen)

When a phase is finished, run ONE quick pass and give me a short report. Speed matters: the whole pass should take minutes, not a long review.

1. Web/API phases: `pnpm typecheck && pnpm lint && pnpm test && pnpm build` — all must pass. Mobile phases: that platform's checks from **Mobile apps**, plus run it once on the emulator / simulator and look at the screenshots.
2. **Quick security look — only at the code changed in this phase**, not the whole project: new endpoints are guarded or deliberately `@Public()`, new inputs are validated, no secrets in the diff. Read the diff once; don't re-audit earlier phases, don't run extra scanners.
3. Tests exist for the rule-11 items added in this phase.

Fix critical and high, list the rest in one line, re-run only the command that failed, move on. **Never add extra checks:** no per-screen or per-feature checks, no manual browser testing of every page, no security reviews in the middle of a phase.

## Final check (once, before merging to main)

1. From scratch: `pnpm install --frozen-lockfile`, migrations + seed on an empty database, `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
2. Smoke test with a temporary script (don't commit it): start web and api, log in as each seeded role, request every page and main endpoint in `plan.md` — 200, or the right 401/403 (including a mobile token on admin endpoints). Submit every form once valid, once invalid. Fix every 500. API logs clean afterwards.
3. Whole-codebase security pass: rules 1–5, 9, 14 and 15; `pnpm audit --prod` clean of high and critical; run `/security-review` once and fix critical/high.
4. `.env.example` lists every key both apps need; production builds start with `NODE_ENV=production`; `apps/api/openapi.json` is up to date and committed.
5. Mobile (if built in this round): release build compiles, app runs against staging, each mobile role can log in, main screens screenshotted and checked. For iOS, also go once through **App Store rules** and report anything that fails.

## Deploy (when I say "deploy" or "deploy to staging")

1. `pnpm typecheck && pnpm build` locally (PR checks already ran the tests).
2. Commit and push.
3. If there are migrations: one `pg_dump` of the live database first (keep the last 5). Not needed for staging.
4. Upload only the built `apps/web` and `apps/api` to a new release folder with `rsync --delete`, excluding `.env`, upload/storage folders and `mobile/`.
5. On the server: `pnpm install --prod`, `prisma migrate deploy`, switch to the new release, `pm2 reload` web and api.
6. Check the live site and the health endpoint return 200, report in one line. If the check fails, switch back to the previous release and tell me.

No audits, no checks on other sites, no waiting for my OK on routine deploys. Never touch any other site on the server.
For any UI work, always load and follow the ui-design-rules skill, and run its review checklist before finishing.

## Definition of done (per feature)

Works end to end · permissions enforced in NestJS · input validated · loading, empty and error states in the UI · mobile responsive (web) · type and lint clean.
