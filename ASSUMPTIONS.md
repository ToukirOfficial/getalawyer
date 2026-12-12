# Assumptions — Get A Lawyer

Decisions the PRD does not make. Each one is what the build will do unless changed. The five that affect money or contradict the PRD are also at the top of `plan.md` as open questions.

## Scope and set-up

1. **Web only.** No `mobile/` folder, no `/v1` prefix, no mobile tokens, no Android or iOS workflow. The lawyer app is the portal installed as a PWA. All endpoints are under `/api`.
2. Local ports 8031 (web) and 8131 (API), database `getalawyer_dev`, Redis db 11.
3. `features.md` has no P-08; the count of 29 portal features is right, so nothing is missing.
4. The UI design skill the project rules ask for is not installed on this Mac. Screens follow PRD section 10 and the shadcn/ui defaults instead.

## Roles and logins

5. Firm `admin` and platform `admin` are different things: firm roles live on `FirmMember`, platform roles on `User.platformRole`.
6. An owner or firm admin can also be a lawyer (needed for sole practitioners): they get a lawyer profile, a certificate and an online switch like any lawyer.
7. Firm admin can do everything the owner can except payouts, card on file, invoices, accepting legal documents, submitting the firm for review, changing roles and removing members.
8. A lawyer sees only their own bookings, availability, documents and calendar.
9. Platform support reads everything and works disputes (notes, status). It cannot approve, reject, suspend, refund, decide appeals, touch invoices or change settings.
10. Read-only impersonation is open to both platform roles, lasts 30 minutes, rejects every request that is not a read, and is logged.
11. One login page per app (`/portal/login`, `/admin/login`), one login endpoint. Access token 15 minutes, refresh token 30 days, rotating.

## Clients

12. No client table. Name, email and phone are stored on the booking; email is lower-cased and phone stored in +44 form for matching.
13. The secure link is a random token; only its hash is stored. It works until 30 days after the booking ends.
14. Deleting a client's data blanks the name, email, phone and summary on their bookings. Payment and fee rows stay.

## Booking statuses

15. Automatic refunds do not change the status to `refunded` (open question 3).
16. Phone and in-person bookings stay `confirmed` until the firm marks the outcome or 48 hours pass. "Attended" makes the two moves `in_progress` → `completed` together.
17. Video appointments: `in_progress` when both have joined. If someone is missing 10 minutes after the start time it becomes a no-show for that side (admin setting). If nobody joined it is `no_show_firm`, so the client is refunded.
18. Reschedule creates a new booking linked to the old one, cancels the old one, and carries over the payment, source and fee decision.
19. Removing a lawyer from the team is blocked until their future bookings are reassigned to another lawyer who delivers the same service.

## Slots and double booking

20. Slots start every 15 minutes.
21. While a client is paying, the slot (or the talk-now lawyer) is held by a `Checkout` row for 10 minutes. The booking row is created only once the payment or card hold has succeeded.
22. The double-booking constraint is a Postgres exclusion constraint added as SQL inside a Prisma migration, because Prisma cannot express it.
23. The buffer between appointments is checked by the slot function and the per-lawyer lock, not by the constraint.
24. Linked-calendar busy times are cached and refreshed every 10 minutes (changed by 195: no live call at booking).

## Fees and money

25. New-client check ignores `cancelled`, `declined`, `expired` and `no_show_firm` (open question 1).
26. Deposit services: the fee is a percentage of the full service price (open question 2). A deposit booking through the firm link counts as paid, so it carries the processing fee.
27. A late cancellation by the client (no refund) earns no fee, as PRD 5.8.5 says cancelled bookings carry none. Any application fee already taken is returned to the firm.
28. Appointments take the application fee at the moment of charge. If the fee later becomes void it is returned to the firm.
29. The source is set from the route the checkout started on (`/f/…` or the widget = `firm_link`) and cannot change afterwards.
30. A partial refund reverses the same share of our fee, rounded down to the penny.
31. Invoices are numbered `GAL-YYYYMM-0001`. An invoice with nothing owed is not created.
32. **VAT on our fees is not handled.** Invoices show the fee amounts with no VAT line. Confirm with the accountant before go-live.
33. Price limits apply to the service price and to each talk-now block. A deposit must be more than zero and less than the price.

