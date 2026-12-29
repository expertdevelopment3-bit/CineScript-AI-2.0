import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class StructuredExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(StructuredExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
      retryable: false,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'object' && res !== null) {
        const obj = res as Record<string, unknown>;
        body = {
          code: typeof obj.code === 'string' ? obj.code : `HTTP_${status}`,
          message:
            typeof obj.message === 'string'
              ? obj.message
              : Array.isArray(obj.message)
              ? obj.message.join('; ')
              : exception.message,
          retryable: typeof obj.retryable === 'boolean' ? obj.retryable : status >= 500,
          ...(obj.jobId ? { jobId: obj.jobId } : {}),
          ...(obj.stage ? { stage: obj.stage } : {}),
          ...(obj.details ? { details: obj.details } : {}),
          timestamp: new Date().toISOString(),
          path: request.url,
        };
      } else {
        body = {
          code: `HTTP_${status}`,
          message: String(res),
          retryable: status >= 500,
          timestamp: new Date().toISOString(),
          path: request.url,
        };
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled error on ${request.method} ${request.url}: ${exception.message}`,
        exception.stack
      );
      body = {
        code: 'UNHANDLED_ERROR',
        message: exception.message,
        retryable: false,
        timestamp: new Date().toISOString(),
        path: request.url,
      };
    }

    response.status(status).json(body);
  }
}
