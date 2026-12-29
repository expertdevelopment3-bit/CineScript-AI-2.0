# API Contract — CineScript AI 2.0 (`/api/v1`)

Base URL: `http://localhost:4000/api/v1` (or ngrok HTTPS URL via `VITE_API_BASE_URL`).
Swagger UI: `http://localhost:4000/docs`.

## Response & Error Conventions
- **Async Generation**: Expensive AI/render endpoints return `202 Accepted`:
  ```json
  {
    "jobId": "uuid",
    "status": "QUEUED",
    "stage": "SCRIPT_GENERATION",
    "progress": 0
  }
  ```
- **Structured Errors**:
  ```json
  {
    "code": "VOICE_PROVIDER_UNAVAILABLE",
    "message": "The configured voice provider did not respond.",
    "retryable": true,
    "jobId": "uuid",
    "stage": "AUDIO_GENERATION"
  }
  ```

## Endpoints

### Auth (`/auth`)
- `POST /auth/login` — `{ email, password }` -> sets session cookie & returns `{ user, expiresAt }`
- `POST /auth/logout` — revokes current session
- `GET /auth/me` — returns current authenticated owner

### Health (`/health`)
- `GET /health` — liveness check (`{ status: "ok", timestamp }`)
- `GET /health/readiness` — checks PostgreSQL, `ffmpeg`, `ffprobe`, and local storage root

### Dashboard (`/dashboard`)
- `GET /dashboard/overview` — real DB counts (`activeProjects`, `activeJobs`, `failedJobs`, `motionRendersReady`, `scheduledUploads`), recent projects, jobs, publications, provider health, and recent audit activity

### Projects (`/projects`)
- `GET /projects` — list projects
- `POST /projects` — create project
- `GET /projects/:id` — get project with stories/scenes/renders
- `PATCH /projects/:id` — update project metadata

### Stories (`/stories`)
- `GET /stories` — list stories (with `StoryBible` & `chapters`)
- `POST /stories` — create story
- `GET /stories/:id` — get story details
- `PATCH /stories/:id` — update story
- `POST /stories/:id/analyze` — `202 Accepted` (`STORY_ANALYSIS` job)
- `POST /stories/:id/generate-outline` — `202 Accepted` (`STORY_OUTLINE` job)
- `POST /stories/:id/approve` — approve story revision

### Quick Shorts (`/shorts`)
- `POST /shorts` — create Quick Short project + story + initial `SCRIPT_GENERATION` job (`202 Accepted`)
- `GET /shorts/:id` — get Quick Short status, script, scenes, render, approval
- `POST /shorts/:id/generate-script` — `202 Accepted`
- `POST /shorts/:id/generate-assets` — `202 Accepted`
- `POST /shorts/:id/render` — `202 Accepted` (`VIDEO_RENDER` job)

### Chapters (`/chapters`)
- `GET /stories/:storyId/chapters` — list chapters
- `GET /chapters/:id` — get chapter
- `PATCH /chapters/:id` — update chapter script/notes (bumps revision & invalidates approvals)
- `POST /chapters/:id/generate` — `202 Accepted`
- `POST /chapters/:id/render` — `202 Accepted`

### Characters (`/characters`)
- `GET /characters` — list characters
- `POST /characters` — create character
- `PATCH /characters/:id` — update character / toggle consistency lock
- `POST /characters/:id/generate-reference` — `202 Accepted` (`CHARACTER_REFERENCE` job)
- `POST /characters/:id/preview-voice` — generates/returns real audio preview or `VOICE_PROVIDER_UNAVAILABLE`
- `POST /characters/:id/approve` — approve character reference

### Scenes & Dialogue (`/scenes`, `/dialogue`)
- `GET /chapters/:chapterId/scenes` — list scenes with shots & dialogue lines
- `GET /scenes` — list scenes (optionally filtered by `projectId`)
- `PATCH /scenes/:id` — update scene/shot fields (selectively invalidates downstream image/motion)
- `POST /scenes/:id/regenerate-image` — `202 Accepted` (`IMAGE_GENERATION`)
- `POST /scenes/:id/regenerate-motion` — `202 Accepted` (`MOTION_GENERATION`)
- `PATCH /dialogue/:id` — update dialogue text/speaker (invalidates audio & render)
- `POST /dialogue/:id/regenerate-audio` — `202 Accepted` (`VOICE_GENERATION`)

### Jobs (`/jobs`)
- `GET /jobs` — list persistent jobs
- `GET /jobs/:id` — get job status & checkpoint
- `GET /jobs/:id/events` — get job event timeline
- `POST /jobs/:id/retry` — retry failed/cancelled job
- `POST /jobs/:id/cancel` — cancel active job
- `POST /jobs/:id/resume` — resume paused job

### Media (`/media`)
- `GET /media` — list media assets
- `POST /media/upload` — upload validated local file (image, audio, motion clip)
- `GET /media/:id` — get asset metadata
- `GET /media/:id/content` — authenticated stream with HTTP `Range` support

### Rendering & Approvals (`/renders`, `/approvals`)
- `GET /renders/:id` — get render metadata, FFprobe stats, SHA-256, QA status
- `POST /renders/:id/approve` — approve exact `renderId` + `sha256` + `sourceRevision`
- `POST /approvals` — unified revision approval endpoint (`STORY` | `VISUAL` | `VIDEO`)

### Providers (`/providers`)
- `GET /providers` — list configured providers (no secrets)
- `GET /providers/health` — real capability & health status (`NOT_CONFIGURED`, `AVAILABLE`, `DEGRADED`, `RATE_LIMITED`, `UNAVAILABLE`, `DISABLED`)
- `PATCH /providers/:id` — update non-secret config / enablement
- `POST /providers/:id/test` — live connection test

### YouTube & Publishing (`/youtube`, `/publishing`)
- `GET /youtube/channels` — list connected channels
- `GET /youtube/connect` — start YouTube OAuth flow
- `GET /youtube/callback` — OAuth callback
- `POST /youtube/channels/:id/disconnect` — disconnect channel
- `GET /publishing/schedule` — list scheduled publications & conflicts
- `POST /publishing/preview` — dry-run 30-day monthly plan & conflict check
- `POST /publishing/publish` — schedule or publish (blocked if unapproved, incomplete, animatic, or `AUTO_PUBLISH=false` for auto-transfers)