## Talk now and video

34. Presence lives in Redis. The open app sends a heartbeat over the socket; 15 minutes without one sets the lawyer offline.
35. A talk-now request is created only after the card hold succeeds, and the lawyer turns `busy` at that moment.
36. One Daily room per booking, created when the first person joins, deleted after the end. Recording is off.
37. Who joined comes from Daily, never from the browser. Daily cannot reach a local machine, so locally the API asks Daily for room presence instead of waiting for the webhook.

## Public site

38. Location search uses the free postcodes.io look-up for office postcodes and for what the visitor types; only the postcode or town is sent. Distance is worked out in the database.
39. "Map link" is a link to Google Maps, not an embedded map.
40. Languages come from a fixed list in the shared package.
41. Logos and lawyer photos are public images but are still served through the API.
42. The widget is a script tag that adds a button and opens `/embed/{slug}` in a frame.
43. Reviews show the client's first name and initial. There is no moderation tool in Stage 1.

## Notifications and files

44. Every email and SMS is a row in `Message` and a log line until go-live.
45. Each member can switch off each email and push type, except talk-now request alerts for a lawyer who is online.
46. Uploads: PDF, JPG or PNG, up to 10 MB, stored under a random name.
47. Invoice PDFs are made in the queue with `pdfkit` and stored with the uploads.

## Compliance

48. The 03:00 job runs in UK time. Suspension from an expired document is lifted only when an admin approves the new document.
49. Locally the SRA look-up answers from a small set of made-up firms.
50. Personal injury is seeded as a blocked area: it cannot be picked on a firm, lawyer or service.

## Seed data

51. Seed: one platform admin, one support user, three approved made-up firms with their owners and lawyers, plus a fourth firm waiting in the verification queue so the queue is not empty, the four pilot areas plus Criminal (crisis flag) and personal injury (blocked). Approved firms have services, talk-now prices and Monday–Friday hours; and a few demo bookings each (two today, one tomorrow, one finished, one cancelled). No real people.

## Decided while building Phase 1

52. Next.js 16.4.6 (moved from 16.3.8 at the final check: 16.3 has no fix for the critical image-optimiser and "use cache" advisories), NestJS 12.6.3, Prisma 7.10.1.
53. The API folders in `plan.md` ("modules") are registered in one `AppModule`, as in the other Stack A projects.
54. No `openapi.json`: it is the contract for native apps, and there are none.
55. An invite carries a role: **lawyer** (default) or **firm admin** (front desk). A front-desk person only sets a password; a lawyer also gives regulator, number, areas, languages, photo and certificate.
56. An owner or firm admin adds their own lawyer details under Settings. Changing a member to "lawyer" needs those details first.
57. A lawyer's photo is required. A new certificate or a changed regulator number puts the lawyer back to "waiting for check".
58. A removed member is logged out at once and cannot log in. Their email cannot be invited again in Stage 1.
59. The SRA look-up answers from seven made-up firms (SRA numbers 500001–500006 authorised, 500009 not authorised). The live SRA data API is connected with the compliance job in Phase 9.
60. The message log stores the full text of every email, including reset and invite links, because until go-live that is the only way to read them. At go-live the links are masked in the log.
61. A refresh token used twice within 10 seconds (two tabs) is refused without ending the login; used later, it ends the whole login.
62. Firm-side role changes and removals are written to the audit log too, not only platform admin actions.
63. Until legal documents get versions in Phase 2, consent is recorded against version `2026-12-03`.
64. Colours: one deep teal for actions on a near-white page, with a matching dark mode. Buttons and inputs on forms are 44 px high for thumbs.

## Decided while building Phase 2

