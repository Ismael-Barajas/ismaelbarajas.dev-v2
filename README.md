# ismaelbarajas.dev

Personal portfolio website built with Next.js, TypeScript, and Tailwind CSS. Features a Spotify integration showing real-time listening activity, an interactive navigation terminal that narrates the visit, an inline admin view for editing content in place, and a PostgreSQL database via Prisma.

## Tech Stack

- **Framework:** Next.js 16 + React 19 (Node 24)
- **Language:** TypeScript (strict mode)
- **Styling:** Tailwind CSS 4
- **Database:** PostgreSQL via Prisma ORM (`@prisma/adapter-pg`)
- **Auth:** Iron-session (cookie-based sessions), bcrypt password hash
- **Animations:** Motion, GSAP, Typed.js
- **WebGL:** Three.js + React Three Fiber (Dither background), OGL (Plasma background)
- **Data Fetching:** SWR
- **Theming:** Custom useTheme hook (dark by default; light stored in localStorage and applied before first paint)
- **File Storage:** Vercel Blob
- **Rate Limiting:** Upstash Redis
- **Analytics:** Vercel Analytics
- **Testing:** Vitest
- **Integrations:** Spotify Web API (access token cached server-side for its full lifetime to reduce refresh calls) and Steam Web API (presence and library, key kept server-side)

## Features

- Real-time Spotify "Now Playing" widget with animated equalizer bars, a smoothly interpolating progress bar that resyncs against the server, album art color extraction, and palette-driven accent colors (bars, artist text, and the Listen page's plasma background adopt colors derived from the current album art)
- Listen page (`/listen`) with tabs for top tracks (4 weeks / 6 months / all time), playlists, and liked songs
- Steam page (`/play`) with live presence (playing, online, or offline with last seen), the top 5 games by all-time hours, and a "Lately" list of games played in the past two weeks. While a game is running, the About section shows a "playing X" line, and the navigation terminal gets a `steam` command, log lines when presence changes, and a boot-intro line. Steam is optional: without its env vars the feature switches itself off.
- Boot intro: on the first page of a session the navigation terminal appears centered, types a boot log, then docks to the bottom-left corner while the site fades in. Skipped for reduced motion, the "Minimal" effects tier, and the login page.
- Navigation terminal: a fixed panel that logs route changes, hash jumps, outbound links, theme and effects changes, and what Spotify is playing. Under the log is a prompt with tab completion; press `` ` `` (backtick) anywhere to focus it. Commands: `help`, `cd`, `ls`, `pwd`, `theme`, `effects`, `open`, `np`, `steam`, `whoami`, `date`, `clear`, `exit`. `cd` treats the site as a small filesystem (`cd listen/playlists`, `cd #projects`, `cd ..`, `cd -`). `open` follows the contact links edited in the admin view. A nav toggle shows or hides the panel.
- Performance tiers for the WebGL and blur-heavy effects: Auto, Full, Reduced, Minimal. Auto classifies the device from WebGL availability, software-renderer strings, reduce-motion, data saver, CPU/memory hints, then measures frame rate and downgrades if needed. The nav's lightning-bolt toggle (or the terminal's `effects` command) overrides it; the choice is stored in localStorage under `perf` and applied before first paint via `data-perf` on `<html>`.
- Dark/light theme toggle with localStorage persistence
- Responsive portfolio sections: Hero, About, Experience, Projects, Contact
- Smooth scroll with active section tracking and scroll progress bar
- Custom target cursor (native cursor on touch devices and the Minimal tier) and magnetic button hover effects
- Compressions landing page (`/compressions`) for the desktop app, with screenshots served from Vercel Blob and the latest release pulled from GitHub
- Inline admin view (pencil toggle in the navbar, owner only) for adding, editing, deleting, and drag-to-reorder experiences, projects, About content, and contact links; edits open in a side drawer, with photo uploads via Vercel Blob
- Open Graph / social preview images and a generated favicon set
- Claude Code GitHub Action that responds to `@claude` mentions in issues, PR comments, and reviews

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). `npm install` runs `prisma generate` automatically via the `postinstall` hook.

## Environment Variables

Create a `.env.local` file with the following:

