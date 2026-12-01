# ChatRepos

**Anonymous chat, without the account setup.** ChatRepos pairs people for one-to-one conversations and lets anyone create or join code-based group rooms. It runs on React, Netlify Functions, and Turso.

## Features

- Anonymous random one-to-one matching
- Create or join named group rooms with shareable codes and a 10-member limit; room creators join automatically
- Admin dashboard for creating, monitoring, and closing rooms
- Messages stored in Turso; random-chat messages are deleted when the chat ends, and group messages are deleted when the last member leaves or an admin closes the room
- Responsive, minimal interface; no user accounts required

## Tech stack

React · Vite · Netlify Functions · Turso (libSQL)

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set your Turso database URL, auth token, and a private admin password of at least 16 characters.
3. Apply the database migrations to Turso in order. If you have not run the group-room migration yet, execute `netlify/migrations/001_group_rooms.sql` first, then `netlify/migrations/002_tab_disconnect.sql`. If migration 001 is already applied, execute migration 002 only.
4. Run `npm run dev`. Netlify Functions need the Netlify CLI for local execution; run `netlify dev` to use the `/api/*` endpoints locally.

The migration is intended to run once against the original ChatRepos schema. Back up the database before applying it.

## Deploy to Netlify

1. Push the repository to your Git provider and import it into Netlify.
2. Keep the build command as `npm run build` and the publish directory as `dist`.
3. In **Site configuration → Environment variables**, set:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `ADMIN_PASSWORD` (at least 16 characters; keep it private)
4. Apply any unapplied Turso migrations in order (migration 002 if you already applied 001), then deploy the site.
5. Open `/admin` on your deployed site to sign in and monitor or close rooms. Regular users can create and join rooms from the homepage.

Admin sessions use a signed, HttpOnly, SameSite=Strict cookie. The dashboard shows room codes, anonymous participant identifiers, connection state, and join times; it does not display message contents. Group rooms allow up to 10 active members. When an individual leaves, the remaining members and messages stay in the room. When the last member leaves, the room closes and its messages are permanently deleted. Admins can also close a room, which disconnects its members and deletes its messages.

Random one-to-one rooms continue to match automatically. Their messages are deleted when either participant ends the chat.

Closing a chat tab sends a best-effort disconnect signal. Other participants process it after a short reconnect grace period, so a refresh can resume the same chat. If the browser cannot deliver the signal, inactive members are removed on the next poll after 45 seconds.