65. **No Stripe test keys were given for this project**, and another project's keys were not reused. With `STRIPE_SECRET_KEY` empty, payouts and the card use a local stand-in: "Set up payouts" completes at once and "Add a card" saves a test Visa ending 4242. Production refuses to start without Stripe keys, and a live key is refused outside production.
66. The card form is Stripe's own Payment Element loaded with `@stripe/stripe-js`; no card number reaches our server. Only the brand and last four digits are stored.
67. The firm's name comes from sign-up and cannot be edited in the portal, because it is what was checked against the register.
68. A firm's website must start with `https://`.
69. Step 3 of the wizard holds insurance, the two agreements and the card, so the wizard has the five steps in `features.md`.
70. The firm admin can fill in the profile, offices and insurance. Agreements, card, payouts and "send for review" are the owner's.
71. Approving a firm also accepts the insurance document the admin has just looked at; approving a lawyer accepts their practising certificate. A firm cannot be approved without an in-date insurance document, nor a lawyer without an in-date certificate.
72. Documents uploaded later (renewals) wait in the verification queue as "New documents" and do not change the firm's or lawyer's status. Expiry reminders and automatic suspension come with the compliance job in Phase 9.
73. A document is valid through its expiry date and shows as expired from the next day.
74. The admin panel links to the SRA register's search page. For BSB and CILEx it links to the regulator's home page; deep links to their registers are added when confirmed.
75. A lawyer's suspension reason is stored in the same field as a rejection reason.
76. Lawyers of a firm that has not been sent for review yet are not shown in the verification queue.
77. A new version of the firm terms or the DPA emails every owner (firms past set-up) and shows a notice in the portal until the owner accepts. It does not block the portal.
78. Legal documents are plain text for now. The seeded text is a placeholder until the reviewed wording arrives.
79. An area's web address (slug) does not change when it is renamed. Areas cannot be deleted, only blocked.
80. Office postcodes are stored as `EC1A 1BB`. Map position is looked up in Phase 3 with the directory.
81. Until legal documents existed, consents were recorded against `2026-12-03`; from now on they record the document's version number (replaces 63).

## Decided while building Phase 3

82. Working hours are UK time all year (09:00 means 09:00 in winter and summer). Weekday blocks are on the quarter hour and may not overlap; up to three blocks a day.
83. Time off is whole UK days, first and last day included.
84. Booking settings: cut-off 2–48 hours, gap 0–120 minutes in steps of 5, booking window 1–365 days, shortest notice 0–168 hours.
85. Services can be hidden but not deleted, so later bookings always have their service.
86. A free service skips the price limits. A talk-now block that is switched off keeps its typed price and is not checked.
87. A service is shown to clients only if it is not hidden and at least one approved lawyer delivers it. Only approved firms and approved lawyers appear on the public site.
88. "From £X" on a firm card is the lowest of its paid service prices and its switched-on talk-now prices. For a deposit service the full price is used, not the deposit.
89. "Next free" on a firm card is the first free time for the firm's shortest service, looking two weeks ahead.
90. The directory shows 12 firms a page: firms with someone online first, then nearest (when a place is given), then by name. Without a distance choice the search uses 25 miles. A place that cannot be found shows all firms with a note.
91. Nobody can be online yet: the online switch arrives with talk now (Phase 6). The "Online now" filter, the badge and the home-page count are built and show nothing until then.
92. Ratings show as "No reviews yet" until reviews arrive in Phase 5.
93. The firm page shows prices, full service details and free times. The Book and Talk now buttons are added with their flows (Phases 4 and 6), so there are no dead buttons now.
94. Area pages are `/immigration-lawyer`, `/family-lawyer` and so on, made from the area's web address. A blocked area has no page.
95. Public legal pages: terms, privacy, cookies, how fees work, complaints (`/legal/...`). Three new placeholder documents were added for cookies, fees and complaints; an admin edits them like the others.
96. The cookie banner offers "Essential only" and "Accept all" and remembers the answer for six months. Only essential cookies exist today; no analytics is loaded.
97. Admin settings hold the fee %, fee minimum, processing fee, price limits and four timers, with the PRD's defaults. Fees and timers are stored now and used from Phase 4 on. Every change is in the audit log.
98. Platform settings are whole numbers (pence, percent, seconds, minutes, hours).
99. Booking settings sit on the same portal screen as talk-now prices ("Prices and rules").
100.  The phone number on a firm's public page is the firm's own number from sign-up.
101.  A booking exists only once the money has arrived (or at once when nothing is owed). While the client pays, the slot is held for 10 minutes; a held slot is not offered to anyone else. Starting again from the same device lets go of the earlier hold.
102.  If a payment arrives after the hold ran out and someone else took the slot, the payment is refunded in full automatically and the client is asked to pick another time.
103.  Double booking is stopped twice: a per-lawyer lock while a slot is being taken, and a database rule that refuses two live bookings over the same time for one lawyer.
104.  Client payments are Stripe destination charges on the firm's connected account with our fee as the application fee (PRD 4). With no Stripe test keys on this machine, paying is a clearly marked "test payment" button; production refuses to start without keys.
105.  The fee is decided when the checkout starts and stored on the booking: fee type, amount, how much comes out of the client's payment and how much goes on the monthly invoice. It is "pending" until the outcome is known (Phase 5).
106.  The client's booking link carries a secret worked out from the booking reference with the server's key; only its hash is stored. Changing `JWT_SECRET` makes old booking links stop working.
107.  Booking references look like `GAL-7K2M9QXH`: eight characters with no 0, O, 1, I or L, so they can be read out over the phone.
108.  "Any lawyer" gives the slot to the free lawyer with the fewest bookings that day; the client sees who it is on the confirmation.
109.  An in-person appointment is at the firm's first office.
110.  The confirmation is a page, an email, a text and a calendar file (`.ics`). The email and text are written to the log and the admin message list until go-live. For video calls the page shows the call room button.
111.  A lawyer sees only their own bookings and My day; the owner and firm admins see the whole firm's. Fee details are shown to everyone who can open the booking.
112.  The calendar is a day view and a week view with each day's bookings in time order, not an hour grid.
113.  The website widget is a script tag that adds a "Book online" button opening the firm's booking page in a new tab. Nothing is embedded in a frame, so the payment page can never be shown inside another site.
114.  A booking through the firm's link (`/f/{slug}/book`) or widget is `firm_link`. The link works while the firm is approved.
115.  Clients give a UK phone number (+44), as the same number is used to recognise a returning client.
116.  The crisis tick is recorded as a consent (`crisis_notice`) next to the terms and privacy versions the client accepted.
117.  The app frame (portal and admin) has a grouped menu in a floating side panel; headings use Manrope. The admin dashboard shows live counts, the verification queue and the latest audit entries.

