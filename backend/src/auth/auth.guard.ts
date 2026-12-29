import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DomainException } from '../common/errors/domain.exception';
import { AuthService, AuthenticatedUser } from './auth.service';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface RequestWithUser extends Request {
  user?: AuthenticatedUser;
}

export const SESSION_COOKIE_NAME = 'cs_session';

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies && cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token = extractSessionToken(request);
    if (!token) {
      throw new DomainException(
        {
          code: 'UNAUTHORIZED',
          message: 'Authentication required.',
          retryable: false,
        },
        HttpStatus.UNAUTHORIZED
      );
    }

    const user = await this.authService.validateToken(token);
    if (!user) {
      throw new DomainException(
        {
          code: 'SESSION_EXPIRED',
          message: 'Session is invalid or expired. Please sign in again.',
          retryable: false,
        },
        HttpStatus.UNAUTHORIZED
      );
    }

    request.user = user;
    return true;
  }
}
