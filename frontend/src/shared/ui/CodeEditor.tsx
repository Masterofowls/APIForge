import { useMemo, type Ref } from 'react';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { search } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useColorScheme } from '@mui/material/styles';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { currentLanguage } from '../i18n';
import russianPhrases from '../i18n/codemirror.ru.json';
import { codeLint } from './codeLint';
import { codeHighlighting, codeTheme } from './codeTheme';
import { codeVariables, type VariableHint } from './codeVariables';

export type CodeLanguage = 'json' | 'xml' | 'yaml' | 'javascript' | 'text';
const LANGUAGES: Record<CodeLanguage, () => Extension> = {
  json,
  xml,
  yaml,
  javascript,
  text: () => [],
};
const NO_VARIABLES: VariableHint[] = [];
const NO_EXTENSIONS: Extension[] = [];

type Props = {
  value: string;
  label: string;
  language: CodeLanguage;
  readOnly?: boolean;
  onChange?: (value: string) => void;
  editorRef?: Ref<ReactCodeMirrorRef>;
  /** Offered after "{{". */
  variables?: VariableHint[];
  /** Has to keep its identity between renders. */
  extensions?: Extension[];
};

export default function CodeEditor(props: Props) {
  const { value, label, language, readOnly = false, onChange, editorRef } = props;
  const { variables = NO_VARIABLES, extensions: extra = NO_EXTENSIONS } = props;
  const { mode, systemMode } = useColorScheme();
  const appLanguage = currentLanguage();
  const dark = (mode === 'system' ? systemMode : mode) === 'dark';
  const extensions = useMemo(
    () => [
      codeTheme,
      codeHighlighting,
      EditorView.darkTheme.of(dark),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': label, lang: 'en' }),
      EditorState.phrases.of(appLanguage === 'ru' ? russianPhrases : {}),
      search({ top: true }),
      LANGUAGES[language](),
      codeVariables(variables),
      readOnly ? [] : codeLint(language),
      extra,
    ],
    [label, language, appLanguage, dark, variables, extra, readOnly],
  );
  return (
    <CodeMirror
      ref={editorRef}
      value={value}
      height="100%"
      style={{ height: '100%' }}
      theme="none"
      readOnly={readOnly}
      // Tab has to leave the editor, otherwise the keyboard gets stuck in it.
      indentWithTab={false}
      extensions={extensions}
      onChange={onChange}
    />
  );
}
