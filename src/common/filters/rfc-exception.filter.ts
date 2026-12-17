import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { Response, Request } from 'express';

@Catch()
export class RfcExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(RfcExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const exception = this.toHttpException(error, request);
    const status = exception.getStatus();
    const exceptionResponse = exception.getResponse();

    response.status(status).json({
      type: 'about:blank',
      title: exception.message || 'Error',
      status: status,
      detail:
        typeof exceptionResponse === 'object'
          ? (exceptionResponse as { message?: string | string[] }).message
          : exceptionResponse,
      instance: request.url,
    });
  }

  private toHttpException(error: unknown, request: Request): HttpException {
    if (error instanceof HttpException) return error;

    // body-parser throws its own errors, e.g. 413 for a too large body
    if (error instanceof Error && 'statusCode' in error) {
      const status = Number(error.statusCode);
      if (status >= 400 && status < 500) {
        return new HttpException(error.message, status);
      }
    }

    // the cause goes to the log only: it can hold SQL or connection details
    this.logger.error(
      `${request.method} ${request.url}`,
      error instanceof Error ? error.stack : String(error),
    );
    return new InternalServerErrorException('Internal server error');
  }
}
