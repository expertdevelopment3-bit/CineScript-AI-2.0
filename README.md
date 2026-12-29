# CineScript AI 2.0

Production-oriented AI video creation and YouTube automation studio powered by a **React + Vite** frontend and a separate **NestJS + Prisma + PostgreSQL + pg-boss** backend and worker.

## Architecture
- **Frontend (`src/`)**: React 19, Vite, Tailwind CSS v4, TanStack Query, Zustand (UI/editor state only). Port `3000`.
- **Backend API (`backend/src/`)**: NestJS REST API (`/api/v1`), Swagger (`/docs`), Prisma ORM, single-owner session auth, AES-256-GCM encrypted provider credentials. Port `4000`.
- **Worker (`backend/src/workers/worker.main.ts`)**: `pg-boss` PostgreSQL-backed job processor for story analysis, script generation, voice synthesis, image/motion validation, FFmpeg rendering, and YouTube uploads.
- **Database**: PostgreSQL 18 on `localhost:5432` (kept private; never exposed via ngrok).
- **Local Workspace**: `C:/CineScriptWorkspace` (outside frontend source tree and OneDrive sync).

## Windows Setup & Startup

### 1. Prerequisites
- Node.js 22+ (verified on v24.15.0)
- PostgreSQL 16+ running on `localhost:5432`
- `ffmpeg` and `ffprobe` on `PATH`
- Optional: `edge-tts` CLI (`pip install edge-tts`) for free Urdu & English TTS
- Optional: `ngrok` for HTTPS tunnel during development

### 2. Create PostgreSQL Database
Using `psql` (e.g. `C:\Program Files\PostgreSQL\18\bin\psql.exe`):
```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "CREATE DATABASE cinescript_ai;"
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` in both the root and `backend/` directories:
```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
```
Edit `backend\.env` and set:
- `DATABASE_URL` (your PostgreSQL connection string)
- `APP_ENCRYPTION_KEY` (64-char hex string)
- `SESSION_SECRET` (random 32+ char secret)
- `OWNER_EMAIL` and `OWNER_PASSWORD`
- Optional: `GEMINI_API_KEY`, `SHOPIFY_*`, `YOUTUBE_*`

Defaults enforce safety:
- `ALLOW_PAID_APIS=false`
- `AUTO_PUBLISH=false`

### 4. Run Prisma Migrations & Provision Owner Account
```powershell
cd backend
npm install
npx prisma migrate dev --name init
npm run owner:provision
```

### 5. Start Services (3 terminals)
Terminal 1 — Backend API (`localhost:4000`, Swagger at `localhost:4000/docs`):
```powershell
cd backend
npm run start:dev
```

Terminal 2 — Background Worker (`pg-boss`):
```powershell
cd backend
npm run worker:dev
```

Terminal 3 — Frontend (`localhost:3000`):
```powershell
npm run dev
```

### 6. Optional ngrok Tunnel
```powershell
ngrok http 4000
```
Set `VITE_API_BASE_URL=https://<your-ngrok-domain>/api/v1` in `.env` (or in the frontend Settings/AuthGate). Never expose PostgreSQL port `5432`.

## Testing
```powershell
# Frontend typecheck & build
npm run lint
npm run build

# Backend typecheck, build & unit/media tests
cd backend
npm run lint
npm run build
npm test
```
