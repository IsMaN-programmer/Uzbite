import { commentOverflowIndex } from '@uzbite/shared';

export class LocalApiError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string) {
    super(message);
  }
}

export function requireValue(condition: unknown, code = 'VALIDATION', status = 400, message?: string): asserts condition {
  if (!condition) throw new LocalApiError(status, code, message);
}

export function field(value: unknown, maximum: number, minimum = 0) {
  const text = typeof value === 'string' ? value.trim() : '';
  requireValue(text.length >= minimum && text.length <= maximum);
  return text;
}

export function commentText(value: unknown, required = false) {
  const text = typeof value === 'string' ? value.trim() : '';
  requireValue((!required || text) && commentOverflowIndex(text) === undefined);
  return text;
}

export const phonePattern = /^\+?\d{7,15}$/;
