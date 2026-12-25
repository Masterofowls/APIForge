import type { Extension } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';

const LINK = /https?:\/\/[^\s"'<>\\]+/g;

function linkAt(view: EditorView, position: number): string | null {
  const line = view.state.doc.lineAt(position);
  const offset = position - line.from;
  for (const match of line.text.matchAll(LINK)) {
    if (offset >= match.index && offset <= match.index + match[0].length) return match[0];
  }
  return null;
}

/** Makes addresses in a read-only document open with a click or with Alt+Enter. */
export function codeLinks(title: string, onOpen: (url: string) => void): Extension {
  const matcher = new MatchDecorator({
    regexp: LINK,
    decoration: Decoration.mark({ class: 'cm-address', attributes: { title } }),
  });
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = matcher.createDeco(view);
      }
      update(update: ViewUpdate) {
        this.decorations = matcher.updateDeco(update, this.decorations);
      }
    },
    { decorations: (value) => value.decorations },
  );
  return [
    plugin,
    EditorView.domEventHandlers({
      click(event, view) {
        const onLink = event.target instanceof Element && event.target.closest('.cm-address');
        // Selecting a part of the address must not open it.
        if (!onLink || !view.state.selection.main.empty) return false;
        const url = linkAt(view, view.posAtDOM(onLink));
        if (url) onOpen(url);
        return url !== null;
      },
    }),
    keymap.of([
      {
        key: 'Alt-Enter',
        run(view) {
          const url = linkAt(view, view.state.selection.main.head);
          if (url) onOpen(url);
          return url !== null;
        },
      },
    ]),
  ];
}
