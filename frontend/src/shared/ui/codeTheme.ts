import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { monoFamily } from '../theme/themePrimitives';

export const codeTheme = EditorView.theme({
  '&.cm-editor': { fontSize: '13px', backgroundColor: 'transparent', height: '100%' },
  '.cm-scroller': { fontFamily: monoFamily, lineHeight: '1.55' },
  '&.cm-editor .cm-gutters': { backgroundColor: 'transparent', border: 'none' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { caretColor: 'var(--template-palette-text-primary)' },
  '&.cm-editor .cm-cursor': { borderLeftColor: 'var(--template-palette-text-primary)' },
  '&.cm-editor .cm-gutters, .cm-gutterElement': {
    color: 'var(--template-palette-text-secondary)',
  },
  '&.cm-editor .cm-activeLine, &.cm-editor .cm-activeLineGutter': {
    backgroundColor: 'var(--template-palette-action-hover)',
  },
  '&.cm-editor .cm-selectionBackground, &.cm-editor.cm-focused .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--template-palette-primary-main) 28%, transparent)',
  },
  '&.cm-editor .cm-panels': {
    color: 'inherit',
    backgroundColor: 'var(--template-palette-background-paper)',
    borderColor: 'var(--template-palette-divider)',
  },
  '& .cm-panel.cm-search': { padding: '8px 36px 8px 12px', fontFamily: 'inherit' },
  '& .cm-panel.cm-search input, & .cm-panel.cm-search button, & .cm-panel.cm-search label': {
    fontFamily: 'inherit',
    fontSize: '13px',
  },
  '& .cm-panel.cm-search .cm-textfield, & .cm-panel.cm-search .cm-button': {
    minHeight: '30px',
    padding: '2px 10px',
    color: 'inherit',
    backgroundImage: 'none',
    backgroundColor: 'var(--template-palette-background-default)',
    border: '1px solid var(--template-palette-divider)',
    borderRadius: '6px',
  },
  '.cm-address': {
    cursor: 'pointer',
    textDecoration: 'underline',
    textDecorationColor: 'color-mix(in srgb, currentColor 45%, transparent)',
    textUnderlineOffset: '3px',
  },
  '.cm-address:hover': { textDecorationColor: 'currentColor' },
  '& .cm-tooltip': {
    color: 'var(--template-palette-text-primary)',
    backgroundColor: 'var(--template-palette-background-default)',
    border: '1px solid var(--template-palette-divider)',
    borderRadius: '8px',
    overflow: 'hidden',
  },
  '& .cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: monoFamily, maxHeight: '15em' },
  '& .cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 8px' },
  '& .cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    color: 'inherit',
    backgroundColor: 'var(--template-palette-action-selected)',
  },
  '& .cm-panel.cm-search [name=close]': { width: '30px', height: '30px', fontSize: '20px' },
});

export const codeHighlighting = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.propertyName, tags.tagName, tags.keyword],
      color: 'var(--template-palette-primary-main)',
    },
    { tag: tags.string, color: 'var(--template-palette-success-main)' },
    {
      tag: [tags.number, tags.bool, tags.null, tags.attributeName, tags.atom],
      color: 'var(--template-palette-code-literal)',
    },
    { tag: tags.comment, color: 'var(--template-palette-text-secondary)' },
    { tag: [tags.punctuation, tags.brace], color: 'var(--template-palette-text-secondary)' },
  ]),
);
