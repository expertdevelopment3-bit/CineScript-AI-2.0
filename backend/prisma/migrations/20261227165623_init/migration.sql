-- CreateEnum
CREATE TYPE "ProjectFormat" AS ENUM ('SHORT_9_16', 'FEATURE_16_9');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'IN_PRODUCTION', 'AWAITING_APPROVAL', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "RenderKind" AS ENUM ('NONE', 'ANIMATIC', 'AI_MOTION', 'RIG_ANIMATION');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'INVALIDATED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ApprovalGateType" AS ENUM ('STORY', 'VISUAL', 'VIDEO', 'CHARACTER', 'PROJECT');

-- CreateEnum
CREATE TYPE "SpeciesType" AS ENUM ('HUMAN', 'ANIMAL', 'FANTASY', 'ROBOT', 'MYTHICAL', 'OTHER');

-- CreateEnum
CREATE TYPE "StorageProviderType" AS ENUM ('LOCAL_PRIVATE', 'SHOPIFY_FILES');

-- CreateEnum
CREATE TYPE "MediaAssetType" AS ENUM ('IMAGE', 'AUDIO', 'MOTION_CLIP', 'SUBTITLE', 'FINAL_VIDEO', 'CHARACTER_REFERENCE');

-- CreateEnum
CREATE TYPE "MediaProcessingStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "JobCategory" AS ENUM ('STORY_ANALYSIS', 'STORY_OUTLINE', 'SCRIPT_GENERATION', 'CHARACTER_REFERENCE', 'IMAGE_GENERATION', 'VOICE_GENERATION', 'MOTION_GENERATION', 'VIDEO_RENDER', 'QUALITY_CHECK', 'MEDIA_UPLOAD', 'YOUTUBE_UPLOAD');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'WAITING_PROVIDER', 'WAITING_APPROVAL', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProviderCategory" AS ENUM ('STORY', 'IMAGE', 'SPEECH', 'MOTION', 'STORAGE', 'SUBTITLE', 'RENDER', 'PUBLISHING');

-- CreateEnum
CREATE TYPE "ProviderHealthState" AS ENUM ('NOT_CONFIGURED', 'AVAILABLE', 'DEGRADED', 'RATE_LIMITED', 'UNAVAILABLE', 'DISABLED');

