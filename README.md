# PlayZone — PS5 gaming café management

A Next.js App Router / React / TypeScript application with Tailwind CSS, Supabase PostgreSQL, Auth, Realtime and Storage. Customer-facing website plus a separate staff dashboard. **Source implementation, not a deployed or certified production system.** Read the verification status before launch.

## Version 1.1 — new controller pricing

| Joysticks | LKR/hour | LKR/30 min |
|---|---:|---:|
| 1 | 500 | 250 |
| 2 | 600 | 300 |
| 3 | 700 | 350 |
| 4 | 800 | 400 |

Both online and walk-in bookings use the new rates. The frontend shares `lib/domain.ts` for displayed prices; the database trigger `set_booking_rate` calculates and stores the authoritative rate at insertion. Existing reservations (including upcoming reservations), active sessions and historical records retain their originally agreed rate. Previously paid amounts are unchanged. A cancelled booking rebooked as a new reservation uses the new price.

### Upgrading an existing v1.0 database

1. Back up your database; test the upgrade on a separate copy of your database first.
2. Pause public bookings and staff mutations while upgrading (take the old deployment offline or restrict access).
3. In Supabase SQL Editor, run `supabase/migrations/001_joystick_pricing_v1_1.sql` **once**, as a single query. It converts the generated price column to a regular stored column without changing existing values, adds the pricing trigger, expands the allowed controller counts and updates the RPCs. It does not delete customer records. If an error occurs, stop and investigate; do not rerun the fresh schema on existing data.
4. Deploy the new application files with the same environment variables. Verify all four rates, existing booking prices, payment history and overlapping booking rejection before reopening. Use the included integration test only on a disposable empty database, never on production.
5. For rollback, restore a tested backup and the corresponding application version together; reconcile any transactions taken after backup. Do not simply restore the old application after accepting new controller bookings.

**New database?** Run only `supabase/schema.sql`; it already includes v1.1. Do not run the migration afterward.

## 1. What is included

- `/`: responsive dark-neon landing page, live station status, pricing, concept gallery, contact and testimonial placeholder (no fabricated reviews).
- `/gallery`, `/contact`: gallery and real database-backed contact inbox.
- `/book`: automatic assignment, exact estimated price, whole-slot availability, booking confirmation and idempotent retry while the form stays open.
- `/confirmation`: private bearer-token lookup; only the holder of the random code can retrieve the booking. No phone number or name is returned by the public lookup.
- `/admin/login`, `/admin`: Supabase email/password sign-in, admin allowlist, console status, walk-ins, actual-time billing, booking filtering and pagination, cancellation/start/end, payments, revenue, image upload/edit/delete, settings and contact inbox.
- `supabase/schema.sql`: tables, constraints, RLS, explicit grants, atomic RPCs, seed data, private token storage and public gallery bucket.
- `tests/`: local domain/static checks and live integration suite for a disposable Supabase project.

## 2. Install on Windows (PowerShell)

1. Install current Node.js 22 LTS or newer supported LTS and VS Code. Extract the ZIP and open its `playzone` folder in VS Code. Open Terminal > New Terminal.
2. Run:

   ```powershell
   npm install
   Copy-Item .env.example .env.local
   npm run dev
   ```

3. Open `http://localhost:3000`. Public layout and clearly labeled concept illustrations render without credentials. Booking, status and contact services are intentionally disabled/unavailable until configured. Admin login cannot work without the database.
4. If you are on macOS/Linux, use `cp .env.example .env.local` instead.

The npm registry was not reachable in the generation environment, so the archive intentionally has **no fabricated package-lock.json**. `npm install` creates it. Commit that lockfile before deployment and use `npm ci` subsequently. Run `npm audit` and check the latest framework security releases before going live. Dependencies are declared as compatible ranges; do not blindly apply breaking upgrades.

## 3. Set up Supabase (first run)

