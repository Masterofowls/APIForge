import type { ExecutionResult } from '../../shared/api/types';
import { describeStatus } from '../../shared/lib/statusCodes';

const MAX_BODY = 4000;
const SECRET = /([?&][^=&#]*(?:token|key|secret|password|signature|auth)[^=&#]*=)[^&#]*/gi;

/** A report goes into a chat, so secrets of the address do not. */
export const hideSecrets = (url = '') =>
  url.replace(SECRET, '$1***').replace(/\/\/[^/@?#]+@/, '//***@');

export function hasErrors(result: ExecutionResult) {
  return (
    result.error !== null ||
    result.assertions.some((item) => !item.passed) ||
    (result.url.startsWith('http') && result.status_code >= 400)
  );
}

const fence = (text: string) => `\`\`\`\n${text.replaceAll('```', "'''")}\n\`\`\``;

/** Markdown with what went wrong and nothing else; it is written in English. */
export function errorReport(result: ExecutionResult): string {
  const lines = [`**${result.method} ${hideSecrets(result.url)}**`];
  if (result.error) lines.push(`Error: ${result.error.code} ${result.error.message}`.trim());
  else {
    const grpc = result.method === 'GRPC';
    lines.push(`Status: ${describeStatus(result.status_code, 'en', grpc)}`);
  }
  const failed = (result.assertions ?? []).filter((item) => !item.passed);
  if (failed.length) {
    lines.push(
      'Failed checks:',
      ...failed.map((item) =>
        [`- ${item.type} ${item.target} ${item.operator} ${item.expected}`.trim()]
          .concat(item.actual === null ? [] : [`(got ${item.actual})`])
          .concat(item.problem ? [`: ${item.problem}`] : [])
          .join(' '),
      ),
    );
  }
  if (result.console?.length) lines.push('Console:', fence(result.console.join('\n')));
  if (result.body && result.body_encoding === 'text') {
    const cut = result.body.length > MAX_BODY;
    lines.push('Response:', fence(result.body.slice(0, MAX_BODY) + (cut ? '\n…' : '')));
  }
  return lines.join('\n');
}
