import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VideoVisibility, YouTubeConnectionStatus } from '@prisma/client';
import type { Response } from 'express';
import { google } from 'googleapis';
import crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { Public, RequestWithUser } from '../auth/auth.guard';
import { DomainException } from '../common/errors/domain.exception';
import { decryptSecretJson, encryptSecretJson } from '../config/crypto.util';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';

interface OAuthStatePayload {
  userId: string;
  nonce: string;
  exp: number;
}

@Injectable()
export class YouTubeService {
  private readonly logger = new Logger(YouTubeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  private getOAuthClient() {
    const env = getEnv();
    if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) {
      throw new DomainException(
        {
          code: 'YOUTUBE_NOT_CONFIGURED',
          message: 'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not configured.',
          retryable: false,
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }
    return new google.auth.OAuth2(
      env.YOUTUBE_CLIENT_ID,
      env.YOUTUBE_CLIENT_SECRET,
      env.YOUTUBE_REDIRECT_URI
    );
  }

  createSignedState(userId: string): string {
    const env = getEnv();
    const payload: OAuthStatePayload = {
      userId,
      nonce: crypto.randomBytes(16).toString('hex'),
      exp: Date.now() + 10 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', env.SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifySignedState(state: string): OAuthStatePayload {
    if (!state || !state.includes('.')) {
      throw new DomainException(
        {
          code: 'OAUTH_STATE_INVALID',
          message: 'Missing or malformed OAuth state parameter.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }
    const env = getEnv();
    const [encoded, sig] = state.split('.');
    const expectedSig = crypto
      .createHmac('sha256', env.SESSION_SECRET)
      .update(encoded)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new DomainException(
        {
          code: 'OAUTH_STATE_SIGNATURE_INVALID',
          message: 'OAuth state signature verification failed.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    let parsed: OAuthStatePayload;
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
    } catch {
      throw new DomainException(
        {
          code: 'OAUTH_STATE_CORRUPT',
          message: 'OAuth state payload could not be decoded.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    if (!parsed.userId || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      throw new DomainException(
        {
          code: 'OAUTH_STATE_EXPIRED',
          message: 'OAuth state has expired. Please start the connection again.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    return parsed;
  }

  async listChannels() {
    const channels = await this.prisma.youTubeChannel.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return channels.map((ch) => ({
      id: ch.id,
      externalChannelId: ch.externalChannelId,
      handle: ch.handle,
      title: ch.title,
      thumbnailUrl: ch.thumbnailUrl ?? undefined,
      subscribers: ch.subscribers,
      connectionStatus: ch.connectionStatus.toLowerCase(),
      defaultLanguage: ch.defaultLanguage,
      defaultVisibility: ch.defaultVisibility.toLowerCase(),
      defaultCategory: ch.defaultCategory,
      defaultTags: Array.isArray(ch.defaultTagsJson) ? ch.defaultTagsJson : [],
      autoDisclosureAiContent: ch.autoDisclosureAiContent,
      lastSyncedAt: ch.lastSyncedAt?.toISOString() ?? ch.updatedAt.toISOString(),
      avatarInitials:
        ch.title
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('') || 'YT',
    }));
  }

  getAuthUrl(userId: string): { url: string } {
    const oauth2Client = this.getOAuthClient();
    const state = this.createSignedState(userId);
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      state,
      scope: [
        'https://www.googleapis.com/auth/youtube.upload',
        'https://www.googleapis.com/auth/youtube.readonly',
      ],
    });
    return { url };
  }

  async handleCallback(params: { code?: string; state?: string; error?: string }) {
    if (params.error) {
      throw new DomainException(
        {
          code: 'OAUTH_ACCESS_DENIED',
          message: `Google OAuth returned error: ${params.error}`,
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const statePayload = this.verifySignedState(params.state ?? '');
    const user = await this.prisma.user.findUnique({ where: { id: statePayload.userId } });
    if (!user || !user.isActive) {
      throw new DomainException(
        {
          code: 'OAUTH_USER_INVALID',
          message: 'Associated studio owner account is invalid or inactive.',
          retryable: false,
        },
        HttpStatus.UNAUTHORIZED
      );
    }

    if (!params.code) {
      throw new DomainException(
        { code: 'OAUTH_CODE_MISSING', message: 'Missing OAuth authorization code.', retryable: false },
        HttpStatus.BAD_REQUEST
      );
    }

    const env = getEnv();
    const oauth2Client = this.getOAuthClient();
    const { tokens } = await oauth2Client.getToken(params.code);
    oauth2Client.setCredentials(tokens);

    const yt = google.youtube({ version: 'v3', auth: oauth2Client });
    const resp = await yt.channels.list({ part: ['snippet', 'statistics'], mine: true });
    const ch = resp.data.items?.[0];
    if (!ch || !ch.id) {
      throw new DomainException(
        {
          code: 'YOUTUBE_CHANNEL_NOT_FOUND',
          message: 'No YouTube channel found for this Google account.',
          retryable: false,
        },
        HttpStatus.NOT_FOUND
      );
    }

    const existing = await this.prisma.youTubeChannel.findUnique({
      where: { externalChannelId: ch.id },
    });

    let existingRefreshToken = '';
    if (existing?.encryptedTokensJson) {
      try {
        const prev = decryptSecretJson<{ refresh_token?: string }>(
          existing.encryptedTokensJson,
          env.APP_ENCRYPTION_KEY
        );
        existingRefreshToken = prev.refresh_token ?? '';
      } catch {
        existingRefreshToken = '';
      }
    }

    const encryptedTokensJson = encryptSecretJson(
      {
        refresh_token: tokens.refresh_token ?? existingRefreshToken,
        access_token: tokens.access_token ?? '',
      },
      env.APP_ENCRYPTION_KEY
    );

    const title = ch.snippet?.title ?? 'YouTube Channel';
    const handle = ch.snippet?.customUrl ?? `@${title.replace(/\s+/g, '')}`;
    const thumbnailUrl =
      ch.snippet?.thumbnails?.medium?.url ??
      ch.snippet?.thumbnails?.default?.url ??
      ch.snippet?.thumbnails?.high?.url ??
      null;
    const defaultLanguage = ch.snippet?.defaultLanguage ?? 'en';
    const subscribers = Number(ch.statistics?.subscriberCount ?? 0);

    const saved = await this.prisma.youTubeChannel.upsert({
      where: { externalChannelId: ch.id },
      create: {
        externalChannelId: ch.id,
        handle,
        title,
        thumbnailUrl,
        defaultLanguage,
        subscribers,
        connectionStatus: YouTubeConnectionStatus.CONNECTED,
        encryptedTokensJson,
        tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        lastSyncedAt: new Date(),
      },
      update: {
        handle,
        title,
        thumbnailUrl,
        defaultLanguage,
        subscribers,
        connectionStatus: YouTubeConnectionStatus.CONNECTED,
        encryptedTokensJson,
        tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        lastSyncedAt: new Date(),
      },
    });

    await this.audit.log({
      userId: user.id,
      actor: user.email,
      action: `connected YouTube channel ${saved.title}`,
      targetType: 'YouTubeChannel',
      targetId: saved.id,
      kind: 'publish',
    });

    this.logger.log(`YouTube channel connected: ${saved.id} (${saved.handle})`);
    return saved;
  }

  async disconnectChannel(id: string) {
    const ch = await this.prisma.youTubeChannel.findUnique({ where: { id } });
    if (!ch) {
      throw new DomainException(
        { code: 'CHANNEL_NOT_FOUND', message: 'YouTube channel not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return this.prisma.youTubeChannel.update({
      where: { id },
      data: {
        connectionStatus: YouTubeConnectionStatus.DISCONNECTED,
        encryptedTokensJson: null,
        tokenExpiresAt: null,
      },
    });
  }

  async updateDefaults(
    id: string,
    patch: {
      defaultVisibility?: VideoVisibility;
      defaultCategory?: string;
      autoDisclosureAiContent?: boolean;
    }
  ) {
    return this.prisma.youTubeChannel.update({
      where: { id },
      data: patch,
    });
  }

  async getChannelAuthClient(channelId: string) {
    const env = getEnv();
    const ch = await this.prisma.youTubeChannel.findUnique({ where: { id: channelId } });
    if (!ch || ch.connectionStatus !== YouTubeConnectionStatus.CONNECTED || !ch.encryptedTokensJson) {
      throw new DomainException(
        {
          code: 'YOUTUBE_CHANNEL_DISCONNECTED',
          message: 'YouTube channel is not connected.',
          retryable: false,
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    const tokens = decryptSecretJson<{ refresh_token?: string; access_token?: string }>(
      ch.encryptedTokensJson,
      env.APP_ENCRYPTION_KEY
    );

    const client = this.getOAuthClient();
    client.setCredentials({
      access_token: tokens.access_token || undefined,
      refresh_token: tokens.refresh_token || undefined,
      expiry_date: ch.tokenExpiresAt?.getTime(),
    });

    client.on('tokens', (newTokens) => {
      const merged = encryptSecretJson(
        {
          refresh_token: newTokens.refresh_token ?? tokens.refresh_token ?? '',
          access_token: newTokens.access_token ?? tokens.access_token ?? '',
        },
        env.APP_ENCRYPTION_KEY
      );
      this.prisma.youTubeChannel
        .update({
          where: { id: channelId },
          data: {
            encryptedTokensJson: merged,
            tokenExpiresAt: newTokens.expiry_date ? new Date(newTokens.expiry_date) : ch.tokenExpiresAt,
            connectionStatus: YouTubeConnectionStatus.CONNECTED,
            lastSyncedAt: new Date(),
          },
        })
        .catch((err) =>
          this.logger.error(`Failed to persist refreshed YouTube token: ${err instanceof Error ? err.message : String(err)}`)
        );
    });

    const isExpiring = !ch.tokenExpiresAt || ch.tokenExpiresAt.getTime() - Date.now() < 5 * 60 * 1000;
    if (isExpiring && tokens.refresh_token) {
      try {
        await client.getAccessToken();
      } catch {
        await this.prisma.youTubeChannel.update({
          where: { id: channelId },
          data: { connectionStatus: YouTubeConnectionStatus.TOKEN_EXPIRING },
        });
        throw new DomainException(
          {
            code: 'YOUTUBE_TOKEN_REFRESH_FAILED',
            message: 'YouTube access token expired and refresh failed. Please reconnect the channel.',
            retryable: false,
          },
          HttpStatus.UNAUTHORIZED
        );
      }
    }

    return client;
  }
}

@ApiTags('YouTube')
@ApiBearerAuth()
@Controller('youtube')
export class YouTubeController {
  constructor(private readonly youtubeService: YouTubeService) {}

  @Get('channels')
  listChannels() {
    return this.youtubeService.listChannels();
  }

  @Get('connect')
  connect(@Req() req: RequestWithUser) {
    if (!req.user?.id) {
      throw new DomainException(
        { code: 'UNAUTHORIZED', message: 'Authenticated user required.', retryable: false },
        HttpStatus.UNAUTHORIZED
      );
    }
    return this.youtubeService.getAuthUrl(req.user.id);
  }

  @Post('channels/:id/disconnect')
  disconnect(@Param('id') id: string) {
    return this.youtubeService.disconnectChannel(id);
  }

  @Patch('channels/:id')
  updateDefaults(
    @Param('id') id: string,
    @Body()
    body: {
      defaultVisibility?: VideoVisibility;
      defaultCategory?: string;
      autoDisclosureAiContent?: boolean;
    }
  ) {
    return this.youtubeService.updateDefaults(id, body);
  }
}

@ApiTags('YouTube OAuth Callback')
@Controller('api/auth/youtube')
export class YouTubeAuthCallbackController {
  private readonly logger = new Logger(YouTubeAuthCallbackController.name);

  constructor(private readonly youtubeService: YouTubeService) {}

  @Public()
  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response
  ) {
    const env = getEnv();
    const frontendBase = env.FRONTEND_URL.replace(/\/$/, '');

    try {
      const saved = await this.youtubeService.handleCallback({ code, state, error });
      res.redirect(
        302,
        `${frontendBase}/?route=channels&youtube=connected&channelId=${encodeURIComponent(saved.id)}`
      );
    } catch (err) {
      const reason =
        err instanceof DomainException
          ? err.message
          : 'YouTube authorization failed.';
      this.logger.warn(`YouTube OAuth callback failed: ${reason}`);
      res.redirect(
        302,
        `${frontendBase}/?route=channels&youtube=error&reason=${encodeURIComponent(reason)}`
      );
    }
  }
}

@Module({
  controllers: [YouTubeController, YouTubeAuthCallbackController],
  providers: [YouTubeService],
  exports: [YouTubeService],
})
export class YouTubeModule {}
