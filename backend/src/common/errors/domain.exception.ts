import { HttpException, HttpStatus } from '@nestjs/common';

export interface StructuredErrorPayload {
  code: string;
  message: string;
  retryable: boolean;
  jobId?: string;
  stage?: string;
  details?: unknown;
}

export class DomainException extends HttpException {
  constructor(
    payload: StructuredErrorPayload,
    status: HttpStatus = HttpStatus.BAD_REQUEST
  ) {
    super(payload, status);
  }
}
