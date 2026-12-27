import { syntaxTree } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import i18n from '../i18n';
import { hasOpenPlaceholder, isJson, maskPlaceholders } from '../lib/syntax';

const MAX_SHOWN = 20;
const MAX_CHECKED = 200_000;

/** The usual slips get their own words, anything else is a syntax error. */
function explain(text: string, at: number): string {
  const before = text.slice(0, at).trimEnd().at(-1);
  const rest = text.slice(at, at + 2);
  if (before === ',' && /^[}\]]/.test(rest)) return 'lint.trailing_comma';
  if (rest.startsWith("'")) return 'lint.single_quotes';
  if (rest === '//' || rest === '/*') return 'lint.comment';
  if (/^[A-Za-z_]/.test(rest) && (before === '{' || before === ',')) return 'lint.unquoted_key';
  return 'lint.syntax';
}

/** Marks the places where the parser of the language lost its way. */
function treeDiagnostics(view: EditorView, json: boolean): Diagnostic[] {
  const text = view.state.doc.toString();
  if (!text.trim() || text.length > MAX_CHECKED) return [];
  // Variables in JSON stand where the parser would not accept braces.
  if (json && isJson(text)) return [];
  const source = json ? maskPlaceholders(text) : text;
  const tree = syntaxTree(view.state);
  const found: Diagnostic[] = [];
  const lines = new Set<number>();
  tree.iterate({
    enter: (node) => {
      if (found.length >= MAX_SHOWN) return false;
      if (!node.type.isError && node.name !== 'MismatchedCloseTag') return;
      const from = Math.min(node.from, Math.max(text.length - 1, 0));
      // The braces of a variable are not an error of the JSON around them.
      if (json && text.slice(Math.max(from - 2, 0), from + 2).match(/\{\{|\}\}/)) return;
      const line = view.state.doc.lineAt(from).number;
      if (lines.has(line)) return;
      lines.add(line);
      found.push({
        from,
        to: Math.min(Math.max(node.to, from + 1), text.length),
        severity: 'error',
        message: i18n.t(json ? explain(source, from) : 'lint.syntax'),
      });
    },
  });
  // The parser forgives some of what the server will not.
  if (json && found.length === 0) {
    const comma = /,(?=\s*[}\]])/.exec(source);
    const from = comma?.index ?? 0;
    found.push({
      from,
      to: Math.min(from + 1, text.length),
      severity: 'error',
      message: i18n.t(comma ? 'lint.trailing_comma' : 'lint.syntax'),
    });
  }
  return found;
}

function variableDiagnostics(view: EditorView): Diagnostic[] {
  return Array.from({ length: view.state.doc.lines }, (_, index) => view.state.doc.line(index + 1))
    .filter((line) => hasOpenPlaceholder(line.text))
    .slice(0, MAX_SHOWN)
    .map((line) => ({
      from: line.from + line.text.indexOf('{{'),
      to: line.to,
      severity: 'warning',
      message: i18n.t('lint.open_variable'),
    }));
}

export function codeLint(language: string): Extension {
  const checksSyntax = language !== 'text';
  return [
    linter((view) => [
      ...(checksSyntax ? treeDiagnostics(view, language === 'json') : []),
      ...variableDiagnostics(view),
    ]),
    lintGutter(),
  ];
}
