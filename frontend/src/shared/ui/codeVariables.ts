import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { EditorState, type Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type VariableHint = { name: string; hint: string };

const REST = /^\s*\}{1,2}/;

function insert(view: EditorView, completion: Completion, from: number, to: number) {
  // The editor closes brackets by itself, so those after the cursor are replaced.
  const rest = REST.exec(view.state.sliceDoc(to, to + 4))?.[0].length ?? 0;
  const text = `{{${completion.label}}}`;
  view.dispatch({
    changes: { from, to: to + rest, insert: text },
    selection: { anchor: from + text.length },
    userEvent: 'input.complete',
  });
}

/** Offers variables after "{{". */
export function codeVariables(variables: VariableHint[]): Extension {
  const options = variables.map(({ name, hint }) => ({
    label: name,
    detail: hint.slice(0, 60),
    type: 'variable',
    apply: insert,
  }));
  function complete(context: CompletionContext): CompletionResult | null {
    const typed = context.matchBefore(/\{\{\s*\$?[\p{L}\p{N}_.-]*/u);
    if (!typed) return null;
    const word = typed.text.replace(/^\{\{\s*/, '').toLowerCase();
    return {
      from: typed.from,
      options: options.filter((option) => option.label.toLowerCase().includes(word)),
      filter: false,
    };
  }
  const data = [{ autocomplete: complete }];
  return EditorState.languageData.of(() => data);
}