1. Go to https://supabase.com/dashboard and create a new project. Choose a nearby available region and save the database password securely. A separate disposable project is recommended for integration tests.
2. In the project SQL Editor, open a new query, paste the entire contents of `supabase/schema.sql`, and run it once. It is transactional; if there is an error, do not proceed until fixed. Do not run it against an existing live database or re-run it after success. Future schema changes should be separate migrations.
3. In Table Editor, verify `consoles` contains exactly `PS5 1` and `PS5 2`; verify `cafe_settings` contains id 1. Check that the `playzone-gallery` bucket exists. The schema adds `availability_revision` to the `supabase_realtime` publication if that publication exists; if needed, enable Postgres Changes for that table in the project dashboard. Never publish bookings, sessions, payments or contact messages.
4. In Project Settings / API Keys (or Connect), obtain the Project URL, publishable key (or legacy anon key) and server secret key (or legacy service_role key). **Do not send the secret key in a chat, screenshot or Git commit.** Edit `.env.local`:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
   SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_SECRET_OR_SERVICE_ROLE_KEY
   RATE_LIMIT_SECRET=YOUR_RANDOM_SECRET
   ```

   Generate the last value locally: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Only the first two variables are public. The service key is used exclusively in server-only code and the integration test. The rate-limit secret protects the hash of the IP address. Do not prefix these last two variables with `NEXT_PUBLIC_`.
5. Under Authentication > Users, create the owner's user (email, strong password, confirm email if applicable). Disable public sign-ups in Auth settings; customer accounts are not needed. Copy the created user's UUID. In SQL Editor run, replacing only the UUID:

   ```sql
   insert into public.admin_profiles (id, role)
   values ('OWNER_USER_UUID_HERE', 'admin');
   ```

   Never allow a browser to create or change admin roles. An authenticated user without this row has no admin access. Do not share the owner's password; provide a secure password handover. Password reset/account recovery is managed through Supabase's owner/operator process, not a public signup or recovery page in this application.
6. Stop/restart the dev server after adding environment variables (`Ctrl+C`, then `npm run dev`). Visit `http://localhost:3000/admin/login` and sign in.
7. In Café settings, enter actual phone, WhatsApp (international digits), address, Google Maps HTTPS link, social links and opening/closing times. Default timezone `Asia/Colombo` is inferred from LKR, not confirmed by the owner; change it if required. Online booking remains disabled until both opening and closing times are saved. Settings currently use the same hours every day, same-day opening/closing only.
8. In Gallery management, replace all concept images with actual café photos. Upload JPEG/PNG/WebP up to 4 MB, or use a trusted HTTPS URL. The first sorted gallery image is also the home hero. Obtain permission to use photos and testimonials; the testimonial section is an empty state until genuine quotes are supplied (edit `app/page.tsx` to publish approved reviews). Staff can manage gallery content and contact details without code.

## 4. How the booking engine works

All times are stored as `timestamptz` (UTC instants) and displayed in the configured timezone. Slot requests use the configured local date/time and a whole-minute duration. Both consoles are checked for the **entire** half-open interval `[start,end)`. Adjacent reservations are valid. The browser estimate is not used to calculate the stored rate or final bill.

`reserve_booking` obtains a PostgreSQL transaction-scoped advisory lock shared by all booking/session mutations, checks opening hours and finds the lowest available station number. The database has a GiST exclusion constraint over station + time range for reserved/active records, plus partial unique indexes for active booking and active session per console. These are independent backstops. If two customers race, the second transaction rechecks after the first; if both consoles are reserved, subsequent requests fail. Only the server service role can call these functions. This does not rely on localStorage.

Online booking issues a 256-bit private access token using browser Web Crypto, posts it over HTTPS, and stores only its SHA-256 hash. The public confirmation link uses a URL fragment, which is not sent to the server in HTTP URLs; lookup posts the token in the body. The booking reference is not an access credential. A retry of the same submission in the open form uses the same token and returns the same booking. If a page is closed or refreshed before a response is received, that token may be lost; contact staff before submitting another reservation. Save the link; there is no SMS or email delivery or self-service recovery. Anyone who obtains the link can view that booking, so keep it private.

Reactivity: public clients subscribe to changes of one revision row that contains no customer data; they also recheck on a 15-second interval (and booking form on focus). Home station status is current status, not a guarantee for a future slot. The booking RPC is always the final authority. Staff dashboard refreshes every 15 seconds when not editing an input. The timer is visual; the database clock controls billing.

## 5. Staff workflow and operating decisions

