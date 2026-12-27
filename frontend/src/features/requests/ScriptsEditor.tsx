import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import CodeEditor from '../../shared/ui/CodeEditor';
import type { RequestSpec } from '../../shared/api/types';
import { useVariableHints } from '../environments/useVariableHints';
import { editorFrameSx } from './editorFrame';

type Scripts = RequestSpec['scripts'];
type Props = { scripts: Scripts; onChange: (scripts: Scripts) => void };

export default function ScriptsEditor({ scripts, onChange }: Props) {
  const { t } = useTranslation();
  const hints = useVariableHints();
  return (
    <Stack sx={{ gap: 1, height: '100%', minHeight: 300 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('scripts.hint')}
      </Typography>
      {(['pre', 'post'] as const).map((name) => (
        <Stack key={name} sx={{ flex: '1 1 0', minHeight: 110, gap: 0.5 }}>
          <Typography variant="subtitle2">{t(`scripts.${name}`)}</Typography>
          <Box sx={[editorFrameSx, { flexGrow: 1, minHeight: 80 }]}>
            <CodeEditor
              value={scripts[name]}
              label={t(`scripts.${name}`)}
              language="javascript"
              variables={hints}
              onChange={(text) => onChange({ ...scripts, [name]: text })}
            />
          </Box>
        </Stack>
      ))}
    </Stack>
  );
}
