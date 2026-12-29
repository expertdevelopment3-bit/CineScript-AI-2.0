import { Injectable, HttpStatus } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { getEnv } from '../config/env.config';
import {
  generateOpaqueToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../config/crypto.util';
import { DomainException } from '../common/errors/domain.exception';
import { AuditService } from '../audit/audit.service';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  async login(params: {
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<{
    token: string;
    expiresAt: Date;
    user: AuthenticatedUser;
  }> {
    const email = params.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || !user.isActive || !verifyPassword(params.password, user.passwordHash)) {
      throw new DomainException(
        {
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
          retryable: false,
        },
        HttpStatus.UNAUTHORIZED
      );
    }

    const env = getEnv();
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashSessionToken(rawToken, env.SESSION_SECRET);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600 * 1000);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
      },
    });

    await this.audit.log({
      userId: user.id,
      actor: user.email,
      action: 'logged in',
      targetType: 'Session',
      targetId: user.id,
      kind: 'auth',
    });

    return {
      token: rawToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async validateToken(rawToken: string): Promise<AuthenticatedUser | null> {
    if (!rawToken) return null;
    const env = getEnv();
    const tokenHash = hashSessionToken(rawToken, env.SESSION_SECRET);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      !session.user.isActive
    ) {
      return null;
    }

    return {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: session.user.role,
    };
  }

  async logout(rawToken: string): Promise<void> {
    if (!rawToken) return;
    const env = getEnv();
    const tokenHash = hashSessionToken(rawToken, env.SESSION_SECRET);
    await this.prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async provisionOwner(params: {
    email: string;
    password: string;
    name?: string;
  }): Promise<AuthenticatedUser> {
    const email = params.email.trim().toLowerCase();
    const passwordHash = hashPassword(params.password);
    const existing = await this.prisma.user.findUnique({ where: { email } });

    const user = existing
      ? await this.prisma.user.update({
          where: { email },
          data: {
            passwordHash,
            name: params.name ?? existing.name,
            isActive: true,
          },
        })
      : await this.prisma.user.create({
          data: {
            email,
            name: params.name ?? 'Studio Owner',
            passwordHash,
            role: 'OWNER',
            isActive: true,
          },
        });

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
  }
}
