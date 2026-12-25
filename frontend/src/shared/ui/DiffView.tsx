import { useEffect, useRef } from 'react';
import { json } from '@codemirror/lang-json';
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { EditorState } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import Box from '@mui/material/Box';
import { useColorScheme } from '@mui/material/styles';
import { currentLanguage } from '../i18n';
import russianPhrases from '../i18n/codemirror.ru.json';
import { codeHighlighting, codeTheme } from './codeTheme';

type Props = {
  left: string;
  right: string;
  leftLabel: string;
  rightLabel: string;
  isJson: boolean;
  unified: boolean;
};

const COLLAPSE = { margin: 3, minSize: 6 };

export default function DiffView(props: Props) {
  const { left, right, leftLabel, rightLabel, isJson, unified } = props;
  const host = useRef<HTMLDivElement>(null);
  const { mode, systemMode } = useColorScheme();
  const dark = (mode === 'system' ? systemMode : mode) === 'dark';
  const language = currentLanguage();

  useEffect(() => {
    if (!host.current) return;
    const extensions = (label: string) => [
      codeTheme,
      codeHighlighting,
      lineNumbers(),
      EditorView.darkTheme.of(dark),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': label, lang: 'en', tabindex: '0' }),
      EditorView.editable.of(false),
      EditorState.readOnly.of(true),
      EditorState.phrases.of(language === 'ru' ? russianPhrases : {}),
      ...(isJson ? [json()] : []),
    ];
    const parent = host.current;
    const view = unified
      ? new EditorView({
          doc: right,
          parent,
          extensions: [
            extensions(rightLabel),
            unifiedMergeView({ original: left, mergeControls: false, collapseUnchanged: COLLAPSE }),
          ],
        })
      : new MergeView({
          a: { doc: left, extensions: extensions(leftLabel) },
          b: { doc: right, extensions: extensions(rightLabel) },
          collapseUnchanged: COLLAPSE,
          parent,
        });
    return () => view.destroy();
  }, [left, right, leftLabel, rightLabel, isJson, unified, dark, language]);

  return (
    <Box
      ref={host}
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}
    />
  );
}