## Decided while building Phase 5

118. The cut-off that counts is the firm's cut-off on the day the booking was made. It is stored on the booking, so a firm changing its rule later does not change bookings already sold.
119. A client can cancel until the start time. After the cut-off they are told first that there is no refund. Moving the appointment is only offered before the cut-off; after it the page says to call the firm.
120. Moving keeps the same lawyer, service, length and price. The new booking gets a new reference and a new link; the old link shows "moved" with a button to the new one. Moving again from the new booking works the same way.
121. The firm can cancel any booking that has not been marked, including one whose time has passed (for example the lawyer could not make it). The client is refunded in full and the reason the firm types is sent to the client.
122. Any firm role can cancel or mark an outcome on a booking they can see: a lawyer their own, owner and firm admin any in the firm. An outcome can be marked once the start time has passed and cannot be changed afterwards; a mistake goes through a dispute.
123. "Client did not come" on a free booking earns no fee, as no money was kept.
124. Reminders go by email and text about 24 hours and 1 hour before, checked every 5 minutes. Someone who booked inside that window has just had their confirmation, so that reminder is skipped. The 48-hour "attended" rule is checked every 30 minutes and counts from the booked end time.
125. A refund by hand is for platform admins only, needs a reason, and is only possible once the appointment has ended or been cancelled. For one still to come the firm cancels, which refunds in full. After `completed` or a client no-show the status becomes `refunded`; a cancelled booking stays `cancelled`. The fee stays owed while the firm keeps any of the client's money and is void on a full refund. Only the part of our fee taken from the payment is returned in proportion; a fee part on the monthly invoice is settled in Phase 7.
126. Our records are written first and Stripe is called after. If Stripe refuses a refund the booking timeline shows "Refund needs attention" so it can be finished by hand in Stripe.
127. A dispute holds the client's message, a status, team notes and a resolution. The 24-hour timer stops at the first note or status change; the 5-day timer counts Monday to Friday and does not know bank holidays. The firm sees that a dispute is open on the booking, not the client's words. One open dispute per booking. Support can work disputes; they are not emailed to the firm automatically.
128. "Report a problem" is on the booking page at any time, also after the appointment. The client gets an email saying a person will reply within 24 hours, and platform admins are emailed.
129. A review is 1 to 5 stars and an optional comment, once per booking, only after `completed`. Reviews are published at once with no client name, on the firm page and the lawyer's profile, and the average shows on firm cards. The firm cannot reply or remove one (P-36 is later); a bad-faith review goes through a dispute. A later refund does not remove the review.
130. The playbook is a fixed page in the admin panel, not editable content.
131. The demo client's booking is four days ahead so it can be moved or cancelled with a refund. The seed also adds a completed booking with a review per firm, one open dispute, and one of yesterday's bookings still waiting for its outcome.

