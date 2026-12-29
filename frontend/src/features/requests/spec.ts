import { DYNAMIC_NAMES } from '../environments/dynamicValues';
import type {
  Assertion,
  FormField,
  KeyValue,
  RequestAuth,
  RequestSpec,
} from '../../shared/api/types';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export const emptyRow = (): KeyValue => ({ key: '', value: '', enabled: true });
export const emptyField = (): FormField => ({
  ...emptyRow(),
  type: 'text',
  file_id: null,
  file_name: null,
});
export const newAssertion = (): Assertion => ({
  type: 'status',
  target: '',
  operator: 'equals',
  expected: '200',
  enabled: true,
});

export const emptyAuth = (type: RequestAuth['type']): RequestAuth => ({
  type,
  token: '',
  username: '',
  password: '',
  key: '',
  value: '',
  placement: 'header',
  grant: 'client_credentials',
  token_url: '',
  auth_url: '',
  client_id: '',
  client_secret: '',
  scope: '',
  refresh_token: '',
  redirect_port: 8765,
});

export const emptySpec = (): RequestSpec => ({
  protocol: 'http',
  grpc: { method: '', protos: [] },
  method: 'GET',
  url: '',
  path_params: [],
  params: [],
  headers: [],
  body: {
    mode: 'none',
    text: '',
    operation: '',
    variables: '',
    fields: [],
    file_id: null,
    file_name: null,
  },
  auth: emptyAuth('inherit'),
  assertions: [],
  captures: [],
  scripts: { pre: '', post: '' },
  options: { timeout_ms: 30_000, follow_redirects: true, verify_tls: true, use_cookies: true },
});

const PLACEHOLDER = /\{\{\s*(\$?[\p{L}\p{N}_.-]+)\s*\}\}/gu;

export function missingVariables(text: string, known: ReadonlySet<string>): string[] {
  const names = Array.from(text.matchAll(PLACEHOLDER), (match) => match[1]);
  return [...new Set(names)].filter((name) => !known.has(name) && !DYNAMIC_NAMES.has(name));
}

/** Adds the fields that a draft saved by an older version does not have. */
export function completeSpec(spec: RequestSpec): RequestSpec {
  const empty = emptySpec();
  return {
    ...empty,
    ...spec,
    body: { ...empty.body, ...spec.body },
    auth: { ...empty.auth, ...spec.auth },
    options: { ...empty.options, ...spec.options },
  };
}

/** The texts that are sent, that is, those where a variable has to have a value. */
export function sentText({ url, path_params, params, headers, body, auth }: RequestSpec): string {
  const rows = [...path_params, ...params, ...headers];
  if (body.mode === 'form' || body.mode === 'multipart') rows.push(...body.fields);
  const texts = [url, ...rows.filter((row) => row.enabled).flatMap((row) => [row.key, row.value])];
  if (['json', 'graphql', 'xml', 'yaml', 'text'].includes(body.mode)) texts.push(body.text);
  if (body.mode === 'graphql') texts.push(body.variables);
  if (auth.type === 'bearer') texts.push(auth.token);
  if (auth.type === 'basic') texts.push(auth.username, auth.password);
  if (auth.type === 'api_key') texts.push(auth.key, auth.value);
  if (auth.type === 'oauth2') {
    texts.push(auth.token, auth.token_url, auth.client_id, auth.client_secret, auth.scope);
  }
  return texts.join('\n');
}

export const renameInText = (text: string, oldKey: string, newKey: string): string =>
  text.replace(PLACEHOLDER, (found, name: string) => (name === oldKey ? `{{${newKey}}}` : found));

export function renameVariable(spec: RequestSpec, oldKey: string, newKey: string): RequestSpec {
  const replace = (value: unknown): unknown => {
    if (typeof value === 'string') return renameInText(value, oldKey, newKey);
    if (Array.isArray(value)) return value.map(replace);
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item)]));
    }
    return value;
  };
  return replace(spec) as RequestSpec;
}

const PATH_PARAM = /(?<=\/):([A-Za-z_][\w.-]*)(?=[/?#]|$)/g;

export function pathParamNames(url: string): string[] {
  const path = url.split('?', 1)[0];
  return [...new Set(Array.from(path.matchAll(PATH_PARAM), (match) => match[1]))];
}

export const isCurl = (text: string) => /^\s*curl(\.exe)?\s/i.test(text);

/** "https://x.dev/orders/7?a=1" gives "/orders/7". */
export function nameFromUrl(url: string): string {
  const path = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[?#]/, 1)[0];
  const slash = path.indexOf('/');
  return (slash >= 0 && path.length > slash + 1 ? path.slice(slash) : path).slice(0, 200);
}
