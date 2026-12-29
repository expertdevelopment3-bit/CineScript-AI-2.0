# Backend Architecture — CineScript AI 2.0

## 1. Overview
The backend is a standalone **NestJS** application under `backend/` written in strict TypeScript, backed by **PostgreSQL** via **Prisma ORM** and **pg-boss** for durable background job processing.

Two processes share the same codebase:
1. **API Server** (`npm run start:dev` / `npm run start:prod` on port `4000`, Swagger at `/docs`, REST prefix `/api/v1`).
2. **Worker Process** (`npm run worker:dev` / `npm run worker:prod`) executing `pg-boss` queues for story analysis, script generation, character references, image/voice/motion generation, FFmpeg rendering, and YouTube uploads.

## 2. Module Structure (`backend/src/`)
- `config/`: Environment validation (Zod/Joi), typed configuration, encryption helpers (AES-256-GCM for persisted provider/OAuth credentials).
- `database/`: `PrismaService` with connection lifecycle and health checks.
- `common/`: Global exception filter (structured error codes + `retryable` + `jobId` + `stage`), structured logger, DTO validation pipes, pagination, `Asia/Karachi` / UTC utilities.
- `auth/`: Single-owner authentication (`User`, `Session`), scrypt/argon2 password hashing, HTTP-only / Bearer session tokens, `AuthGuard`, rate limiting (`@nestjs/throttler`), explicit owner provisioning CLI/service. No public registration.
- `health/`: `GET /api/v1/health` and `GET /api/v1/health/readiness` (PostgreSQL, FFmpeg, FFprobe, local storage writability).
- `dashboard/`: Aggregated real PostgreSQL counts (`activeProjects`, `activeJobs`, `motionRendersReady`, `scheduledUploads`), recent `AuditLog` activity, and `ProviderHealth`.
- `projects/`: Project CRUD, revision tracking, format (`SHORT_9_16` | `FEATURE_16_9`).
- `stories/`: Story CRUD, `StoryRevision`, `StoryBible` JSON management, AI story analysis & outline generation dispatch.
- `chapters/`: Chapter CRUD, independent chapter generation, continuity invalidation marking.
- `characters/`: Character registry, `CharacterReference`, `CharacterCostume`, `VoiceProfile`, reference generation & voice preview dispatch.
- `scenes/`: `Scene`, `Shot`, `DialogueLine` CRUD, selective regeneration endpoints (`regenerate-image`, `regenerate-motion`, `regenerate-audio`) with revision bumping and downstream invalidation.
- `providers/`: `ProviderConfiguration` CRUD, encrypted credential storage, live health probing (`NOT_CONFIGURED`, `AVAILABLE`, `DEGRADED`, `RATE_LIMITED`, `UNAVAILABLE`, `DISABLED`), `ALLOW_PAID_APIS=false` enforcement.
- `generation/`: Reusable Story Engine, Character Engine, Voice Engine (Gemini, Edge TTS, local Piper/recorded fallback), Image/Motion validation (FFprobe/header checks), caching by stable content hash.
- `jobs/`: `GenerationJob`, `JobAttempt`, `JobEvent` persistence, `pg-boss` queue dispatch, idempotency keys, retry/cancel/resume, stale job recovery.
- `media/`: `MediaAsset`, `AssetDependency`, secure multipart upload (MIME/size/path-traversal protection), HTTP byte-range streaming (`GET /media/:id/content`).
- `storage/`: `StorageProvider` interface with `LocalStorageProvider` (atomic temp-to-final promotion) and `ShopifyFilesStorageProvider` (GraphQL Admin API `stagedUploadsCreate` -> upload -> `fileCreate` -> poll `READY`, public-eligible assets only).
- `rendering/`: FFmpeg + FFprobe rendering engine (`9:16` 720x1280/1080x1920, `16:9` 1280x720/1920x1080, H.264/AAC, audio-driven timeline, RTL Urdu + English SRT/ASS subtitles, full decode verification, SHA-256).
- `approvals/`: Revision-bound approval gates (`STORY`, `VISUAL`, `VIDEO`) with optimistic revision checks and automatic invalidation on edits.
- `youtube/`: Official YouTube Data API v3 + OAuth2 channel connection, encrypted refresh tokens, upload idempotency & reconciliation, `AUTO_PUBLISH=false` safety guard.
- `publishing/`: `PublishSchedule` & `YouTubeUpload`, 30-day campaign release planner, conflict detection (missing approvals, missing MP4, channel time collisions, out-of-order chapters), dry-run preview.
- `scheduler/`: Durable `pg-boss` cron/polling dispatcher for due `PublishSchedule` items (holds incomplete items).
- `audit/`: `AuditLog` writer and query service.
- `workers/`: Standalone worker bootstrap registering `pg-boss` handlers with concurrency limits, heartbeats, and graceful shutdown.

## 3. Security & Privacy Boundaries
- PostgreSQL remains private on `localhost:5432` (never exposed via ngrok).
- All mutating and private media routes require `AuthGuard`.
- Provider secrets (Gemini, Shopify, YouTube OAuth) are encrypted at rest with `APP_ENCRYPTION_KEY` and never returned in API responses, Swagger examples, or logs.
- `ALLOW_PAID_APIS=false` and `AUTO_PUBLISH=false` by default.