## Decided while building Phase 6

132. No Daily test key was given, so locally video runs as a stand-in: the call room shows your own camera, the clock and the buttons, and a join is recorded when the page asks to join. A real key (`DAILY_API_KEY`) switches to real rooms with no code change. Both Daily variables are required in production, so the stand-in can never run live.
133. With a key, who joined comes only from Daily, never from the browser: by signed webhook (`DAILY_WEBHOOK_SECRET`), or, when no webhook secret is set (a local machine cannot receive webhooks), by asking Daily who is in the room. Before any no-show is decided the API asks Daily once more, so a lost webhook never causes a wrong refund.
134. One private room per booking, made the first time someone joins. It opens 10 minutes before the start and closes at the booked end; Daily puts everyone out at that time. Join keys are per person, last until the end time, and screen sharing, chat and recording are off.
135. Only the client with the booking link and the booking's own lawyer can enter. Firm owners, firm admins and other lawyers of the firm cannot.
136. The clock counts down to the booked end and never pauses or extends, even if someone joins late. Leaving and coming back is allowed until the end. A call that was in progress is marked completed at the end time, and the fee is earned.
137. No-shows are decided by a job that runs every minute, using the admin's waiting time (10 minutes by default): lawyer missing or nobody there = the firm's no-show, full refund and no fee; client missing = the client's no-show, no refund. Firms cannot mark the outcome of a video booking, and the 48-hour automatic "attended" rule skips video.
138. The wrong-browser warning shows inside in-app browsers (Facebook, Instagram, TikTok and similar) and in browsers without camera support. The camera and microphone test is on the call page and at `/device-check`; it runs on the device only.
139. The seed makes the first firm's video booking start 8 minutes after seeding, so its room is open at once. Run `pnpm db:seed` again for a fresh one; the link stays the same.

## Decided while building Phase 7

140. A lawyer can go online only when the firm is approved, the lawyer is approved, payouts are ready, the firm's insurance and the lawyer's practising certificate are approved and in date, and the firm has at least one talk-now price switched on. The switch lists every reason it is refused. Only lawyers have the switch.
141. Presence is one Redis entry per lawyer who is online or busy. The open portal sends a heartbeat every minute (over the socket and by a plain request). 15 minutes without one means offline. A busy lawyer stays busy until the request or call ends, and cannot switch off meanwhile.
142. A client picks the lawyer, a length, an area of law the lawyer covers and writes a summary (at least 10 characters). The crisis tick shows when that area has the crisis flag. The booking is called "Talk now: Area, N minutes".
143. While a client is on the card screen the lawyer is kept for them for 10 minutes and still shows as online; a second client is told someone else is just starting a call. The request reaches the lawyer only after the card hold succeeds. If the lawyer went offline in the meantime the hold is released and the client is told there is no charge.
144. A length is offered only if the lawyer is free for that long plus 5 minutes (the time to accept and join) before their next appointment. That time is kept in the calendar, so nobody can book over a call.
145. The card hold is a Stripe payment with manual capture and the usual fee split. It is captured when both are in the room, and cancelled on decline, no answer, or either side not joining. If the capture or the release fails, the booking timeline says so for a person to check in Stripe.
146. The 60-second and 3-minute limits run on the server as delayed queue jobs, with a sweep every minute behind them. A request also ends the moment its page is opened after the limit. The call's clock starts when both have joined, not when the lawyer accepts.
147. A talk-now booking cannot be cancelled, moved or marked by the firm. Declined, expired and both no-shows cost nothing and owe no fee. Declined, expired and the lawyer's no-show do not make the person a returning client.
148. Live updates use Socket.IO on the API's own server. A lawyer's socket is their login cookie; a client's is their booking link. Events carry no details: the page asks the API again. Every page also polls, so a blocked socket only makes it slower.
149. Push alerts (talk-now requests, new and moved bookings) go to devices the lawyer switched on from the dashboard. Only the real browser push services are accepted as device addresses. `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` turn it on; this machine has its own local pair in `.env`.
150. The portal installs as an app (web manifest, icons, service worker). The service worker only handles push alerts: no offline pages and nothing cached.
151. The demo lawyer (Leo Finch) is free after seeding so he can go online; the open demo video call belongs to the firm's second lawyer, `amara@harbourfinch.example`. Nobody is online after seeding: log in as the lawyer and switch on.