1. For an online booking, click **Start booked session** at or after its reserved start and before its reserved end. For walk-ins, use either available station and enter optional name and controller count. Leave start blank for exact current database time, or enter a local start up to 24 hours earlier if needed.
2. An open-ended walk-in blocks that console from new online bookings until ended when no future reservation exists. If a future reservation already exists, the walk-in can occupy only the time before that reservation; staff must end it by that cutoff. An overdue active session blocks new bookings on that console until ended. The software cannot physically stop the PS5 or prevent staff from overrunning a reservation. A second active session is always rejected. A missed booking can be cancelled; automatic no-show cancellation is not enabled.
3. End the session. The database computes `hourly_rate × elapsed_seconds / 3600`, rounded to two LKR decimal places, and creates an unpaid payment record. Online bookings are estimated by reserved duration but final charges use actual play time, including late starts/early ends/overruns. This is a business-policy assumption to confirm with the owner.
4. Mark the completed session paid after receiving money. Mark unpaid to reverse the paid status (audited in `payment_events`). This records payments, not card processing, refunds or partial deposits. The dashboard reports collected payments by payment date (local timezone; Monday start of week); joystick totals are all-time. Total completed sessions include paid and unpaid. The unpaid balance is displayed separately. There is no payment gateway or automated PS5 control.
5. Contact messages are saved to the staff inbox; no email or WhatsApp automation is configured. Staff can mark them read.

Other defaults to confirm: booking durations 15–480 minutes with one-minute increments, online bookings up to 60 days ahead, daily same-day hours, no deposits, no automatic no-show penalties or booking cancellation by customers. Walk-ins are staff-controlled and may be started outside published online hours. Timezones with daylight-saving ambiguity should be separately tested before use; Colombo is the intended default. Changing hours/timezone does not modify existing reservations.

## 6. Database relationships

- `auth.users` → `admin_profiles` (one-to-one admin allowlist)
- `consoles` → `bookings` → `gaming_sessions` → `payments` (a booking has at most one session and a session one current payment)
- `consoles` → `gaming_sessions` (one active session per station)
- `gaming_sessions` → `payment_events` (payment change audit)
- `gallery_images`, `contact_messages`, `cafe_settings` support website content.
- `availability_revision` is the only public database-readable table. `rate_limits` is private and stores HMAC-hashed network identifiers, not raw IPs.

RLS and grants allow authenticated admins to read business records only; all business mutations are server-authorized and use the service credential. Non-admin authenticated users cannot read admin records. Public API routes whitelist fields, validate via Zod and apply database rate limits. The rate limiter trusts the Vercel-provided `x-vercel-forwarded-for` header; local requests use a common fallback bucket. For other hosting environments, configure a trusted proxy/IP source first. Add bot protection and traffic monitoring before a public launch; rate limiting is not complete abuse prevention. No secrets should be committed. Customer names/phone numbers are stored only in the private database and shown to authorized staff; configure a retention/deletion policy, privacy notice, backups and access review with the owner. The confirmation lookup does not expose personal contact details. Uploaded gallery images are public by design.

## 7. Verification and launch tests

Local checks executed in the generation environment:

```sh
npm test                  # 11 passed: pricing, overlap model, timezone, source/schema assertions
npm run check:source      # 27 TS/TSX files; no syntax/transpilation errors
```

The second command is **not** full TypeScript type checking. Static schema assertions are **not** an executed PostgreSQL migration or concurrency proof. The source environment had no npm registry access and no live Supabase credentials. Full dependency installation, TypeScript semantic checking, framework build, SQL execution, integration, real browser rendering, accessibility, storage uploads and deployment were not verified there. No package lock is included. Run all of the following after configuration:

```sh
npm install
npm run typecheck
npm run build
npm test
npm run check:source
```

For the live database integration test, use a brand-new **disposable** project with the schema applied and its credentials in `.env.local`. Add `PLAYZONE_TEST_DATABASE=disposable` to that file only. The test changes opening hours and creates/removes fixture data and test accounts; never point it at production. Then:

```sh
npm run test:integration
```

It checks real simultaneous reservations, two-console capacity, crossing/adjacent slots, cancellation, retry token lookup, walk-in duplication, actual billing, payment/revenue and RLS authorization. It must pass before launch. The script uses the service key locally; do not run it in a browser. Remove the test variable and switch back to the intended project afterward.

