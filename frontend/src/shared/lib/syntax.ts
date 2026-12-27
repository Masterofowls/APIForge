import { formatJson } from './json';

const PLACEHOLDER = /\{\{[^{}\n]*\}\}/g;
// A number that nobody writes by hand: valid in JSON both inside and outside of a string.
const STAND_IN = 731900000;

/** Replaces `{{name}}` with something of the same length, so positions in the text stay. */
export const maskPlaceholders = (text: string) =>
  text.replace(PLACEHOLDER, (found) => '1'.padEnd(found.length, ' '));

export function isJson(text: string): boolean {
  try {
    JSON.parse(maskPlaceholders(text));
    return true;
  } catch {
    return false;
  }
}

/** `formatJson` for a text with variables. */
export function formatTemplateJson(source: string): string | null {
  const found: string[] = [];
  const stood = source.replace(PLACEHOLDER, (item) => String(STAND_IN + found.push(item) - 1));
  const formatted = formatJson(stood);
  if (formatted === null) return null;
  return found.reduce(
    (text, item, index) => text.replace(String(STAND_IN + index), item),
    formatted,
  );
}

/** Whether every `{{` has its `}}`. */
export function hasOpenPlaceholder(text: string): boolean {
  return /\{\{(?![^{}\n]*\}\})[\p{L}\p{N}_. -]/u.test(text);
}

/** The first bracket that does not match, ignoring strings and `#` comments. */
export function bracketsBalance(text: string): boolean {
  const open: string[] = [];
  const pairs: Record<string, string> = { '}': '{', ']': '[', ')': '(' };
  for (const [token] of text.matchAll(/"(?:[^"\\\n]|\\.)*"|#.*|[()[\]{}]/g)) {
    if ('([{'.includes(token)) open.push(token);
    else if (token in pairs && open.pop() !== pairs[token]) return false;
  }
  return open.length === 0;
}

/** Puts every tag of an XML text on its own line, indented by depth. */
export function formatXml(source: string): string | null {
  const parsed = new DOMParser().parseFromString(maskPlaceholders(source), 'application/xml');
  if (parsed.getElementsByTagName('parsererror').length > 0) return null;
  const tokens = source.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g) ?? [];
  const lines: string[] = [];
  let depth = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index].trim();
    if (!token) continue;
    const opens = /^<[^!?/]/.test(token) && !token.endsWith('/>');
    if (token.startsWith('</')) depth = Math.max(depth - 1, 0);
    // A short element with only text stays on one line.
    const text = tokens[index + 1];
    if (opens && text && !text.startsWith('<') && tokens[index + 2]?.startsWith('</')) {
      lines.push('  '.repeat(depth) + token + text.trim() + tokens[index + 2]);
      index += 2;
      continue;
    }
    lines.push('  '.repeat(depth) + token);
    if (opens) depth += 1;
  }
  return lines.join('\n');
}