```
# Spotify — create an app at https://developer.spotify.com/dashboard
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REFRESH_TOKEN=

# Steam — API key from https://steamcommunity.com/dev/apikey (the account must have spent $5 on Steam)
STEAM_API_KEY=
# Steam — 17-digit SteamID64, shown under Account details
STEAM_ID=

# Database — PostgreSQL connection string
DATABASE_URL=postgresql://user:password@host:5432/dbname

# Admin login — bcrypt hash from `npm run admin:hash` (ADMIN_PASSWORD plaintext is a deprecated fallback)
ADMIN_PASSWORD_HASH=

# Session encryption — any random 32+ character string
IRON_SESSION_SECRET=

# Vercel Blob — create a store at vercel.com/storage/blob
BLOB_READ_WRITE_TOKEN=

# Deployed origin, used by the CSRF origin check (localhost is accepted outside production)
NEXT_PUBLIC_SITE_URL=https://ismaelbarajas.dev

# Optional: Upstash Redis for login rate limiting (and the /orbit download cooldown) that survives serverless isolates
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Optional: raises the GitHub API rate limit for the Compressions latest-release fetch
GITHUB_TOKEN=
```

Spotify refresh tokens expire six months after authorization. To mint a new one, register `http://127.0.0.1:8888/callback` as a redirect URI on the Spotify app, then run:

```bash
npm run spotify:token
```

Sign in when the browser opens, then copy the printed `SPOTIFY_REFRESH_TOKEN` into `.env.local` and the Vercel environment.

Steam needs the profile's privacy settings opened up, or games and hours come back empty. In the Steam profile's Privacy Settings, set "My profile" and "Game details" to Public, and leave "Always keep my total playtime private" unchecked.

If `STEAM_API_KEY` or `STEAM_ID` is missing, the Steam feature turns itself off: the `/api/steam/*` routes return 404, `/play` shows a "not connected" notice, the About line stays hidden, and the `steam` command reports "steam: not connected".

To hide a game from the site (an overlay tool, say), add its app ID to `HIDDEN_APP_IDS` in `lib/steam/config.ts`. The ID is the number in its store URL, `store.steampowered.com/app/{id}`. Hidden games drop out of both lists, and playing one reads as plain "Online". `TOP_N` and `LATELY_N` in the same file set the list lengths.

After setting `DATABASE_URL`, push the schema and seed the database:

```bash
npx prisma db push
npm run seed
```

`npm run seed` is non-destructive: it only fills empty tables and creates the profile if it is missing. To wipe and reseed experiences and projects, run `npm run seed -- --reset`.

Prisma reads `DATABASE_URL` through `prisma.config.ts`, which loads `.env.local` via dotenv.

## Scripts

```bash
npm run dev            # Start development server
npm run build          # Build for production
npm run start          # Start production server
npm run lint           # Run ESLint
npm test               # Run tests
npm run test:watch     # Run tests in watch mode
npm run seed           # Fill empty tables with seed data (non-destructive)
npm run seed -- --reset  # Wipe and reseed experiences and projects
npm run admin:hash     # Generate a bcrypt hash for ADMIN_PASSWORD_HASH
npm run spotify:token  # Mint a new Spotify refresh token (opens a browser)
npm run orbit:snapshot  # Refresh the satellite snapshot /orbit falls back to
npm run favicon -- <image>  # Regenerate favicon.ico, favicon-32.png, apple-touch-icon.png, icon-192/512.png in public/ (uses sharp, installed with Next)
```

## Project Structure