Manual acceptance checklist (not yet executed):
- [ ] Run full build and inspect console/network errors at mobile, tablet and desktop widths.
- [ ] Configure business details, book through the UI; verify all four hourly and fractional prices and assigned console/reference. Save link, open private browser, verify only matching booking information; invalid token fails.
- [ ] Open two or three independent browsers and submit the same slot; exactly two reservations, third rejected. Check real-time status after admin cancellation. Try boundary and out-of-hours slots.
- [ ] Sign in with an admin, verify an ordinary authenticated user and signed-out user cannot enter dashboard or read business data directly. Check Supabase security advisor and storage permissions.
- [ ] Start booked session during its slot; start walk-in on another station; verify second active session rejected. End both, check actual amounts, paid/unpaid and revenue report. Check walk-in cutoff behavior before an upcoming reservation.
- [ ] Submit real contact message, see it in admin inbox, mark read. Upload, replace and delete a gallery image, check public gallery. Check all links, keyboard navigation, contrast and screen-reader labels.
- [ ] Verify timezone and local revenue day boundaries. Review privacy and data retention requirements, owner training, backups and recovery, platform billing, monitoring, spam protection, and security patch policy.

## 8. Deploy to Vercel after tests pass

1. Initialize a private Git repository (`git init`, `git add .`, `git commit -m "PlayZone"`). Confirm `.env.local` is ignored (`git status`). Push to your private GitHub repository, or use Vercel CLI if already installed.
2. In https://vercel.com/new import the repository, choose Next.js, root directory `playzone` if nested, Node.js 22 or a compatible supported LTS. Use `npm run build`. Install dependencies from the locally generated lockfile.
3. Set the four environment variables from step 3 in Vercel Project > Settings > Environment Variables. Use distinct preview/test and production databases if possible. Do not expose the service key in client code. Configure project access so preview deployments are not publicly accessible if they use sensitive data.
4. In Supabase Auth URL Configuration set the final HTTPS Vercel/custom domain as Site URL. Configure approved redirect URLs as needed; the included login uses password authentication, not OAuth. Test admin login after deploy.
5. Attach the owner's real domain, verify DNS/HTTPS, run the acceptance checklist on deployed staging and production, enable error/uptime monitoring and scheduled backups, and configure an operational contact for booking disputes. Vercel request limits are why uploads are capped at 4 MB; larger images should be resized before upload.
6. Handover the admin login securely. Keep a maintenance agreement for updates, backups, monitoring, data retention, incident response and future changes. Verify current Vercel/Supabase commercial plan terms and quotas before accepting paid business traffic.

Official references: https://nextjs.org/docs • https://supabase.com/docs/guides/database/functions • https://supabase.com/docs/guides/database/postgres/row-level-security • https://vercel.com/docs

## 9. Project structure / stage log

| Stage | Created or updated files | Verification |
| --- | --- | --- |
| Architecture & scaffold | package.json, tsconfig.json, next.config.ts, postcss.config.mjs, .env.example, .gitignore | JSON/source checked; install unavailable |
| Frontend | app/layout.tsx, app/page.tsx, app/globals.css, app/book, app/confirmation, app/gallery, app/contact, components/site.tsx, components/station-cards.tsx, components/public-forms.tsx, public/images | TSX syntax and SVG XML checked; browser not run |
| Database | supabase/schema.sql | Static constraint/permission tests; migration not executed |
| Authentication/security | lib/supabase.ts, proxy.ts, lib/api.ts, lib/validation.ts, app/admin/login, app/admin/actions.ts | Source checks; live auth/RLS test supplied, not run |
| Booking/assignment | app/api/booking, app/api/availability, app/api/confirmation, app/api/status, lib/domain.ts, schema RPCs | Domain tests pass; live races not run |
| Admin dashboard | app/admin/page.tsx, components/admin-live.tsx | Syntax; browser/auth unverified |
| Walk-ins/billing | schema RPCs, app/admin/actions.ts, admin dashboard | Pricing tests pass; live session test supplied |
| Revenue/payment | revenue_report, payments/payment_events, dashboard | Live tests supplied, not run |
| Contact/gallery | app/api/contact, public forms, admin actions, storage bucket | Source checks; upload/contact end-to-end unverified |
| Test/deployment | tests/*, README.md | Eight local tests pass; registry/build/database blocked |

Do not market this as a fully tested production system until the live tests and owner acceptance are complete.
