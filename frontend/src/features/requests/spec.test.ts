import { expect, it } from 'vitest';
import { emptySpec, isCurl, nameFromUrl, pathParamNames, renameVariable, sentText } from './spec';

it.each([
  ['https://x.dev:8080/users/:id/orders/:orderId?at=:no', ['id', 'orderId']],
  ['{{base}}/a/:id#x', ['id']],
  ['https://x.dev/a:b', []],
])('finds path variables in %s', (url, names) => {
  expect(pathParamNames(url)).toEqual(names);
});

it('names a request after its path', () => {
  expect(nameFromUrl('https://x.dev/orders/7?a=1')).toBe('/orders/7');
  expect(nameFromUrl('https://x.dev/')).toBe('x.dev/');
});

it('recognizes a cURL command', () => {
  expect(['curl x', ' curl.exe -I x', 'curly x'].map(isCurl)).toEqual([true, true, false]);
});

it('looks for variables only in what is sent', () => {
  const spec = emptySpec();
  spec.headers = [
    { key: 'A', value: '{{on}}', enabled: true },
    { key: 'B', value: '{{off}}', enabled: false },
  ];
  spec.auth = { ...spec.auth, token: '{{token}}' };
  spec.body.text = '{{body}}';
  expect(sentText(spec)).toContain('{{on}}');
  expect(sentText(spec)).not.toMatch(/off|token|body/);
});

it('renames only the exact variable', () => {
  const spec = { ...emptySpec(), url: '{{ a }}/{{ab}}' };
  expect(renameVariable(spec, 'a', 'b').url).toBe('{{b}}/{{ab}}');
});
