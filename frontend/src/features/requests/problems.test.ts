import { describe, expect, it } from 'vitest';
import type { RequestSpec } from '../../shared/api/types';
import { formatTemplateJson, formatXml } from '../../shared/lib/syntax';
import { requestProblems } from './problems';
import { emptyAuth, emptySpec } from './spec';

const codes = (changes: Partial<RequestSpec>) =>
  requestProblems({ ...emptySpec(), ...changes }).map((item) => item.code);
const body = (mode: RequestSpec['body']['mode'], text: string, variables = '') => ({
  ...emptySpec().body,
  mode,
  text,
  variables,
});
const header = (key: string, value = 'v') => ({ key, value, enabled: true });

describe('request problems', () => {
  it('says nothing about a sound request', () => {
    expect(codes({ url: '{{base}}/orders/:id?q=1', headers: [header('X-A')] })).toEqual([]);
    const json = body('json', '{"id": {{id}}, "name": "{{name}}"}');
    expect(codes({ method: 'POST', url: 'https://x.dev', body: json })).toEqual([]);
  });

  it.each([
    [{ url: 'http://x.dev/a b' }, 'url_space'],
    [{ url: 'http:/x.dev' }, 'url_slashes'],
    [{ url: 'htp://x.dev' }, 'url_scheme'],
    [{ url: 'ws://x.dev' }, 'url_scheme'],
    [{ url: 'http://x.dev:port' }, 'url_invalid'],
    [{ url: 'http://x/{{id' }, 'open_variable'],
    [{ headers: [header('Bad Name')] }, 'header_name'],
    [{ headers: [header('a'), header('A')] }, 'header_twice'],
    [{ method: 'POST', body: body('json', '{"a": 1,}') }, 'body_json'],
    [{ method: 'POST', body: body('xml', '<a><b></a>') }, 'body_xml'],
    [{ method: 'POST', body: body('graphql', '{ a { b }') }, 'graphql_brackets'],
    [{ method: 'POST', body: body('graphql', '{ a }', '[1]') }, 'graphql_variables'],
    [{ body: body('text', 'x') }, 'body_with_get'],
    [{ auth: { ...emptyAuth('bearer'), token: 'Bearer t' } }, 'bearer_twice'],
  ])('finds %o', (changes, code) => {
    expect(codes(changes)).toContain(code);
  });

  it('formats JSON and XML and keeps variables', () => {
    expect(formatTemplateJson('{"a":{{n}},"b":"{{s}}"}')).toBe(
      '{\n  "a": {{n}},\n  "b": "{{s}}"\n}',
    );
    expect(formatTemplateJson('{')).toBeNull();
    expect(formatXml('<a><b>1</b><c/></a>')).toBe('<a>\n  <b>1</b>\n  <c/>\n</a>');
    expect(formatXml('<a>')).toBeNull();
  });
});
