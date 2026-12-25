import { expect, it } from 'vitest';
import { formatJson } from './json';

it('indents nested values and keeps empty containers short', () => {
  expect(formatJson('{"a":[1,{"b":null}],"c":{},"d":[ ]}')).toBe(
    '{\n  "a": [\n    1,\n    {\n      "b": null\n    }\n  ],\n  "c": {},\n  "d": []\n}',
  );
});

it('keeps every digit of long numbers', () => {
  expect(formatJson('{"id":12345678901234567890,"p":1.10}')).toContain('12345678901234567890');
  expect(formatJson('[1.10]')).toContain('1.10');
});

it('leaves punctuation and escapes inside strings alone', () => {
  const text = String.raw`"a,b:{}[] \" \\ я"`;
  expect(formatJson(`[${text}]`)).toBe(`[\n  ${text}\n]`);
});

it('rejects text that is not JSON', () => {
  expect(formatJson('<html>')).toBeNull();
  expect(formatJson('{"a":1,}')).toBeNull();
});