## Decided while building Phase 8

152. "Already my client" is for the firm's owner and admin, on a booking with a new-client fee, once per booking, within 14 days of the day it was booked. The firm must say how it knows the client (10 characters or more).
153. The admin sees every other booking at that firm with the same email or phone, cancelled ones included, and decides with a reason. Support can read appeals but not decide.
154. An accepted appeal drops the whole fee for good: the part taken from the client's payment goes back to the firm through Stripe, and the client counts as a returning client. A rejected appeal cannot be sent again.
155. A monthly invoice holds the fees earned on bookings that ended before the 1st and are not on an invoice yet, so a fee earned late goes on the next one. An invoice of nothing (or of more credit than fees) is not made; it all waits for the next month.
156. The invoice job runs every hour, not only on the 1st, so a server that was down that night catches up. Each try at the card has its own Stripe idempotency key, so a try that was cut short is never charged twice.
157. Three tries in all: on the invoice date, then 3 and 7 days after it. After the third failure the invoice is "unpaid", the firm is hidden from search, online lawyers, lawyer pages and talk now, and the job stops trying. The firm's own page and booking link still work. Paying (an admin retry or "mark paid") brings the firm back when nothing else is unpaid.
158. A fee that was invoiced and then stops being owed (accepted appeal, admin refund) comes off the invoice if it is not paid yet, or waits as a credit for the next invoice if it is.
159. Invoices and their PDFs are for the firm's owner only (as in 7). The invoice email goes to the owner. The PDF is written again when the invoice is paid or changed.
160. "Mark paid" is for money that arrived another way (bank transfer). It charges no card and is recorded in the audit log.
161. The firm dashboard counts appointments that fall in the current UK month, leaving out cancelled, declined and expired ones. Income is what clients paid less refunds. Fees are those earned or still to be decided. Owner and firm admin only, and only once the firm is approved.
162. The CSV export has every booking with an appointment in the chosen dates (a year at most), cancelled ones included, money in pounds. A cell that a spreadsheet would run as a formula gets a leading apostrophe, so phone numbers that start with + show one.
163. Demo data: Harbour & Finch has a paid November invoice with a PDF and one fee appeal waiting; Northgate Legal has no card, so its invoice has failed once and can be retried or marked paid from the admin.

## Answers to the plan's open questions (9 Dec 2026, defaults taken)

164. New-client check ignores `cancelled`, `declined`, `expired` and `no_show_firm` (plan Q1; as built in 25 and 147).
165. Deposit services: the fee is a percentage of the full service price, taken as application fee up to the deposit, the rest on the monthly invoice (plan Q2; as 26).
166. Automatic refunds leave the status `cancelled` or `no_show_firm`; `refunded` is only for an admin refund after `completed` or `no_show_client` (plan Q3; as 15 and 125).
167. Libraries approved: `stripe`, `@stripe/stripe-js`, `@daily-co/daily-js`, `socket.io`, `socket.io-client`, `web-push`, `pdfkit` (plan Q4).
168. Any missing test account (Stripe, Daily, Google, Microsoft, SRA) runs on a local stand-in until its key is given (plan Q5; as 65, 104, 132).

## Decided for Phase 10 (PRD 1.1)

