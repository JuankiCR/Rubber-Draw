import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { DomainError } from '@rubber-draw/domain';

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof DomainError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request payload',
          issues: err.issues,
        },
      });
    }

    const statusCode =
      typeof (err as { statusCode?: unknown }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;

    if (statusCode >= 500) {
      app.log.error(err);
      return reply.code(500).send({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Internal server error',
        },
      });
    }

    return reply.code(statusCode).send({
      error: {
        code: 'REQUEST_ERROR',
        message: err instanceof Error ? err.message : 'Request failed',
      },
    });
  });
}
