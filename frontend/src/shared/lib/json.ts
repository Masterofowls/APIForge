/**
 * Indents JSON without parsing the values, so long numbers keep every digit.
 * Returns null when the text is not valid JSON.
 */
export function formatJson(source: string): string | null {
  try {
    JSON.parse(source);
  } catch {
    return null;
  }
  const tokens = source.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  const parts: string[] = [];
  let depth = 0;
  const newLine = () => `\n${'  '.repeat(depth)}`;
  tokens.forEach((token, index) => {
    if (token === '{' || token === '[') {
      const next = tokens[index + 1];
      if (next === '}' || next === ']') {
        parts.push(token);
        return;
      }
      depth += 1;
      parts.push(token, newLine());
    } else if (token === '}' || token === ']') {
      const previous = tokens[index - 1];
      if (previous === '{' || previous === '[') {
        parts.push(token);
        return;
      }
      depth -= 1;
      parts.push(newLine(), token);
    } else if (token === ',') parts.push(token, newLine());
    else if (token === ':') parts.push(': ');
    else parts.push(token);
  });
  return parts.join('');
}