```
├── pages/
│   ├── index.tsx          # Home page (statically generated with ISR)
│   ├── compressions.tsx   # Compressions app landing page
│   ├── listen.tsx         # Spotify listening page (top tracks, playlists, liked songs)
│   ├── play.tsx           # Steam presence and game lists (/play)
│   ├── orbit.tsx          # Hidden satellite globe (/orbit)
│   ├── login.tsx          # Hidden sign-in page (not linked from the site)
│   ├── _document.tsx      # Pre-paint bootstrap for theme, perf tier, and boot intro; favicons; fonts
│   └── api/               # API routes (Spotify, Steam, experience, projects, admin)
├── components/
│   ├── admin/             # Inline admin view: side drawer, forms, sortable list, toolbars, admin bar
│   ├── compressions/      # Compressions landing page sections and atoms
│   ├── layouts/           # Page section components (Hero, About, Experience, etc.)
│   ├── orbit/             # Globe, hero satellite, and the transition to /orbit
│   └── library/           # Reusable UI components (NavBar, NavTerminal, NowPlaying, EffectsToggle, etc.)
├── lib/
│   ├── content/           # Content defaults, icon allowlists, bio {age} helper, server loader
│   ├── adminStore.ts      # Admin view and drawer state
│   ├── cursorStore.ts / toastStore.ts  # Custom-cursor switch-off and admin toasts
│   ├── adminApi.ts        # Admin fetch client and SWR keys
│   ├── orderedRows.ts     # Locked append-to-end, shared order lock, saving the built-in contact links
│   ├── reorderRoute.ts    # Shared handler for the drag-and-drop reorder routes
│   ├── revalidate.ts      # On-demand ISR revalidation after About/Contact writes
│   ├── contactRegistry.ts # Contact links the terminal `open` command reads
│   ├── types/             # Shared content types
│   ├── spotify.ts         # Spotify Web API client with token caching
│   ├── steam.ts           # Steam Web API client and presence/library mapping
│   ├── steam/             # Steam hide list and list sizes, playtime and last-seen formatting
│   ├── steamPresenceFetcher.ts  # Client fetcher for /api/steam/presence
│   ├── orbit/             # Satellite data and snapshot, positions, transition and countdown
│   ├── site.ts            # Site map (sections, pages, listen tabs, contact links) shared by nav and terminal
│   ├── commands.ts        # Pure terminal command interpreter and tab completion
│   ├── navLog.ts          # Terminal log store and describe* helpers
│   ├── intro.ts / introStore.ts  # Boot intro timing and runner
│   ├── perf.ts / perfStore.ts    # Performance tier classification and browser store
│   ├── security.ts        # CSRF origin check and admin input validation
│   ├── rateLimit.ts       # Upstash / in-memory per-IP rate limiter
│   ├── adminPassword.ts   # bcrypt / constant-time password verification
│   ├── session.ts         # Iron-session config
│   └── prisma.ts          # Prisma client
├── hooks/                 # Custom React hooks (useTheme, useAdmin, useContent, useReorder, usePerformanceTier, useNowPlaying, useSteamPresence, useNavObservers, etc.)
├── scripts/               # admin-hash, spotify-refresh-token, make-favicon, orbit-snapshot, make-earth
├── __tests__/             # Vitest test suites
├── prisma/
│   ├── schema.prisma      # Database schema (Experience, Project, Profile, ContactLink models)
│   └── seed.ts            # Seed script (non-destructive; --reset wipes and reseeds every table)
├── prisma.config.ts       # Prisma config (schema path, DATABASE_URL from dotenv)
├── .github/workflows/     # Claude Code @claude-mention action
└── public/                # Static assets, favicons, OG images
```

## Orbit

`/orbit` is a hidden page: a dithered globe with about 800 real satellites drawn where they are right now. They move at their real speed, which is slow to watch, so a `60×` button speeds up time until it is switched off. Nothing on the site links to it, search engines are told not to index it, and `ls`, `help`, and tab completion leave it out. There are two ways in: catch the tiny satellite that sometimes crosses the hero, or type `orbit` or `launch` in the terminal.

