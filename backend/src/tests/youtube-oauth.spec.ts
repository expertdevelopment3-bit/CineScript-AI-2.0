import { INestApplication, RequestMethod } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuditModule } from '../audit/audit.module';
import { AuditService } from '../audit/audit.service';
import { AuthGuard } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { resetEnvCache } from '../config/env.config';
import { DatabaseModule } from '../database/database.module';
import { PrismaService } from '../database/prisma.service';
import { YouTubeModule, YouTubeService } from '../youtube/youtube.module';

describe('YouTube OAuth Routing, State Validation & Security', () => {
  let app: INestApplication;
  let youtubeService: YouTubeService;

  const mockPrisma = {
    user: { findUnique: jest.fn() },
    youTubeChannel: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) };
  const mockAuthService = { validateToken: jest.fn().mockResolvedValue(null) };

  beforeAll(async () => {
    process.env.DATABASE_URL = 'postgresql://postgres:admin@localhost:5432/cinescript_ai';
    process.env.APP_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SESSION_SECRET = 'test-youtube-oauth-session-secret-12345';
    process.env.FRONTEND_URL = 'http://localhost:3000';
    process.env.YOUTUBE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
    process.env.YOUTUBE_CLIENT_SECRET = 'test-client-secret';
    process.env.YOUTUBE_REDIRECT_URI =
      'https://bulldog-appetite-sister.ngrok-free.dev/api/auth/youtube/callback';
    resetEnvCache();

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuditModule, YouTubeModule],
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .overrideProvider(AuditService)
      .useValue(mockAudit)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', {
      exclude: [{ path: 'api/auth/youtube/callback', method: RequestMethod.GET }],
    });
    await app.init();

    youtubeService = moduleRef.get(YouTubeService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('signs and verifies OAuth state with userId binding', () => {
    const state = youtubeService.createSignedState('user-uuid-123');
    const decoded = youtubeService.verifySignedState(state);
    expect(decoded.userId).toBe('user-uuid-123');
    expect(decoded.exp).toBeGreaterThan(Date.now());
  });

  it('rejects tampered or malformed OAuth state', () => {
    const state = youtubeService.createSignedState('user-uuid-123');
    const tampered = `${state.slice(0, -2)}xx`;
    expect(() => youtubeService.verifySignedState(tampered)).toThrow();
    expect(() => youtubeService.verifySignedState('invalid-state')).toThrow();
  });

  it('generates Google OAuth URL with exact configured redirect URI and signed state', () => {
    const { url } = youtubeService.getAuthUrl('user-uuid-123');
    const parsed = new URL(url);
    expect(parsed.searchParams.get('redirect_uri')).toBe(
      'https://bulldog-appetite-sister.ngrok-free.dev/api/auth/youtube/callback'
    );
    expect(parsed.searchParams.get('access_type')).toBe('offline');
    expect(parsed.searchParams.get('prompt')).toBe('consent');
    expect(parsed.searchParams.get('state')).toBeTruthy();
  });

  it('requires authentication on GET /api/v1/youtube/connect', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/youtube/connect');
    expect(res.status).toBe(401);
  });

  it('serves GET /api/auth/youtube/callback publicly without JWT (no 404 or 401)', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/auth/youtube/callback?error=access_denied'
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('http://localhost:3000/?route=channels&youtube=error');
    expect(res.headers.location).toContain('access_denied');
  });

  it('rejects invalid state on GET /api/auth/youtube/callback and redirects safely', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/auth/youtube/callback?code=auth_code_123&state=bad.sig'
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('http://localhost:3000/?route=channels&youtube=error');
    expect(res.headers.location).not.toContain('auth_code_123');
    expect(res.headers.location).not.toContain('test-client-secret');
  });
});
