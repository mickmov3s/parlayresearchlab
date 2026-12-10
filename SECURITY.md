# Security Policy

## What this site is

Parlay Research Lab is a **static site** hosted on GitHub Pages
(`https://mickmov3s.github.io/parlayresearchlab/`). There is no
server of ours, no database, no accounts, and no backend. The page
is one HTML file plus its own feed JSON files, served as static
files.

## What the site does and does not collect

- **Collects nothing.** No analytics, no trackers, no cookies set
  by this site, no forms that send data anywhere.
- **Sends nothing anywhere.** Your Ticket Log and confirmed
  players are saved only in your own browser's local storage, on
  your device. Nothing leaves your device.
- **Loads data only from:** ESPN scoreboards
  (`site.api.espn.com`), Open-Meteo weather/geocoding
  (`api.open-meteo.com`, `geocoding-api.open-meteo.com`), and this
  site's own feed files on GitHub Pages. No other network calls.
- **No secrets, API keys, passwords, or personal data** are in
  this repo. The feeds use only free, public, keyless endpoints.
  If you ever find a credential in this repo, treat it as a bug
  and report it (see below) — it does not belong there.

## Free protections in place

- **HTTPS enforced** by GitHub Pages (Enforce HTTPS is on in
  Settings > Pages). The site never links to `http://` resources.
- **Content-Security-Policy** delivered as a `<meta>` tag in
  `docs/index.html` (GitHub Pages cannot set response headers, so
  a meta tag is the free option that works here). It allows only
  this site's own code, and network calls only to ESPN,
  Open-Meteo, and this GitHub Pages site. No other scripts, no
  `eval`, no external trackers.
- **Service worker** (`docs/sw.js`) caches only the app shell
  (HTML, manifest, icon). Feed JSON is always fetched fresh,
  never served stale from cache, and the worker's scope is
  limited to this site.
- **No user input is executed.** Ticket names and stakes are
  displayed as text only (escaped), never run as code.

## Free GitHub protections to turn on (Settings)

These are all free for a public repo. Turn them on once in the
repo's Settings — they do not cost anything and do not change how
the site looks:

1. **Settings > Code security > Secret scanning** — on, plus
   **Push protection** — on. GitHub blocks a commit that contains
   a known secret (API key, token, password) before it lands.
2. **Settings > Code security > Dependabot alerts** — on.
   There are almost no dependencies here (the site has none; the
   Actions use `actions/checkout@v4` and
   `actions/setup-python@v5`, both pinned by major version), but
   alerts cost nothing.
3. **Settings > Code security > Code scanning** — set up CodeQL
   with the default setup. It scans the Python and JavaScript for
   known bad patterns on every push.
4. **Settings > Branches > Add branch protection rule for
   `main`** — for a solo repo, the safe setting is: block
   force-pushes and block branch deletion. Do **not** require pull
   request reviews for yourself — that would block your own
   uploads. The point is only to stop an accidental
   force-push or delete wiping the site.
5. **Settings > Actions > General > Workflow permissions** —
   keep the feed workflows at `contents: write` (they need it to
   commit the refreshed feed JSON back), and do not grant wider
   permissions. No workflow in this repo needs anything else.

## Reporting a problem

If you find a security problem with this site or repo — a leaked
secret, a broken link that goes somewhere unexpected, a script
that should not be there, or the site asking for information it
should not ask for — open an issue in this repo, or tell the
owner (mickmov3s) directly. Do not post a working exploit
publicly before it is fixed.

## What we will never ask for

This site will never ask you for a password, an API key, a
payment card, a Social Security number, or your home address.
If a page claiming to be this site asks for any of those, it is
not this site — close it and report it.
