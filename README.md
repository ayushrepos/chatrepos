# ChatRepos

**Anonymous chat, without the account setup.** ChatRepos pairs people for one-to-one conversations and lets anyone create or join code-based group rooms. It runs on React, Netlify Functions, and Turso.

## Features

- Anonymous random one-to-one matching
- Create and join named group rooms with 8-digit numeric codes and a 10-member limit; room creators join automatically, approve new members, and pass host controls to the earliest remaining member when leaving
- Admin dashboard for creating, monitoring, and closing rooms
- Messages stored in Turso; random-chat messages are deleted when the chat ends, and group messages are deleted when the last member leaves or an admin closes the room
- Responsive, minimal interface; no user accounts required

## Tech stack

React · Vite · Netlify Functions · Turso (libSQL)

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set your Turso database URL, auth token, and a private admin password of at least 16 characters.
3. Apply any unapplied database migrations to Turso in order: `001_group_rooms.sql`, `002_tab_disconnect.sql`, then `003_room_host_and_admission.sql`. Run each migration once.
4. Run `npm run dev`. Netlify Functions need the Netlify CLI for local execution; run `netlify dev` to use the `/api/*` endpoints locally.

Back up the database before applying migrations.

## Deploy to Netlify

1. Push the repository to your Git provider and import it into Netlify.
2. Keep the build command as `npm run build` and the publish directory as `dist`.
3. In **Site configuration → Environment variables**, set:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `ADMIN_PASSWORD` (at least 16 characters; keep it private)
4. Apply any unapplied Turso migrations in order (including migration 003 for 8-digit room codes and host-approved joins), then deploy the site.
5. Open `/admin` on your deployed site to sign in and monitor or close rooms. Regular users can create and join rooms from the homepage.

Admin sessions use a signed, HttpOnly, SameSite=Strict cookie. The dashboard shows room codes, anonymous participant identifiers, connection state, and join times; it does not display message contents. Group rooms allow up to 10 active members. Hosts approve new join requests, and host controls transfer to the earliest remaining member when a host leaves. When an individual leaves, the remaining members and messages stay in the room. When the last member leaves, the room closes and its messages are permanently deleted. Admins can also close a room, which disconnects its members and deletes its messages.

Random one-to-one rooms continue to match automatically. Their messages are deleted when either participant ends the chat.

Closing a chat tab sends a best-effort disconnect signal. Other participants process it after a short reconnect grace period, so a refresh can resume the same chat. If the browser cannot deliver the signal, inactive members are removed on the next poll after 45 seconds.
