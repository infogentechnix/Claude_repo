# ReplyBay (WhatsApp CRM)

A self-hosted, multi-user WhatsApp CRM: a shared team inbox, contacts with tags, a sales pipeline,
keyword auto-replies, and approved-template messaging. It uses the **official WhatsApp Cloud API**
(no unofficial libraries, so your number is not at risk of a ban).

Built from scratch in this repo. MJChatSyncs' README served only as a feature list; none of its code was used.

Stack: Next.js 16 (App Router, Server Actions) · Supabase (Postgres, Auth, Realtime) · Tailwind 4 · Zod.

## What it does

| Area | Features |
|---|---|
| Inbox | Live shared inbox (Supabase Realtime), tabs: open / mine / unassigned / pending / closed, search, assign to teammate, unread counts, delivery ticks (sent ✓, delivered ✓✓, read in blue, failed ⚠ with Meta's reason) |
| Smart rules | **24-hour window guard**: free-form replies only while WhatsApp allows them, with a countdown, then it offers a template instead. **STOP/START** handled automatically (Meta requires opt-out handling). **Keyword auto-replies**. **No duplicate replies** when Meta retries a webhook |
| Contacts | Auto-created from inbound messages, tags, email, notes, deal value, tag filter, start a conversation with a template |
| Pipeline | Kanban by stage with counts and deal totals; custom stages and colours |
| Team | Owner / admin / agent roles, invite by email, audit log of sensitive actions |
| Leads | Source (website, QR code, ads, referral, ...) and campaign on every contact; Won/Lost from the pipeline's Won and Lost stages, with a lost reason; first-reply time measured from the customer's first message to the first reply from a person (auto-replies don't count); full change history |
| Dashboard | New leads per day, leads and win rate by source, open pipeline value by stage, lost reasons, average first-reply time, leads still waiting; per-person figures for owners and admins only; periods counted in an Australian time zone |
| Lead capture | Tracked WhatsApp links per campaign: a print-ready **QR code** (SVG), a **website button** snippet and an optional hosted **lead form** (`/f/CODE`). The link's pre-filled message ends in `[ref CODE]`, so the new contact is credited to that source and campaign automatically; clicks, form sign-ups, leads and wins are counted per link |
| Plans and billing | 14-day free trial, no card needed. Then Starter A$49, Growth A$129 or Pro A$299 a month (GST included) through Stripe Checkout, with a tax invoice showing the ABN. Plan limits on users and lead links are enforced in the database. When a plan lapses, replies, templates, new links and new users pause, while incoming messages are still saved and STOP still works. Owners manage cards, invoices and cancellation in Stripe's billing portal |
| Consent (Australia) | Marketing consent recorded per contact as **express** or **inferred** with how and when (Spam Act 2003); STOP withdraws it and it can't be re-recorded until START; reminders not to store sensitive information (Privacy Act 1988) |

## Security design (and what the original lacked)

| Risk | How it is handled here |
|---|---|
| Forged webhook messages | Every POST must carry a valid `X-Hub-Signature-256` HMAC made with your Meta app secret; otherwise 401. Body capped at 1 MB |
| One customer's data leaking to another workspace | Postgres Row-Level Security on every table, plus composite foreign keys so a row can never point into another workspace. Tested in `tests/rls.test.ts` against the real migration |
| Stolen WhatsApp tokens | AES-256-GCM encrypted, bound to the account id, in a table **no signed-in user can read**. Only the server decrypts, just before sending |
| Forged "sent" messages or self-promotion to admin | Messages, memberships and the audit log can only be written by the server |
| Undoing a customer's STOP | Agents cannot change `opted_out`; only an inbound START can |
| Debug or admin backdoors | None. No "developer bypass"; signed-out users always go to `/login` and every action re-checks the session |
| XSS / clickjacking | React escaping, no raw HTML, CSP, `X-Frame-Options: DENY`, HSTS, nosniff |
| Bad input | Zod validation on every server action and on the webhook payload |

## Setup (free tiers)

### 1. Supabase (free)
1. Create a project at supabase.com.
2. In the SQL editor, run `supabase/migrations/0001_init.sql`, then `0002_member_lookup.sql`
   (or `npx supabase link && npx supabase db push`).
3. Auth → Providers: keep Email on. Auth → URL configuration: set the site URL to your domain.

### 2. Meta / WhatsApp Cloud API (free to set up)
1. At developers.facebook.com, create an app of type **Business** and add **WhatsApp**.
2. Note the **Phone number ID** and **WhatsApp Business Account ID** (WhatsApp → API Setup).
3. In business.facebook.com → Settings → System users, create an admin system user, assign the app,
   and generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`.
   This token does not expire.
4. Copy the **App secret** (App settings → Basic).

### 3. Run it
```bash
cp .env.example .env.local   # fill in the values; generate keys with openssl rand -hex 32
npm install
npm run dev
```
Sign up, create your workspace, then go to **Settings → WhatsApp numbers** and connect the number
(the token is checked with Meta before it is saved).

### 4. Webhook
Meta needs a public HTTPS URL. In Meta → WhatsApp → Configuration, set:
- Callback URL: `https://YOUR-DOMAIN/api/whatsapp/webhook`
- Verify token: your `WHATSAPP_VERIFY_TOKEN`
- Subscribe to the **messages** field.

For local testing, use a tunnel such as Cloudflare Tunnel (free).

### Hosting
Any Node 20+ host works. Free options: Netlify (commercial use allowed), Cloudflare via OpenNext,
or a small VPS. Vercel's free Hobby plan is for **non-commercial** use only.
Run this repo's `launch-security-locks` audit before every deploy.

#### Cloudflare Workers (free plan), deployed from GitHub
1. Workers & Pages: create a Worker named `whatsapp-crm` (it must match `wrangler.jsonc`).
   If Git **Connect** is greyed out, the Worker needs one uploaded version first.
2. Settings → Builds → Connect the repo:
   - Path: `/whatsapp-crm`
   - Build command: `npx opennextjs-cloudflare build`
   - Deploy command: `npx wrangler deploy`
   - Leave preview builds off unless every branch has passed the security audit.
3. Settings → Variables and secrets. Add as **Secret** (runtime, not build variables):
   `SUPABASE_SECRET_KEY`, `ENCRYPTION_KEY` (64 hex chars: `openssl rand -hex 32`),
   `META_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`.
   The public Supabase URL and publishable key are already in `wrangler.jsonc` `vars`.
4. Supabase → Authentication → URL Configuration: set the Site URL to the Worker's address.

## Costs to know about
- Software, Supabase free tier and replies inside the 24-hour customer-service window: free.
- **Templates you send first (marketing, utility, authentication) are charged per message by Meta**,
  at rates that vary by country. Check Meta's WhatsApp pricing page.
- Supabase free projects pause after a week without activity.

## Development
```bash
npm test          # 126 database and unit tests: RLS isolation, billing, lead capture, demo data, webhooks
npm run e2e       # browser tests: registration, sign-in, trial, demo data (see "Testing like a client")
npm run typecheck
npm run lint
npm run build
```

## Australian compliance notes
- **Spam Act 2003:** send promotions (marketing templates) only to contacts whose consent is recorded; name
  your business and keep STOP working in every message. Replies to a customer who messaged you first are
  not promotions. The CRM keeps a dated record of each consent change in `lead_events`.
- **Privacy Act 1988:** collect only what you need to follow up the lead, publish a privacy policy that says
  you use WhatsApp (Meta) and where data is stored, and don't put sensitive information in notes.
- **Lead form (APP 5 + Spam Act):** the form shows a collection notice (who collects, why, that WhatsApp/Meta
  and the CRM provider may store data overseas, how to access or correct it) and needs a link to your
  privacy policy. The marketing checkbox starts **unticked**; only a tick records express consent, with the
  form name and time. A contact who replied STOP is never re-consented by a form.
- **Staff figures:** the dashboard's team table shows work activity only. Tell staff it is tracked
  (required in NSW and the ACT under workplace surveillance laws).
- This is product design, not legal advice; have the terms and privacy policy reviewed before launch.

## Rolling back the leads dashboard (migration 0006)
1. Redeploy the app from before it: `git revert <the leads commit>` and push (or roll back to the previous
   version in Cloudflare > Workers > whatsapp-crm > Deployments). The old app ignores the new columns, so
   it works with the database as it is; you can stop here and keep the data.
2. Only if you also want the data gone: run `supabase/rollback/0006_leads_down.sql` in the Supabase SQL
   editor. It deletes lead sources, won/lost, consent records and lead history. Export them first if needed.

## Turning on billing (Stripe)
1. Create the three monthly prices in AUD, **tax-inclusive**, with the lookup keys `crm_starter_monthly`,
   `crm_growth_monthly` and `crm_pro_monthly` (amounts A$49, A$129, A$299). The app finds prices by lookup
   key, so no price ids go in the code.
2. Stripe → Developers → Webhooks → add `https://<your-site>/api/stripe/webhook` with the events
   `checkout.session.completed`, `customer.subscription.created`, `.updated`, `.deleted`, `.paused`,
   `.resumed`, `.trial_will_end`, `invoice.paid` and `invoice.payment_failed`.
3. Turn on the customer portal (Settings → Billing → Customer portal): allow cancelling, switching between
   the three prices, updating the card and downloading invoices.
4. In Cloudflare → Workers → whatsapp-crm → Settings → Variables and secrets, add **secrets**
   `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Never use a `NEXT_PUBLIC_` name for them.
5. Optional: once Stripe Tax has your GST registration, set `STRIPE_AUTOMATIC_TAX=on`.

Until the secrets are set, the billing page shows the plans but says billing isn't switched on yet.

## Testing like a client (end-to-end)
Playwright drives a real browser through what a client does. The public tests need no account; the
journey test registers, sets up a workspace, checks the 14-day trial, loads demo data, replies in a demo
chat, removes the demo data, signs out and signs back in.

```bash
npm run e2e                                                     # against npm run dev (needs .env.local)
E2E_BASE_URL=https://whatsapp-crm.infogentechnix.workers.dev npm run e2e   # against the live site
```

The journey gets its account one of two ways:
- **Admin mode** (recommended): set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY`. A new
  `e2e-…@example.com` user is registered with Supabase's `generateLink`, which returns the confirmation link
  instead of emailing it, so no email is sent. The test opens that link like a client would, and deletes the
  user and workspace at the end.
- **Existing account**: set `E2E_EMAIL` and `E2E_PASSWORD` for a confirmed account with no workspace yet.
  Nothing is deleted afterwards.

Without either, only the public tests run (sign-up and sign-in validation, protected pages, bad links).

## Demo data for clients trying it out
New workspaces open on the dashboard, where **Getting started** offers **Load demo data**: 10 made-up
leads with WhatsApp chats across the pipeline, so the Inbox, Pipeline and Dashboard aren't empty. They use
ACMA's fictional 0491 570 xxx numbers and sit on a "demo number" that never talks to WhatsApp: replies in a
demo chat are only recorded, and the database stops demo contacts from ever being messaged from a real
number. **Remove demo data** deletes all of it. Only owners and admins can load or remove it.

To roll back migration 0009, redeploy the earlier app, then run `supabase/rollback/0009_demo_data_down.sql`.

## Sign-up emails (do this before inviting clients)
Supabase's built-in email sends only about **2 emails an hour** for the whole project, so the third client to
sign up in an hour never gets their confirmation link. Use your own SMTP provider:
The live setup uses **Resend** (free: 3,000 emails a month, 100 a day) on `infogentechnix.com`, whose DNS is
hosted at **Bluehost**. Resend's records sit on the `send`, `rsend` and `resend._domainkey` names, so the domain's
existing mail records (MX to Bluehost and Google, the root SPF and DMARC) stay as they are.
1. Sign up at resend.com, open **Domains → Add domain**, enter `infogentechnix.com` and pick the region
   closest to Australia (Tokyo, `ap-northeast-1`).
2. In Bluehost, open **Domains → infogentechnix.com → DNS → Advanced DNS** and add the three records Resend
   shows (in **Refers to** pick *Other Host* and type only the name), copying each value from Resend:
   - **TXT** `resend._domainkey`: the full DKIM key (about 220 characters, `p=MIGf...IDAQAB`)
   - **CNAME** `send` → `send.forge.rmta.net`
   - **CNAME** `rsend` → `rsend-apne1.forge.rmta.net`

   A CNAME cannot share its name with any other record, so `send` must have no MX or TXT row of its own.
   Leave **Enable receiving** off in Resend: it would add an MX on the root domain and take over info@ mail.

   Do not edit or delete the existing root MX, SPF or DMARC records. Then click **Verify** in Resend.
3. In Resend, open **API Keys → Create API key** with *Sending access* only. Copy it once; it goes straight
   into Supabase and nowhere else.
4. In Supabase, open **Authentication → Emails → SMTP Settings**, turn on custom SMTP and enter: sender
   email `no-reply@infogentechnix.com`, sender name `ReplyBay`, host `smtp.resend.com`, port `465`,
   username `resend`, password = the Resend API key.
5. Under **Authentication → Rate Limits**, raise "emails sent per hour" to about 100.
6. Optionally edit the email templates under Authentication → Emails so they carry your brand.

To use another provider (MailerSend, Brevo, ...), follow the same steps with its DNS records and SMTP details.

## Rolling back billing (migration 0008)
Cancel any live Stripe subscriptions first, redeploy the earlier app, then run
`supabase/rollback/0008_billing_down.sql` to remove plans, the trial and the limits.

## Rolling back lead capture (migration 0007)
Same two steps as above: redeploy the earlier app version, then (only if you want the data gone) run
`supabase/rollback/0007_lead_capture_down.sql`. Contacts keep the source they were credited with; the links,
their counters and the contact-to-link reference are removed, and printed QR codes stop working.

## Roadmap ideas
Broadcasts to a tag segment (templates only, with opt-out respected), media messages, saved quick
replies, AI-suggested replies and lead scoring (using this repo's `openrouter/` or `kimi/` clients),
drag-and-drop pipeline, CSV import, a website chat widget.
