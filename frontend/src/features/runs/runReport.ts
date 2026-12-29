import type { RunResult } from '../../shared/api/types';
import { describeStatus } from '../../shared/lib/statusCodes';
import { hideSecrets } from '../requests/report';

/** The failed requests of a run, as text for a chat. */
export function runReport(results: RunResult[]): string {
  return results
    .filter((item) => !item.passed)
    .map((item) => {
      const status =
        item.status_code === null
          ? ''
          : describeStatus(item.status_code, 'en', item.method === 'GRPC');
      return [
        `**${item.request_name}: ${item.method} ${hideSecrets(item.url)}**`,
        item.error ? `Error: ${item.error.code} ${item.error.message ?? ''}`.trim() : status,
        ...item.assertions
          .filter((check) => !check.passed)
          .map((check) =>
            `- ${check.type} ${check.target} ${check.operator} ${check.expected}`.trim(),
          ),
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
}
