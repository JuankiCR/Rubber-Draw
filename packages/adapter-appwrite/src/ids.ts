import { createHash } from 'node:crypto';
import { AppwriteException } from 'node-appwrite';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@rubber-draw/domain';

const APPWRITE_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

/**
 * Normalizes any external ID (e.g. Excalidraw 40-char SHA-1 fileId) to a valid
 * deterministic Appwrite ID (max 36 chars, alphanumeric start, [a-zA-Z0-9._-]).
 */
export function toAppwriteFileId(rawId: string): string {
  if (APPWRITE_ID_REGEX.test(rawId)) {
    return rawId;
  }
  const digest = createHash('sha256').update(rawId).digest('hex');
  return `f_${digest.slice(0, 32)}`;
}

export function mapAppwriteError(err: unknown): never {
  if (err instanceof DomainError) {
    throw err;
  }
  if (err instanceof AppwriteException) {
    const message = err.message || 'Appwrite request failed';
    switch (err.code) {
      case 400:
        throw new ValidationError(message, err.type || 'APPWRITE_VALIDATION_ERROR');
      case 401:
        throw new UnauthorizedError(message, err.type || 'APPWRITE_UNAUTHORIZED');
      case 403:
        throw new ForbiddenError(message, err.type || 'APPWRITE_FORBIDDEN');
      case 404:
        throw new NotFoundError(message, err.type || 'APPWRITE_NOT_FOUND');
      case 409:
        throw new ConflictError(message, err.type || 'APPWRITE_CONFLICT');
      default:
        throw new DomainError(
          message,
          err.type || 'APPWRITE_ERROR',
          err.code && err.code >= 400 ? err.code : 500,
        );
    }
  }
  throw err;
}

export function isAppwriteConflict(err: unknown): boolean {
  return err instanceof AppwriteException && err.code === 409;
}

export function isAppwriteNotFound(err: unknown): boolean {
  return err instanceof AppwriteException && err.code === 404;
}
