import type { ErrorRequestHandler } from 'express';
import { MongoServerError } from 'mongodb';
import { ZodError } from 'zod';
import type { Logger } from 'pino';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, _next) => {
    let problem: AppError;
    if (error instanceof AppError) problem = error;
    else if (error instanceof ZodError) {
      problem = new AppError(
        400,
        'VALIDATION_ERROR',
        'Please check the highlighted fields.',
        Object.fromEntries(
          error.issues.map((issue) => [issue.path.join('.') || 'request', issue.message]),
        ),
      );
    } else if (error instanceof MongoServerError && error.code === 11000) {
      problem = new AppError(
        409,
        'EMAIL_EXISTS',
        'This email address belongs to another contact.',
        { email: 'This email is already in use.' },
      );
    } else if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
      problem = new AppError(400, 'INVALID_JSON', 'The request must contain valid JSON.');
    } else if (
      typeof error === 'object' &&
      error !== null &&
      'type' in error &&
      error.type === 'entity.too.large'
    ) {
      problem = new AppError(413, 'REQUEST_TOO_LARGE', 'The request is too large.');
    } else {
      problem = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
      logger.error({ err: error, requestId: req.id }, 'Request failed');
    }
    res.status(problem.status).json({
      error: {
        code: problem.code,
        message: problem.message,
        fields: problem.fields,
        requestId: String(req.id),
      },
    });
  };
}
