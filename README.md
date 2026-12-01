# ChatRepos

**Anonymous chat, without the account setup.** ChatRepos pairs people for one-to-one conversations and lets anyone create or join code-based group rooms. It runs on React, Cloudflare Pages Functions, and Turso.

## Features

- Anonymous random one-to-one matching
- Create and join named group rooms with 8-digit numeric codes and a 10-member limit; room creators join automatically, approve new members, and pass host controls to the earliest remaining member when leaving
- Admin dashboard for creating, monitoring, and closing rooms
- Messages stored in Turso; random-chat messages are deleted when the chat ends, and group messages are deleted when the last member leaves or an admin closes the room
- Responsive, minimal interface; no user accounts required

## Tech stack

React · Vite · Cloudflare Pages Functions · Turso (libSQL)

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.dev.vars.example` to `.dev.vars` and set your Turso database URL, auth token, and a private admin password of at least 16 characters.
3. Apply any unapplied database migrations from `migrations/` to Turso in order: `001_group_rooms.sql`, `002_tab_disconnect.sql`, then `003_room_host_and_admission.sql`. Run each migration once.
4. Run `npm run dev` to build the app and start Cloudflare Pages Functions locally with Wrangler.

Back up the database before applying migrations.

## Deploy to Cloudflare Pages

1. Create a Cloudflare Pages project named `chatrepos` from this repository, or authenticate Wrangler with `npx wrangler login`, create a `chatrepos` project with `npx wrangler pages project create chatrepos --production-branch main`, then run `npm run deploy`.
2. Set the build command to `npm run build` and the output directory to `dist`.
3. In **Workers & Pages → your Pages project → Settings → Variables and Secrets**, add these as encrypted secrets for both production and preview:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `ADMIN_PASSWORD` (at least 16 characters; keep it private)
4. Enable the `nodejs_compat` compatibility flag for the Pages project, or deploy with the included Wrangler configuration.
5. Apply any unapplied Turso migrations in order, then deploy. Open `/admin` to sign in and monitor or close rooms.

The Pages Functions are in `functions/api/`; their file paths map directly to `/api/*`. Turso remains the database. Cloudflare supplies the visitor country code used by the age-gate country suggestion.

Open `/api/health` on the deployed site to check that the runtime database secrets, Turso connection, and required schema are available. The response never includes secret values.

Admin sessions use a signed, HttpOnly, SameSite=Strict cookie. The dashboard shows room codes, anonymous participant identifiers, connection state, and join times; it does not display message contents. Group rooms allow up to 10 active members. Hosts approve new join requests, and host controls transfer to the earliest remaining member when a host leaves. When an individual leaves, the remaining members and messages stay in the room. When the last member leaves, the room closes and its messages are permanently deleted. Admins can also close a room, which disconnects its members and deletes its messages.

Random one-to-one rooms continue to match automatically. Their messages are deleted when either participant ends the chat.

Closing a chat tab sends a best-effort disconnect signal. Other participants process it after a short reconnect grace period, so a refresh can resume the same chat. If the browser cannot deliver the signal, inactive members are removed on the next poll after 45 seconds.