**Orbits** come from [CelesTrak](https://celestrak.org) (space stations, GPS, the brightest satellites, and an even sample of Starlink). Production downloads them on the server at most every 12 hours, and browsers never contact CelesTrak. It blocks clients that ask too often, so any failure stops all requests for 12 hours (remembered in Upstash Redis when it is configured, otherwise per server instance) and the last good page stays up.

Development, preview deployments, and local builds use the committed snapshot, `lib/orbit/snapshot.json`. A production build whose download fails uses it too. Positions drift as orbits age, so refresh it now and then, no more than once every two hours:

```bash
npm run orbit:snapshot
```

To make a local production build download live orbits, set `ORBIT_LIVE_DATA=1`.

**The Earth map** (`public/orbit/earth.webp`) is a small grayscale version of NASA's [Blue Marble](https://svs.gsfc.nasa.gov/2915), which is in the public domain. `scripts/make-earth.mjs` made it.

satellite.js also ships WASM builds that this page doesn't use. They hang the Next build, so `turbopack.resolveAlias` in `next.config.js` leaves them out.

## Admin View

Editing happens inline on the homepage. Sign in at `/login`, a hidden page with no link anywhere on the site and no terminal command for it. After signing in you land on the homepage with the admin view on. A pencil toggle in the navbar, shown to the signed-in owner on the homepage only, switches between the normal view and the admin view. While the admin view is on, a floating "Admin view" bar offers Exit and Log out. The old `/admin` panel is gone, and those paths return 404.

In the admin view, Experience, Projects, About me, and Contact links can be added, edited, and deleted in place. Edit and Add open a side drawer; the page updates behind it after a save.

- **About:** bio paragraphs (write `{age}` to show your live age), fact chips (a label plus an icon from a fixed set), and the portrait photo, uploaded to Vercel Blob.
- **Contact links:** a label, an `https://` or `mailto:` URL, and an icon from a fixed set. Until a link is saved, the section shows the built-in links; your first add, edit, delete or reorder saves them as real links. Deleting every saved link brings the built-in links back, so the section is never empty.
- **Reordering:** drag and drop for experiences, projects, contact links, and fact chips. Use the grip handle on a card, or drag a chip directly. Keyboard (Space, then the arrow keys, then Space) and touch work too. Changes save immediately and roll back if the save fails.

Content is stored in PostgreSQL. A `Profile` singleton (row id 1) holds the bio, photo, and facts, and `ContactLink` rows hold the links. The homepage is statically generated with ISR and revalidates every 300s; About and Contact edits trigger on-demand revalidation of `/`. Experience and Projects load client-side from the CDN-cached public APIs, so visitors may see those edits up to about 90s later. The signed-in owner always sees fresh data. If the database is empty or unreachable, About and Contact fall back to the built-in content in `lib/content/defaults.ts`.

Access requires `ADMIN_PASSWORD_HASH`, a bcrypt hash of the admin password. Generate one with:

```bash
npm run admin:hash
```

Plaintext `ADMIN_PASSWORD` still works as a fallback (compared in constant time) but logs a deprecation warning in production. Sessions are managed with Iron-session and expire after one day.

## Security

- **CSRF protection:** Origin/referer validation on all state-changing admin endpoints. `localhost` is only accepted outside production; set `NEXT_PUBLIC_SITE_URL` to the deployed origin.
- **Rate limiting:** Login is limited to 5 attempts per IP per 15 minutes, backed by Upstash Redis when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set (add the Upstash integration from the Vercel Marketplace). Without them it falls back to a per-instance memory store, which does not hold across serverless isolates. If Upstash errors, requests are allowed through rather than locking out the admin.
- **Password storage:** bcrypt hash in `ADMIN_PASSWORD_HASH`; see Admin View above.
- **Admin API access:** All `/api/admin/*` routes require the admin session. Visitors' browsers never call the admin session endpoint; a localStorage hint set at login gates that call. The hint is not a credential, so the server enforces everything. Reorder requests run in a transaction and return 409 if the list changed elsewhere in the meantime. Adds and reorders on the same list take a Postgres advisory lock, so two adds at once can't land on the same position.
- **Input validation:** Server-side validation on all admin POST/PUT routes (type checks, URL format, string length limits, icon allowlists). Contact URLs must be `https:` or `mailto:`, the photo must be a Vercel Blob https URL, and route ids must be all digits.
- **Session cookies:** `httpOnly`, `secure` (production), `sameSite: lax`, 1-day seal TTL
- **Security headers:** HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, and a Content-Security-Policy in report-only mode (check the browser console for violations before switching it to enforcing in `next.config.js`). The CSP allows the inline bootstrap script in `pages/_document.tsx` by sha256 hash; update `THEME_SCRIPT_HASH` in `next.config.js` whenever that script changes.
- **Upload restrictions:** POST only; blob keys must be under `images/`; only JPEG, PNG, GIF, and WebP images allowed (max 5 MB)
- **Album-art fetches:** palette extraction only fetches from Spotify CDN hosts
- **Now Playing caching:** the `/api/now-playing` route sets short CDN `Cache-Control` headers (5 s while a track is loaded, 30 s idle), honors Spotify `Retry-After` on 429s, and serves the last known payload while rate limited, so Spotify quota does not scale with visitor count.
- **Steam caching:** `/api/steam/presence` sets `s-maxage=10` with no stale-while-revalidate, is polled every 10s by the client while the tab is visible, serves the last known status when Steam errors, and honors `Retry-After` on 429s (cached for 5–60 s). `/api/steam/library` sets `s-maxage=21600, stale-while-revalidate=86400`. The Steam API key stays server-side. Header art and avatars load from Steam CDN hosts allowlisted in `next.config.js` (`images.remotePatterns` and the CSP `img-src`), and palette extraction only fetches from those hosts.

## Testing

Tests use [Vitest](https://vitest.dev/) and cover security utilities, rate limiting, API routes, authentication, input validation, uploads, Spotify integration and now-playing caching, Steam presence and library routes, the terminal command interpreter, the navigation log, the boot intro, the typing queue, performance tier classification, the content defaults and `{age}` bio helper, the contact-link registry, drag-and-drop reordering, and the orbit page's data, positions, and transition.

```bash
npm test           # Run all tests once
npm run test:watch # Run in watch mode during development
```

## Deployment

Deployed on [Vercel](https://vercel.com). Add all environment variables in Vercel project settings, including `NEXT_PUBLIC_SITE_URL` and, ideally, the Upstash Redis pair. Ensure your PostgreSQL database is accessible from Vercel's network (e.g., via [Neon](https://neon.tech) or [Supabase](https://supabase.com)). Create a Blob store under Vercel Storage and connect it to your project to enable image uploads.

Run `npx prisma db push` against the production database before deploying this version, since it adds the `Profile` and `ContactLink` tables.
