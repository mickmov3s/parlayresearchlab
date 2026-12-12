# Phase 2 setup — Supabase accounts / sync / push (Michael's steps)

Free tier is enough. No card needed. About 5 minutes. Until this is
done, the site works exactly as now (everything on-device) and the
Account section says “Accounts not set up yet”.

## 1. Create the free project

1. Go to **supabase.com** → **Start your project** → sign in with
   GitHub (mickmov3s) or email.
2. **New project**: name `parlay-research-lab`, pick a strong database
   password (save it in your password manager — you won't need it for
   the site), region closest to Denver (e.g. West US), **Free** plan.
3. Wait ~2 minutes while it provisions.

## 2. Run the schema

1. Left sidebar → **SQL Editor** → **New query**.
2. Open `supabase/schema.sql` in this repo, copy the whole file,
   paste it in, press **Run**. You should see “Success. No rows
   returned”. (Safe to run again later — it won't duplicate tables.)
3. Left sidebar → **Table Editor**: you should see `profiles`,
   `tickets`, `bankroll_settings`, `tail_picks`,
   `push_subscriptions`, each with RLS enabled.

## 3. Allow the site to sign you in (magic link)

1. Left sidebar → **Authentication** → **URL Configuration**.
2. **Site URL**: `https://mickmov3s.github.io/parlayresearchlab/`
3. **Redirect URLs** → Add: `https://mickmov3s.github.io/parlayresearchlab/**`
   (and `http://localhost:8000/**` if testing locally).
4. Email provider is on by default — that's all magic-link sign-in
   needs. No password to remember.

## 4. Copy the two public values and send them to Muse

Left sidebar → **Project Settings** → **API**:

- **Project URL** — looks like `https://abcdefgh.supabase.co`
- **anon public** key — long string starting `eyJ…`

Send Muse exactly those two. Then Muse fills
`SUPABASE_URL` + `SUPABASE_ANON_KEY` in `docs/index.html`, bumps the
version, uploads, and verifies sign-in + sync live.

## Key safety — read this

- The **anon key is public-safe**: it ships in the site code for
  every visitor. Row Level Security (in `schema.sql`) is what keeps
  your tickets private — each user can only touch their own rows.
- The **service_role key is a master key** that bypasses all
  security. **Never** send it to Muse, never paste it into the
  site, GitHub, or chat. Same for the database password.
- Push notifications later need a VAPID key pair: the **public** key
  goes in the site config (`VAPID_PUBLIC_KEY`), the **private** key
  lives only on a server (e.g. a Cloudflare Worker secret). Muse
  will set that up when push sending is built — subscribing is
  already wired and stays disabled/labelled until then.

## What syncs once it's on

- Sign in with an email magic link (Settings → Account).
- Ticket Log, bankroll, daily loss limit, and UI settings sync
  phone ↔ PC ↔ second phone: merge by ticket id, last-write-wins,
  offline changes queue and send when you're back online.
- Signed out / not set up: everything keeps working on-device only,
  exactly like today. Nothing is uploaded without sign-in.