169. In the cloud session the `ui-design-rules` skill is not installed either; the `frontend-design` skill is used with PRD section 10 and shadcn/ui defaults (adds to 4).
170. Firms and lawyers approved before Phase 10 stay approved without the new checks. BSB and CILEx lawyers get their first re-check 90 days after the migration (plan Q6).
171. The verifier role is stored as `verifier` on `User.platformRole` and shown as "Verifier". A platform admin can do every verifier task; support cannot verify.
172. Every staff member (admin, support, verifier) can have one linked firm. Only a platform admin sets it, and not on their own staff record.
173. Register links: SRA opens the entry for the number. BSB, CILEx and IAA open the register's search page with the number shown to copy, until number-based links are confirmed (plan Q7; replaces 74).
174. An individual SRA account uses the solicitor's SRA ID. Freelance status comes from the SRA API's field; locally the test data has freelance and non-freelance solicitor numbers.
175. Identity check: the name comes from the Stripe connected account's verified person and is saved when the account updates; the local stand-in uses the sign-up name. The verifier compares the two names by eye and ticks; there is no automatic name match.
176. Video check: 15 minutes in a Daily room through the existing video service (stand-in locally), never recorded, no payment and no fee (plan Q8).
177. Video check slots come from verifiers' weekly hours through `freeSlots`: 2 hours' notice, 14 days ahead. The slot goes to a free verifier not linked to the firm, the one with fewest checks that day. The individual can move it once; after that only a verifier can cancel it, which lets them pick again.
178. An individual account's firm name is the lawyer's name and cannot be edited (as 67). "Remote only" is allowed and hides in-person mode. An individual who wants colleagues signs up again as a firm.
179. IAA levels are 1–3 and categories `immigration` and `asylum_protection`. A firm's level and categories cap its advisers and services. Only areas flagged `immigration` (the seeded Immigration area) need a required level and category; IAA firms and IAA-only advisers can use no other area.
180. A CILEx lawyer can deliver immigration services only after the verifier ticks "authorised for immigration" in the register check. BSB Public Access is ticked by the barrister at sign-up and confirmed by the verifier.
181. Re-checks every 90 days (admin setting), red after 14 days overdue. A failed re-check suspends the individual account or IAA/CILEx firm; for an invited lawyer it suspends only that lawyer.
182. A verifier sees the verification queue, re-checks, firm and lawyer profiles, documents, register contact details, video checks and their own availability; their dashboard shows verification counts only. They cannot open bookings, clients, income, fees, invoices, disputes, appeals, the message log, the audit log, settings or impersonation.
183. Each firm or lawyer page or document a verifier opens is written to the audit log as a read entry.
184. The verifier declaration is a legal document (`verifier-declaration`). Until the latest version is accepted every verifier request but accepting it gets 403.
185. The firm terms get a new version with the line about verifiers; owners re-accept it as in 77.
186. The 7-day expiry reminder runs in the same 03:00 job as the 30-day one.
187. Plan questions 6–8 are answered with their defaults: 170, 173 and 176 stand as decided.
188. A firm or lawyer suspended for an expired document goes back into the verification queue when a new valid document is uploaded. A verifier not linked to the firm (or an admin) re-approves it, which lifts the suspension (PRD W10, replaces admin-only re-approval).
189. The `db:seed` script assumes the Prisma client is already generated; on a fresh clone run `prisma generate` first (the cloud setup does this).

## Decided while building Phase 9

190. The compliance job checks every hour and does its work once per UK day, after 03:00 (a `JobRun` row stops a second run). A restart or a missed hour catches up on the next check.
191. Expiry reminders go 30 and 7 days before a document expires, to the firm's managers (and the lawyer, for a certificate). A document already replaced by a newer approved one gets no reminder.
192. A firm with no approved, in-date insurance, or a lawyer with no approved, in-date certificate, is suspended automatically. A renewal still waiting for our check does not stop this. Approving a covering document lifts an automatic suspension at once; a suspension by staff is never lifted automatically.
193. The nightly SRA check suspends only when the register says "not authorised". A look-up error never suspends. The live SRA API is not wired yet: there is no key and the per-number endpoint is not confirmed, so the stand-in register answers locally.
194. Calendar linking (P-13): only the lawyer links their own calendar, because they sign in to Google or Microsoft. A manager can see who has linked and can unlink anyone in the firm.
195. Busy times are read 90 days ahead. Changes assumption 24: busy times come from the cache refreshed every 10 minutes, with no live call when a client books, so a booking stays fast when Google or Microsoft is slow.
196. Confirmed future bookings are written to the linked calendar (checked every 2 minutes); cancelled, declined or expired ones are removed. Our own events are not counted as busy. Unlinking keeps the events already written.
197. Calendar tokens are stored encrypted (AES-256-GCM) with a key derived from `JWT_SECRET`. Changing that secret means lawyers link again.
198. Without Google or Microsoft keys, a test calendar links locally (busy 12:00–13:00 UK time on weekdays). Production refuses it.
199. Notification choices (P-30) cover booking emails and push alerts only: new and moved bookings, cancellations and no-shows, and refunds (managers only). Approvals, document reminders, invoices, talk-now requests and anything sent to clients always go.
200. Client data requests (A-15) are for platform admins only. A copy is a JSON download. Deletion is refused while the client has an upcoming live booking; otherwise their name, email, phone and case summary on bookings are blanked, their review comments, dispute messages and consent records are cleared, and messages sent to them are deleted. Booking amounts and dates stay for the accounts. Only a masked email and a hash are kept as the record.
201. The read-only view (A-18) lets platform staff see a firm's portal as its owner for 30 minutes. It covers portal pages and files only, refuses every change, and blocks joining calls and calendar linking. Starting and ending it is written to the audit log.
202. Dashboard money: "Clients paid" is payments taken this UK month less refunds; "Our fees" is the platform fees earned on appointments this month. Disputes count as overdue after 24 hours without a reply.