-- CreateEnum
CREATE TYPE "PublishStatus" AS ENUM ('SCHEDULED', 'HOLD', 'PUBLISHING', 'PUBLISHED', 'BLOCKED_UNAPPROVED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "YouTubeConnectionStatus" AS ENUM ('CONNECTED', 'TOKEN_EXPIRING', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "VideoVisibility" AS ENUM ('PUBLIC', 'UNLISTED', 'PRIVATE');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'OWNER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "format" "ProjectFormat" NOT NULL DEFAULT 'SHORT_9_16',
    "outputLanguage" TEXT NOT NULL DEFAULT 'English',
    "artStyle" TEXT NOT NULL DEFAULT 'Painterly Cinematic Animation',
    "narrativeMode" TEXT NOT NULL DEFAULT 'multi_character_dialogue',
    "durationSeconds" INTEGER NOT NULL DEFAULT 90,
    "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "renderKind" "RenderKind" NOT NULL DEFAULT 'NONE',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "channelId" UUID,
    "thumbnailAssetId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Story" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "genre" TEXT NOT NULL DEFAULT 'Drama',
    "sourceLanguage" TEXT NOT NULL DEFAULT 'auto',
    "outputLanguage" TEXT NOT NULL DEFAULT 'English',
    "rawContent" TEXT NOT NULL,
    "creativeInstructions" TEXT NOT NULL DEFAULT '',
    "visualStyle" TEXT NOT NULL DEFAULT '',
    "productionInstructions" TEXT NOT NULL DEFAULT '',
    "targetAudience" TEXT NOT NULL DEFAULT 'General',
    "targetDurationSec" INTEGER NOT NULL DEFAULT 90,
    "videoFraming" TEXT NOT NULL DEFAULT '9:16',
    "synopsis" TEXT NOT NULL DEFAULT '',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Story_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoryRevision" (
    "id" UUID NOT NULL,
    "storyId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshotJson" JSONB NOT NULL,
    "changeSummary" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoryRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoryBible" (
    "id" UUID NOT NULL,
    "storyId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "synopsis" TEXT NOT NULL,
    "genre" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT '',
    "targetAudience" TEXT NOT NULL DEFAULT 'General',
    "worldRulesJson" JSONB NOT NULL DEFAULT '[]',
    "relationshipsJson" JSONB NOT NULL DEFAULT '[]',
    "characterDevJson" JSONB NOT NULL DEFAULT '[]',
    "continuityNotes" TEXT NOT NULL DEFAULT '',
    "chapterOutlinesJson" JSONB NOT NULL DEFAULT '[]',
    "sceneObjectivesJson" JSONB NOT NULL DEFAULT '[]',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoryBible_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chapter" (
    "id" UUID NOT NULL,
    "storyId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "scriptBody" TEXT NOT NULL DEFAULT '',
    "isRtl" BOOLEAN NOT NULL DEFAULT false,
    "sceneTarget" INTEGER NOT NULL DEFAULT 5,
    "continuityNotes" TEXT NOT NULL DEFAULT '',
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Chapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Character" (
    "id" UUID NOT NULL,
    "storyId" UUID,
    "name" TEXT NOT NULL,
    "species" "SpeciesType" NOT NULL DEFAULT 'HUMAN',
    "ageGroup" TEXT NOT NULL DEFAULT 'Adult',
    "appearance" TEXT NOT NULL,
    "personality" TEXT NOT NULL DEFAULT '',
    "colorPalette" TEXT NOT NULL DEFAULT '',
    "facialFeatures" TEXT NOT NULL DEFAULT '',
    "expressionsJson" JSONB NOT NULL DEFAULT '[]',
    "posesJson" JSONB NOT NULL DEFAULT '[]',
    "animationCapsJson" JSONB NOT NULL DEFAULT '[]',
    "language" TEXT NOT NULL DEFAULT 'English',
    "pronunciationJson" JSONB NOT NULL DEFAULT '{}',
    "consistencyLocked" BOOLEAN NOT NULL DEFAULT false,
    "seedTag" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "voiceProfileId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Character_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterReference" (
    "id" UUID NOT NULL,
    "characterId" UUID NOT NULL,
    "mediaAssetId" UUID,
    "label" TEXT NOT NULL DEFAULT 'Primary Reference',
    "promptUsed" TEXT NOT NULL DEFAULT '',
    "isApproved" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CharacterReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterCostume" (
    "id" UUID NOT NULL,
    "characterId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "palette" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CharacterCostume_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoiceProfile" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "voiceId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "gender" TEXT NOT NULL DEFAULT 'neutral',
    "ageGroup" TEXT NOT NULL DEFAULT 'adult',
    "style" TEXT NOT NULL DEFAULT 'narration',
    "settingsJson" JSONB NOT NULL DEFAULT '{}',
    "sampleAssetId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Location" (
    "id" UUID NOT NULL,
    "storyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "lighting" TEXT NOT NULL DEFAULT '',
    "palette" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scene" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "chapterId" UUID,
    "locationId" UUID,
    "index" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL DEFAULT '',
    "durationSeconds" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "backgroundPrompt" TEXT NOT NULL DEFAULT '',
    "imagePrompt" TEXT NOT NULL DEFAULT '',
    "motionPrompt" TEXT NOT NULL DEFAULT '',
    "cameraMovement" TEXT NOT NULL DEFAULT 'slow_push_in',
    "expression" TEXT NOT NULL DEFAULT '',
    "gesture" TEXT NOT NULL DEFAULT '',
    "soundEffectsJson" JSONB NOT NULL DEFAULT '[]',
    "narration" TEXT NOT NULL DEFAULT '',
    "narrationIsRtl" BOOLEAN NOT NULL DEFAULT false,
    "subtitleText" TEXT NOT NULL DEFAULT '',
    "subtitleIsRtl" BOOLEAN NOT NULL DEFAULT false,
    "visibleCharIdsJson" JSONB NOT NULL DEFAULT '[]',
    "imageStatus" TEXT NOT NULL DEFAULT 'pending',
    "motionStatus" TEXT NOT NULL DEFAULT 'animatic_only',
    "primaryImageId" UUID,
    "primaryMotionId" UUID,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Scene_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shot" (
    "id" UUID NOT NULL,
    "sceneId" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "shotType" TEXT NOT NULL DEFAULT 'establishing',
    "visibleCharIdsJson" JSONB NOT NULL DEFAULT '[]',
    "environment" TEXT NOT NULL DEFAULT '',
    "actions" TEXT NOT NULL DEFAULT '',
    "facialExpressions" TEXT NOT NULL DEFAULT '',
    "cameraFraming" TEXT NOT NULL DEFAULT 'medium',
    "cameraMovement" TEXT NOT NULL DEFAULT 'static',
    "visualPrompt" TEXT NOT NULL DEFAULT '',
    "motionPrompt" TEXT NOT NULL DEFAULT '',
    "foregroundDetails" TEXT NOT NULL DEFAULT '',
    "backgroundDetails" TEXT NOT NULL DEFAULT '',
    "propsJson" JSONB NOT NULL DEFAULT '[]',
    "lighting" TEXT NOT NULL DEFAULT '',
    "durationSeconds" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "ambientSound" TEXT NOT NULL DEFAULT '',
    "soundEffectsJson" JSONB NOT NULL DEFAULT '[]',
    "imageAssetId" UUID,
    "motionAssetId" UUID,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DialogueLine" (
    "id" UUID NOT NULL,
    "sceneId" UUID NOT NULL,
    "shotId" UUID,
    "speakerId" UUID,
    "index" INTEGER NOT NULL DEFAULT 1,
    "displayText" TEXT NOT NULL,
    "ttsText" TEXT NOT NULL,
    "emotion" TEXT NOT NULL DEFAULT 'neutral',
    "language" TEXT NOT NULL DEFAULT 'en',
    "isRtl" BOOLEAN NOT NULL DEFAULT false,
    "startTimeSec" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "endTimeSec" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pauseDurationSec" DOUBLE PRECISION NOT NULL DEFAULT 0.35,
    "audioDurationSec" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "audioAssetId" UUID,
    "audioReady" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DialogueLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "storyId" UUID,
    "chapterId" UUID,
    "sceneId" UUID,
    "shotId" UUID,
    "filename" TEXT NOT NULL,
    "type" "MediaAssetType" NOT NULL,
    "storageProvider" "StorageProviderType" NOT NULL DEFAULT 'LOCAL_PRIVATE',
    "storagePath" TEXT NOT NULL,
    "publicUrl" TEXT,
    "shopifyFileId" TEXT,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "inputHash" TEXT,
    "dimensions" TEXT,
    "durationSeconds" DOUBLE PRECISION,
    "processingStatus" "MediaProcessingStatus" NOT NULL DEFAULT 'READY',
    "metadataJson" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetDependency" (
    "id" UUID NOT NULL,
    "parentAssetId" UUID NOT NULL,
    "childAssetId" UUID NOT NULL,
    "relationType" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GenerationJob" (
    "id" UUID NOT NULL,
    "pgBossJobId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "category" "JobCategory" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "projectId" UUID,
    "storyId" UUID,
    "chapterId" UUID,
    "sceneId" UUID,
    "shotId" UUID,
    "sourceRevision" INTEGER NOT NULL DEFAULT 1,
    "currentStage" TEXT NOT NULL,
    "completedUnits" INTEGER NOT NULL DEFAULT 0,
    "totalUnits" INTEGER NOT NULL DEFAULT 0,
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "provider" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "payloadJson" JSONB NOT NULL DEFAULT '{}',
    "checkpointJson" JSONB NOT NULL DEFAULT '{}',
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "retryable" BOOLEAN NOT NULL DEFAULT true,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GenerationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobAttempt" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" "JobStatus" NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "JobAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobEvent" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'INFO',
    "stage" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "dataJson" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Render" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "chapterId" UUID,
    "mediaAssetId" UUID,
    "renderMode" "RenderKind" NOT NULL,
    "sourceRevision" INTEGER NOT NULL,
    "renderRevision" INTEGER NOT NULL DEFAULT 1,
    "resolution" TEXT NOT NULL,
    "fps" INTEGER NOT NULL,
    "codec" TEXT NOT NULL DEFAULT 'h264',
    "audioCodec" TEXT NOT NULL DEFAULT 'aac',
    "durationSec" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "frameCount" INTEGER NOT NULL DEFAULT 0,
    "fileSizeBytes" INTEGER NOT NULL DEFAULT 0,
    "sha256" TEXT NOT NULL DEFAULT '',
    "qaStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "qaReportJson" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Render_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Approval" (
    "id" UUID NOT NULL,
    "projectId" UUID,
    "entityType" "ApprovalGateType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "renderId" UUID,
    "videoSha256" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "notes" TEXT,
    "invalidationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderConfiguration" (
    "id" UUID NOT NULL,
    "providerKey" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "category" "ProviderCategory" NOT NULL,
    "modelId" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "isPaid" BOOLEAN NOT NULL DEFAULT false,
    "capabilitiesJson" JSONB NOT NULL DEFAULT '[]',
    "timeoutMs" INTEGER NOT NULL DEFAULT 60000,
    "concurrencyLimit" INTEGER NOT NULL DEFAULT 2,
    "retryPolicyJson" JSONB NOT NULL DEFAULT '{}',
    "healthState" "ProviderHealthState" NOT NULL DEFAULT 'NOT_CONFIGURED',
    "lastHealthMessage" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "encryptedSecretsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageLog" (
    "id" UUID NOT NULL,
    "providerKey" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "jobId" UUID,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "units" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimatedUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YouTubeChannel" (
    "id" UUID NOT NULL,
    "externalChannelId" TEXT,
    "handle" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subscribers" INTEGER NOT NULL DEFAULT 0,
    "connectionStatus" "YouTubeConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "defaultLanguage" TEXT NOT NULL DEFAULT 'en',
    "defaultVisibility" "VideoVisibility" NOT NULL DEFAULT 'PRIVATE',
    "defaultCategory" TEXT NOT NULL DEFAULT 'Film & Animation',
    "defaultTagsJson" JSONB NOT NULL DEFAULT '[]',
    "autoDisclosureAiContent" BOOLEAN NOT NULL DEFAULT true,
    "encryptedTokensJson" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublishSchedule" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "storyId" UUID,
    "chapterId" UUID,
    "renderId" UUID,
    "channelId" UUID NOT NULL,
    "scheduledAtUtc" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "visibility" "VideoVisibility" NOT NULL DEFAULT 'PRIVATE',
    "status" "PublishStatus" NOT NULL DEFAULT 'SCHEDULED',
    "holdReason" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "tagsJson" JSONB NOT NULL DEFAULT '[]',
    "madeForKids" BOOLEAN NOT NULL DEFAULT false,
    "aiDisclosure" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublishSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YouTubeUpload" (
    "id" UUID NOT NULL,
    "scheduleId" UUID,
    "channelId" UUID NOT NULL,
    "renderId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "youtubeVideoId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "videoSha256" TEXT NOT NULL,
    "errorMessage" TEXT,
    "uploadedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'system',
    "metaJson" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Project_status_idx" ON "Project"("status");

-- CreateIndex
CREATE INDEX "Project_channelId_idx" ON "Project"("channelId");

-- CreateIndex
CREATE INDEX "Story_projectId_idx" ON "Story"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "StoryRevision_storyId_revision_key" ON "StoryRevision"("storyId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "StoryBible_storyId_key" ON "StoryBible"("storyId");

-- CreateIndex
CREATE INDEX "Chapter_storyId_idx" ON "Chapter"("storyId");

-- CreateIndex
CREATE UNIQUE INDEX "Chapter_storyId_number_key" ON "Chapter"("storyId", "number");

-- CreateIndex
CREATE INDEX "Character_storyId_idx" ON "Character"("storyId");

-- CreateIndex
CREATE INDEX "CharacterReference_characterId_idx" ON "CharacterReference"("characterId");

-- CreateIndex
CREATE INDEX "CharacterCostume_characterId_idx" ON "CharacterCostume"("characterId");

-- CreateIndex
CREATE UNIQUE INDEX "VoiceProfile_provider_voiceId_key" ON "VoiceProfile"("provider", "voiceId");

-- CreateIndex
CREATE INDEX "Location_storyId_idx" ON "Location"("storyId");

-- CreateIndex
CREATE INDEX "Scene_projectId_index_idx" ON "Scene"("projectId", "index");

-- CreateIndex
CREATE INDEX "Scene_chapterId_index_idx" ON "Scene"("chapterId", "index");

-- CreateIndex
CREATE UNIQUE INDEX "Shot_sceneId_index_key" ON "Shot"("sceneId", "index");

-- CreateIndex
CREATE INDEX "DialogueLine_sceneId_index_idx" ON "DialogueLine"("sceneId", "index");

-- CreateIndex
CREATE INDEX "MediaAsset_projectId_type_idx" ON "MediaAsset"("projectId", "type");

-- CreateIndex
CREATE INDEX "MediaAsset_sha256_idx" ON "MediaAsset"("sha256");

-- CreateIndex
CREATE INDEX "MediaAsset_inputHash_idx" ON "MediaAsset"("inputHash");

-- CreateIndex
CREATE UNIQUE INDEX "AssetDependency_parentAssetId_childAssetId_relationType_key" ON "AssetDependency"("parentAssetId", "childAssetId", "relationType");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationJob_idempotencyKey_key" ON "GenerationJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "GenerationJob_status_idx" ON "GenerationJob"("status");

-- CreateIndex
CREATE INDEX "GenerationJob_projectId_idx" ON "GenerationJob"("projectId");

-- CreateIndex
CREATE INDEX "GenerationJob_category_idx" ON "GenerationJob"("category");

-- CreateIndex
CREATE INDEX "JobAttempt_jobId_idx" ON "JobAttempt"("jobId");

-- CreateIndex
CREATE INDEX "JobEvent_jobId_createdAt_idx" ON "JobEvent"("jobId", "createdAt");

-- CreateIndex
CREATE INDEX "Render_projectId_sourceRevision_idx" ON "Render"("projectId", "sourceRevision");

-- CreateIndex
CREATE INDEX "Approval_entityType_entityId_revision_idx" ON "Approval"("entityType", "entityId", "revision");

-- CreateIndex
CREATE INDEX "Approval_projectId_idx" ON "Approval"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderConfiguration_providerKey_key" ON "ProviderConfiguration"("providerKey");

-- CreateIndex
CREATE INDEX "UsageLog_providerKey_createdAt_idx" ON "UsageLog"("providerKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeChannel_externalChannelId_key" ON "YouTubeChannel"("externalChannelId");

-- CreateIndex
CREATE INDEX "PublishSchedule_scheduledAtUtc_status_idx" ON "PublishSchedule"("scheduledAtUtc", "status");

-- CreateIndex
CREATE INDEX "PublishSchedule_channelId_scheduledAtUtc_idx" ON "PublishSchedule"("channelId", "scheduledAtUtc");

-- CreateIndex
CREATE UNIQUE INDEX "YouTubeUpload_idempotencyKey_key" ON "YouTubeUpload"("idempotencyKey");

-- CreateIndex
CREATE INDEX "YouTubeUpload_channelId_status_idx" ON "YouTubeUpload"("channelId", "status");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_idx" ON "AuditLog"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "YouTubeChannel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Story" ADD CONSTRAINT "Story_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoryRevision" ADD CONSTRAINT "StoryRevision_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoryBible" ADD CONSTRAINT "StoryBible_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Character" ADD CONSTRAINT "Character_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Character" ADD CONSTRAINT "Character_voiceProfileId_fkey" FOREIGN KEY ("voiceProfileId") REFERENCES "VoiceProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterReference" ADD CONSTRAINT "CharacterReference_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterReference" ADD CONSTRAINT "CharacterReference_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterCostume" ADD CONSTRAINT "CharacterCostume_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Location" ADD CONSTRAINT "Location_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scene" ADD CONSTRAINT "Scene_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shot" ADD CONSTRAINT "Shot_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "Scene"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DialogueLine" ADD CONSTRAINT "DialogueLine_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "Scene"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DialogueLine" ADD CONSTRAINT "DialogueLine_shotId_fkey" FOREIGN KEY ("shotId") REFERENCES "Shot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DialogueLine" ADD CONSTRAINT "DialogueLine_speakerId_fkey" FOREIGN KEY ("speakerId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DialogueLine" ADD CONSTRAINT "DialogueLine_audioAssetId_fkey" FOREIGN KEY ("audioAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDependency" ADD CONSTRAINT "AssetDependency_parentAssetId_fkey" FOREIGN KEY ("parentAssetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDependency" ADD CONSTRAINT "AssetDependency_childAssetId_fkey" FOREIGN KEY ("childAssetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "Scene"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_shotId_fkey" FOREIGN KEY ("shotId") REFERENCES "Shot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobAttempt" ADD CONSTRAINT "JobAttempt_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobEvent" ADD CONSTRAINT "JobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "GenerationJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Render" ADD CONSTRAINT "Render_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Render" ADD CONSTRAINT "Render_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Render" ADD CONSTRAINT "Render_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_renderId_fkey" FOREIGN KEY ("renderId") REFERENCES "Render"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishSchedule" ADD CONSTRAINT "PublishSchedule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishSchedule" ADD CONSTRAINT "PublishSchedule_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishSchedule" ADD CONSTRAINT "PublishSchedule_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishSchedule" ADD CONSTRAINT "PublishSchedule_renderId_fkey" FOREIGN KEY ("renderId") REFERENCES "Render"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishSchedule" ADD CONSTRAINT "PublishSchedule_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "YouTubeChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YouTubeUpload" ADD CONSTRAINT "YouTubeUpload_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "PublishSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YouTubeUpload" ADD CONSTRAINT "YouTubeUpload_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "YouTubeChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YouTubeUpload" ADD CONSTRAINT "YouTubeUpload_renderId_fkey" FOREIGN KEY ("renderId") REFERENCES "Render"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
