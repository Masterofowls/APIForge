import { expect, it } from 'vitest';
import type { ExecutionResult } from '../../shared/api/types';
import { describeStatus } from '../../shared/lib/statusCodes';
import { errorReport, hasErrors, hideSecrets } from './report';

const result = (changes: Partial<ExecutionResult>) =>
  ({
    method: 'GET',
    url: 'https://api.test/x',
    status_code: 200,
    error: null,
    assertions: [],
    console: [],
    body: '',
    body_encoding: 'text',
    ...changes,
  }) as ExecutionResult;

it('hides secrets of an address', () => {
  expect(hideSecrets('https://me:pw@a.test/x?api_key=1&page=2&access_token=3')).toBe(
    'https://***@a.test/x?api_key=***&page=2&access_token=***',
  );
});

it('reports the status, failed checks and the body', () => {
  const failed = result({
    status_code: 404,
    body: '{"error": "no"}',
    assertions: [
      {
        type: 'status',
        target: '',
        operator: 'eq',
        expected: '200',
        actual: '404',
        passed: false,
        problem: null,
      },
    ] as unknown as ExecutionResult['assertions'],
  });
  expect(hasErrors(failed)).toBe(true);
  const text = errorReport(failed);
  expect(text).toContain('Status: 404 Not Found');
  expect(text).toContain('(got 404)');
  expect(text).toContain('{"error": "no"}');
});

it('has nothing to report for a success', () => {
  expect(hasErrors(result({}))).toBe(false);
});

it('names a failed connection', () => {
  const failed = result({ status_code: 0, error: { code: 'timeout', message: 'timed out' } });
  expect(errorReport(failed)).toContain('Error: timeout timed out');
});

it('explains codes, also unknown ones', () => {
  expect(describeStatus(201, 'en')).toBe(
    '201 Created: The request succeeded and a new resource was created.',
  );
  expect(describeStatus(299, 'ru')).toBe('299: Успешный ответ.');
  expect(describeStatus(14, 'en', true)).toContain('UNAVAILABLE');
});
