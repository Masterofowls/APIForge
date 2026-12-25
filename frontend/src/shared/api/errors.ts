import type { TFunction } from 'i18next';
import type { ApiError } from './types';

function apiError(error: unknown): ApiError | null {
  if (typeof error !== 'object' || error === null || !('data' in error)) return null;
  const { data } = error;
  if (typeof data !== 'object' || data === null || !('error' in data)) return null;
  return data.error as ApiError;
}

export function describeError(t: TFunction, code: string, names: unknown, fallback = ''): string {
  const list = Array.isArray(names) ? names.join(', ') : String(names ?? '');
  return t([`errors.${code}`, 'errors.unknown'], { names: list, message: fallback });
}

export function errorText(t: TFunction, error: unknown): string {
  const known = apiError(error);
  if (known) return describeError(t, known.code, known.details.names, known.message);
  return t('errors.backend_unavailable');
}
