import type { RequestSpec } from '../../shared/api/types';
import { bracketsBalance, hasOpenPlaceholder, isJson } from '../../shared/lib/syntax';
import { isSubscription } from '../streams/protocol';
import { sentText } from './spec';

export type Problem = { code: string; name?: string };

const SCHEMES: Record<RequestSpec['protocol'], string[]> = {
  http: ['http', 'https'],
  websocket: ['ws', 'wss', 'http', 'https'],
  grpc: ['grpc', 'grpcs', 'http', 'https'],
};

function addressProblems(spec: RequestSpec): Problem[] {
  const url = spec.url.trim();
  if (!url) return [];
  if (/\s/.test(url.replace(/\{\{[^}]*\}\}/g, ''))) return [{ code: 'url_space' }];
  if (/^(https?|wss?|grpcs?)(:\/(?!\/)|\/\/|;\/\/)/i.test(url)) return [{ code: 'url_slashes' }];
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1].toLowerCase();
  if (scheme) {
    const allowed = isSubscription(spec) ? SCHEMES.websocket : SCHEMES[spec.protocol];
    if (!allowed.includes(scheme)) return [{ code: 'url_scheme', name: scheme }];
    // Variables and path parameters are not part of the syntax yet.
    const plain = url.replace(/\{\{[^}]*\}\}/g, '1').replace(/^grpcs?:/i, 'http:');
    if (!URL.canParse(plain)) return [{ code: 'url_invalid' }];
  }
  return [];
}

function headerProblems(spec: RequestSpec): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  for (const { key, value, enabled } of spec.headers) {
    const name = key.trim();
    if (!enabled || !name) continue;
    if (!/^([!#$%&'*+.^_`|~0-9A-Za-z-]|\{\{[^}]*\}\})+$/.test(name)) {
      problems.push({ code: 'header_name', name });
    } else if (seen.has(name.toLowerCase())) {
      problems.push({ code: 'header_twice', name });
    }
    seen.add(name.toLowerCase());
    if (name.toLowerCase() === 'authorization') {
      if (!['none', 'inherit'].includes(spec.auth.type)) problems.push({ code: 'auth_twice' });
    }
    if (/[\r\n]/.test(value)) problems.push({ code: 'header_newline', name });
  }
  return problems;
}

function bodyProblems(spec: RequestSpec): Problem[] {
  const { body, protocol, headers } = spec;
  const problems: Problem[] = [];
  const text = body.text.trim();
  if (protocol === 'grpc') return text && !isJson(text) ? [{ code: 'message_json' }] : [];
  if (protocol === 'websocket') return [];
  if (body.mode === 'json' && text && !isJson(text)) problems.push({ code: 'body_json' });
  if (body.mode === 'xml' && text) {
    const parsed = new DOMParser().parseFromString(
      body.text.trim().replace(/\{\{[^}]*\}\}/g, '1'),
      'application/xml',
    );
    if (parsed.getElementsByTagName('parsererror').length > 0) problems.push({ code: 'body_xml' });
  }
  if (body.mode === 'graphql') {
    if (text && !bracketsBalance(text)) problems.push({ code: 'graphql_brackets' });
    const variables = body.variables.trim();
    if (variables && !(variables.startsWith('{') && isJson(variables))) {
      problems.push({ code: 'graphql_variables' });
    }
  }
  if (body.mode !== 'none' && ['GET', 'HEAD'].includes(spec.method)) {
    problems.push({ code: 'body_with_get', name: spec.method });
  }
  const type = headers
    .find((row) => row.enabled && row.key.toLowerCase() === 'content-type')
    ?.value.toLowerCase();
  if (type && body.mode === 'json' && !type.includes('json')) {
    problems.push({ code: 'content_type', name: type });
  }
  return problems;
}

/** What is likely to be written wrong, found before the request is sent. */
export function requestProblems(spec: RequestSpec): Problem[] {
  const problems = [...addressProblems(spec), ...headerProblems(spec), ...bodyProblems(spec)];
  if (hasOpenPlaceholder(sentText(spec))) problems.push({ code: 'open_variable' });
  if (spec.auth.type === 'bearer' && /^bearer\s/i.test(spec.auth.token.trim())) {
    problems.push({ code: 'bearer_twice' });
  }
  return problems;
}