## Decided while building Phase 10

203. Approval needs every check: three for a firm (register, contact, identity) and four for an individual (plus video). An invited lawyer needs register and contact; an individual's own lawyer is covered by the account's checks. Approve only appears, and the API only accepts it, when nothing is missing.
204. Checks can be ticked only while the firm is in set-up or waiting, or the lawyer is waiting. Each tick saves who and when and is audited; an undo is audited too. Nobody ticks a check on their own linked firm.
205. The register check asks the verifier to tick each thing seen on the register (name, active, the regulator's own condition, no restrictions). Re-checks use the same ticks.
206. The video tick needs a booked check whose start time has passed; ticking it marks the check done.
207. Re-checks are for BSB, CILEx and IAA accounts and lawyers. An individual is re-checked on the account only. A failed re-check suspends with the reason "Register re-check: …".
208. An SRA individual who is no longer practising, or no longer freelance, is suspended by the nightly SRA sync.
209. The `.ics` for a video check is a link in the email and on the page, not an attachment.
210. Until Stripe is connected, the payout name is the owner's name when payouts are marked ready (stand-in for 175).
211. A verifier's admin pages are Verification, Firms, Lawyers, Re-checks and Video checks; any other admin address sends them to Verification. Support can read the re-check list but not pass or fail.
212. An invited SRA lawyer's register look-up is stored and shown to the verifier but does not block the invite. An owner or admin who adds their own lawyer details counts as confirmed as working for the firm.
213. Phase 9's read-only firm view (A-18) is for platform admin and support only, never a verifier, and never on the staff member's own linked firm (PRD 5.13).

## Demo logins (local only)

Every login uses the password in `SEED_PASSWORD` in `.env` (default in `.env.example`).

| Role             | Email                                       | Where           |
| ---------------- | ------------------------------------------- | --------------- |
| Platform admin   | `admin@getalawyer.example`                  | `/admin/login`  |
| Platform support | `support@getalawyer.example`                | `/admin/login`  |
| Verifier         | `verifier@getalawyer.example`               | `/admin/login`  |
| Firm owner       | `owner@harbourfinch.example`                | `/portal/login` |
| Firm admin       | `admin@harbourfinch.example`                | `/portal/login` |
| Lawyer           | `lawyer@harbourfinch.example`               | `/portal/login` |
| Client           | no login: Dana Client's booking link, below | —               |

Demo client booking link (works with this machine's `JWT_SECRET`; `pnpm db:seed` prints it again): <http://localhost:8031/booking/hd3V0zIXVPkfmJ5Cb6Q0U6gLajI2lzXUabqolwYH9ew>

Demo video call (client side; the lawyer is `amara@harbourfinch.example`, from My day): <http://localhost:8031/booking/reKnO2kongucTiMyjqNHoViK6EwsfXlc6UC6Stgz34k>

Other firms: `owner@northgate.example`, `owner@calderfamily.example`. Waiting in the verification queue: `owner@riverside.example` (Riverside Immigration Law).

To try sign-up, use SRA number `500004` or `500005` (unused), `500009` (not authorised) or `999999` (not found).
