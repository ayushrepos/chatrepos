# ChatRepos

Anonymous one-to-one chat and code-based group rooms, built with React, Netlify Functions, and Turso.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set your Turso database URL, auth token, and a private admin password of at least 16 characters.
3. Apply the group-room migration to the existing Turso database before running the app. In the Turso SQL console, execute the contents of `netlify/migrations/001_group_rooms.sql`.
4. Run `npm run dev`. Netlify Functions need the Netlify CLI for local execution; run `netlify dev` to use the `/api/*` endpoints locally.

The migration is intended to run once against the original ChatRepos schema. Back up the database before applying it.

## Deploy to Netlify

1. Push the repository to your Git provider and import it into Netlify.
2. Keep the build command as `npm run build` and the publish directory as `dist`.
3. In **Site configuration → Environment variables**, set:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `ADMIN_PASSWORD` (at least 16 characters; keep it private)
4. Apply the migration to Turso if you have not already done so, then deploy the site.
5. Open `/admin` on your deployed site to sign in, create rooms, and monitor connection metadata.

Admin sessions use a signed, HttpOnly, SameSite=Strict cookie. The dashboard shows room codes, anonymous participant identifiers, connection state, and join times; it does not display message contents. Group rooms allow up to 10 active members. When an individual leaves, the remaining members and messages stay in the room. Closing a room from the admin dashboard marks members disconnected and deletes its messages.

Random one-to-one rooms continue to match automatically. Their messages are deleted when either participant ends the chat.
