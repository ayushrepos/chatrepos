# ChatRepos

**Anonymous chat, without the account setup.** ChatRepos pairs people for one-to-one conversations and lets anyone create or join code-based group rooms. It runs on React, Cloudflare Pages Functions, and Turso.

## Features

- Anonymous random one-to-one matching
- Create and join named group rooms with 8-digit numeric codes and a 10-member limit; room creators join automatically, approve new members, and pass host controls to the earliest remaining member when leaving
- Optional split-view video calls in one-to-one and group chats: the video pane sits on the left with a self-view inset, the chat thread stays on the right (stacked on small screens), and the call uses browser WebRTC with room-scoped signalling over the existing polling API
- Photo, voice note, and sticker messages in one-to-one and group chats; images are compressed in the browser, voice notes are capped at three minutes, and media is fetched on demand through an authenticated endpoint
- Live "people online" presence and activity counts on the homepage, updated from a lightweight heartbeat while a tab is visible
- Soft lavender interface with flat rounded surfaces, white capsules, and plum accents, plus a matching low-glare dark mode
- Group-room activity notices show member departures, host/admin removals, and room locks or unlocks while the room remains active
- Admin dashboard for creating and monitoring rooms, viewing and kicking group-room participants, locking rooms, and closing rooms
- Chat and room records are stored in Turso while a conversation is active; all room-linked records, including uploaded media, are deleted from the live database when a random chat ends, the last group member leaves, or an admin closes the room. Provider-managed backups or operational logs may have separate retention.
- Responsive interface with bundled shadcn-style primitives; no user accounts required

## Tech stack

