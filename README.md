# Merchant Success Hub

Merchant Success Hub is a React + Vite frontend backed by a lightweight Node API with persistent JSON data storage. It now supports local development, production-style static serving from the Node server, and Docker-based startup.

## What is included

- React single-page app for merchant operations, retention, analytics, notifications, and delivery workflows
- Vite development server with API proxying
- Node HTTP API with auth, RBAC, audit logs, retention automation, and notification delivery settings
- Shared JSON-backed state in `server/data/state.json`
- Production serving for the built frontend through `server/server.js`
- Health check endpoint at `/health`

## Project structure

- `src/` contains the React app
- `server/server.js` contains the API and production static-file serving
- `server/data/seed.json` contains the seeded demo dataset
- `server/data/state.json` contains the live persisted workspace data

## Local development

1. Install dependencies:

```powershell
npm.cmd install
```

2. Start the API:

```powershell
npm.cmd run server
```

3. In another terminal, start the frontend:

```powershell
npm.cmd run client
```

4. Open `http://localhost:5173`

## Production-style local run

1. Build the frontend:

```powershell
npm.cmd run build
```

2. Start the Node server:

```powershell
npm.cmd start
```

3. Open `http://localhost:3001`

The Node server will serve the built `dist/` frontend and the API from the same process.

## Environment variables

Copy `.env.example` if you want a starting point. Supported values:

- `PORT` sets the Node server port. Default: `3001`
- `HOST` sets the bind host. Default: `0.0.0.0`
- `ALLOW_ORIGIN` controls CORS for API responses. Default: `*`
- `DATA_DIR` sets where `state.json` is written. Default: `server/data`
- `LEAD_USER_NAME`, `LEAD_USER_EMAIL`, `LEAD_USER_PASSWORD` define the lead login
- `STRATEGIST_USER_NAME`, `STRATEGIST_USER_EMAIL`, `STRATEGIST_USER_PASSWORD` define the strategist login

## Health check

- `GET /health` returns a small JSON status payload for deployment checks and uptime monitoring.

## Docker

Build the container:

```powershell
docker build -t merchant-success-hub .
```

Run the container:

```powershell
docker run -p 3001:3001 merchant-success-hub
```

Then open `http://localhost:3001`

## Hosted deployment

This repo now includes:

- `render.yaml` for Render
- `railway.json` for Railway
- `Procfile` for generic Node hosts that support Procfiles

### Render

1. Push this repo to GitHub
2. Create a new Render Blueprint or Web Service from the repo
3. Add these environment variables in Render:
   - `HOST=0.0.0.0`
   - `ALLOW_ORIGIN=https://your-app.onrender.com`
   - `DATA_DIR=/var/data`
   - `LEAD_USER_NAME=Your Admin Name`
   - `LEAD_USER_EMAIL=your-admin@email.com`
   - `LEAD_USER_PASSWORD=<strong password>`
   - `STRATEGIST_USER_NAME=Your Team Member Name`
   - `STRATEGIST_USER_EMAIL=your-team@email.com`
   - `STRATEGIST_USER_PASSWORD=<strong password>`
4. Deploy and verify `https://your-app.onrender.com/health`
5. Sign in with the credentials you set in Render, not the demo defaults

Render will use the included persistent disk and write live data to `/var/data/state.json` through `DATA_DIR=/var/data`.

### Railway

1. Push this repo to GitHub
2. Create a new Railway project from the repo
3. Set `ALLOW_ORIGIN` to your final domain
4. Deploy and verify `/health`

Important: Railway can run this app fine, but JSON-file persistence is only safe if you attach persistent storage. If you plan to use Railway long-term, the stronger setup is a real database.

## Notes

- In PowerShell on some Windows systems, `npm` may be blocked by execution policy. Use `npm.cmd` instead.
- Demo data can be edited directly in `server/data/state.json`
- If you do not set credential env vars, the app falls back to the demo accounts
