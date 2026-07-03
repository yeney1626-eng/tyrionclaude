# Relay — shared Claude projects for a team

A small full-stack app: your teammates each log in with their own email +
password, and share **projects**, each containing **threads**. Anyone on the
project can open a thread and keep the conversation with Claude going,
picking up exactly where a teammate left off. A "relay strip" above each
chat shows who has contributed to that thread, in order.

## Stack

- **Backend:** Node.js + Express
- **Database:** SQLite (via `better-sqlite3`), a single `data.sqlite` file — no separate DB server to run
- **Auth:** email/password with bcrypt hashing, JWT session tokens
- **AI:** calls the real Anthropic Messages API server-side, using one shared API key you configure
- **Frontend:** plain HTML/CSS/JS, no build step

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy the environment template and fill it in:
   ```bash
   cp .env.example .env
   ```
   You need:
   - `ANTHROPIC_API_KEY` — from [console.anthropic.com](https://console.anthropic.com/settings/keys)
   - `JWT_SECRET` — any long random string, e.g. generate one with
     `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

3. Start the server:
   ```bash
   npm start
   ```
   Visit **http://localhost:3000**.

## How teammates share a project

1. Each person creates their own account on the login screen.
2. One person creates a project and clicks **Invite teammate**, entering a
   teammate's email (they must already have an account).
3. Everyone invited can now see the project, open its threads, and send
   messages — Claude sees the full thread history regardless of who wrote
   which turn, tagged with the sender's name so it can follow a conversation
   that hops between people.

## Notes on this being a first build

- **One shared API key.** All usage is billed to the `ANTHROPIC_API_KEY` you
  configure — there's no per-user billing or per-user rate limiting. Fine for
  a small trusted team; add usage tracking per user if you need to split
  costs.
- **No password reset flow.** Would need an email provider to send reset
  links — ask if you want this added.
- **SQLite file lives at `data.sqlite`** in the project root. Back it up like
  any file; there's no migration tooling, so schema changes are manual edits
  to `db.js`.
- **Deploying beyond localhost:** put this behind HTTPS (e.g. behind Caddy,
  nginx, or a platform like Render/Fly.io) — don't send passwords over plain
  HTTP.
