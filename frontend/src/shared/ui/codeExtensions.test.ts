import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, it, vi } from 'vitest';
import { codeLinks } from './codeLinks';
import { codeVariables } from './codeVariables';

function editor(doc: string, extensions: Extension, cursor = doc.length) {
  const state = EditorState.create({ doc, extensions, selection: { anchor: cursor } });
  return new EditorView({ state, parent: document.body });
}

it('inserts a variable and reuses the brackets after the cursor', async () => {
  const variables = [
    { name: 'base_url', hint: 'http://x' },
    { name: 'token', hint: '' },
  ];
  const view = editor('{"a": "{{ba}}"}', codeVariables(variables), 11);
  const [complete] = view.state.languageDataAt<CompletionSource>('autocomplete', 11);
  const result = await complete(new CompletionContext(view.state, 11, false));
  expect(result?.options.map((option) => option.label)).toEqual(['base_url']);
  const [option] = result!.options;
  if (typeof option.apply !== 'function') throw new Error('The option must insert itself');
  option.apply(view, option, result!.from, 11);
  expect(view.state.doc.toString()).toBe('{"a": "{{base_url}}"}');
  expect(await complete(new CompletionContext(view.state, 2, false))).toBeNull();
});

it('opens an address with Alt+Enter and marks it', () => {
  const onOpen = vi.fn();
  const view = editor('{"href": "http://x/a?b=1", "c": 1}', codeLinks('Открыть', onOpen), 14);
  expect(view.dom.querySelector('.cm-address')).toHaveTextContent('http://x/a?b=1');
  const press = () =>
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true }),
    );
  press();
  view.dispatch({ selection: { anchor: 32 } });
  press();
  expect(onOpen.mock.calls).toEqual([['http://x/a?b=1']]);
});