React · Vite · Cloudflare Pages Functions · Turso (libSQL)

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.dev.vars.example` to `.dev.vars` and set your Turso database URL, auth token, a private admin password of at least 16 characters, and a separate `SESSION_SECRET` of at least 32 random characters.
3. Apply any unapplied database migrations from `migrations/` to Turso in order: `001_group_rooms.sql`, `002_tab_disconnect.sql`, `003_room_host_and_admission.sql`, `004_room_lock.sql`, `005_room_events.sql`, `006_usage_metrics.sql`, `007_message_media.sql`, `008_site_presence.sql`, `009_fast_visitor_presence.sql`, `010_video_signals.sql`, `011_room_video.sql`, `012_room_video_controls.sql`, and `013_meeting_locks.sql`. Run each migration once. Video calls need `010_video_signals.sql`, the per-room video flag from `011_room_video.sql`, and the host mute/camera flags from `012_room_video_controls.sql`; `/api/video-signal` returns 503 until the signal table exists.
4. Run `npm run dev` to build the app and start Cloudflare Pages Functions locally with Wrangler.

Back up the database before applying migrations.

## Deploy to Cloudflare Pages

1. Create a Cloudflare Pages project named `chatrepos` from this repository, or authenticate Wrangler with `npx wrangler login`, create a `chatrepos` project with `npx wrangler pages project create chatrepos --production-branch main`, then run `npm run deploy`.
2. Set the build command to `npm run build` and the output directory to `dist`.
3. In **Workers & Pages → your Pages project → Settings → Variables and Secrets**, add these as encrypted secrets for both production and preview:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `ADMIN_PASSWORD` (at least 16 characters; keep it private)
   - `SESSION_SECRET` (at least 32 random characters; keep it private and separate from the admin password)
4. Enable the `nodejs_compat` compatibility flag for the Pages project, or deploy with the included Wrangler configuration.
5. Apply any unapplied Turso migrations in order, then deploy. Open `/admin` to sign in and monitor rooms, manage participants, lock rooms, or close rooms.

The Pages Functions are in `functions/api/`; their file paths map directly to `/api/*`. Turso remains the database. Cloudflare supplies the visitor country code used by the age-gate country suggestion.

Open `/api/health` on the deployed site to check that the runtime database secrets, Turso connection, and required schema are available. The response never includes secret values. The admin dashboard shows authenticated, real aggregate statistics and hourly/daily activity graphs from the `usage_metrics` table; the numbers are recorded by database triggers and are not sample data.

Admin sessions use a signed, HttpOnly, SameSite=Strict cookie. Anonymous chat sessions use a separate server-issued, signed, HttpOnly, SameSite=Lax cookie; the public session ID is only an identifier and is never accepted as proof of identity. The dashboard shows room codes, anonymous participant identifiers, connection state, and join times; it does not display message contents. Codes can be copied or concealed in the dashboard and in group rooms. Admins and the current group-room host can view participants, kick members, and lock or unlock a room. If the host is kicked or leaves, host controls transfer to the earliest remaining member. Locking a group room rejects pending join requests and prevents new participants from joining, while current participants can continue chatting. Group rooms allow up to 10 active members. Hosts approve new join requests. When an individual leaves, the remaining members and messages stay in the room while it remains active. When the last member leaves or an admin closes the room, all room-linked records (including messages, photos, voice notes, participant records, join requests, and activity events) are deleted from the live database. Meetings that show no activity at all for one hour are also ended for everyone and erased the same way, so an abandoned call cannot linger. Provider-managed backups and operational logs may have separate retention.

Random one-to-one rooms continue to match automatically. When either participant ends the chat, all room-linked records, including photos and voice notes, are deleted from the live database.

Media flows through `/api/media`: an authenticated participant uploads a binary image or audio body scoped to an active room, receives a media ID, then references it when sending a message. Message polling returns only media metadata (type, size, duration) and the client fetches the binary through the same authenticated endpoint, so listing messages stays fast. The browser compresses images to WebP/JPEG (long edge 1600 px) before upload; uploads are capped at 4 MB and voice notes at three minutes. `POST /api/activity` supplies the homepage presence counts; visible tabs post a heartbeat every 3 seconds, stale visitor records expire after 15 seconds, and a closing tab sends a best-effort removal beacon.

Closing a chat tab sends a best-effort disconnect signal. Other participants process it after a short reconnect grace period, so a refresh can resume the same chat. If the browser cannot deliver the signal, inactive members are removed from the database and admin panel on the next presence sweep after 10 seconds without a heartbeat or message. Admins can also run **Clean inactive now** from the dashboard.

## Security

- **Server-issued sessions.** `GET /api/session` issues a random UUID signed with `SESSION_SECRET` in an `HttpOnly; SameSite=Lax; Secure` cookie. Every mutating or private endpoint reads the caller from this cookie. A `sessionId` sent in a query string or JSON body is ignored.
- **No credential leaks.** `/api/match` no longer returns the partner's session ID, and group endpoints no longer return `hostSessionId`. Host permissions are checked against the authenticated session in SQL.
- **Input ownership.** Message senders, leave/disconnect actors, join-request hosts, and room-management actors are derived from the session cookie, never from request fields.
- **Rate limits.** In-memory fixed-window limits apply per session and per IP across session bootstrap, matching, messaging, room creation/join/management, leave/disconnect, health, and admin login. Cloudflare may run multiple isolates, so for a custom domain attached to your own Cloudflare zone, also add edge rate-limiting rules under **Security → WAF → Rate limiting rules** for `/api/admin-login`, `/api/room-join`, `/api/room-create`, `/api/messages`, and `/api/health`. The shared `*.pages.dev` hostname cannot carry user-defined WAF rules; Cloudflare's built-in DDoS protection still applies there.
- **Input limits.** JSON POST routes require a same-origin `Origin`/`Sec-Fetch-Site`, `application/json`, and at most 16 KB of body data. Media uploads are the exception: they send a binary body restricted to an approved image or audio MIME type, capped at 4 MB and rate-limited per session and IP. Message text is capped at 1,000 characters, stickers at 32, room names at 60, and room codes must be exactly 8 digits.
- **CSRF and headers.** `public/_headers` sets HSTS, CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP, CORP, and no-sniff headers. API responses repeat the important headers.
- **Secrets.** Keep `.env` and `.dev.vars` out of version control. Use a `SESSION_SECRET` that is separate from `ADMIN_PASSWORD`, rotate both if exposed, and run `npm audit` after dependency changes.

## SEO

`index.html` includes a canonical URL, descriptive title and meta description, Open Graph and Twitter Card tags, a WebApplication/WebSite/FAQPage JSON-LD graph, a Google site-verification tag, and a web manifest. `public/robots.txt`, `public/sitemap.xml`, `public/og-image.png`, and `public/404.html` are copied into `dist` at build time. Update the canonical, Open Graph URL, sitemap, and JSON-LD URLs if the production domain changes. The CSP in `public/_headers` contains a SHA-256 hash for the inline JSON-LD block; regenerate that hash if the block changes.

## Author

Built by **Ayush Patil** ([ayushrepos](https://github.com/ayushrepos)) — Full Stack Java Developer and Computer Engineer in Mumbai, India.

- Portfolio: https://ayushrepos.pages.dev/
- ChatRepos case study: https://ayushrepos.pages.dev/chatrepos/
- LinkedIn: https://www.linkedin.com/in/ayushrepos
- Email: ayushrepos@outlook.com