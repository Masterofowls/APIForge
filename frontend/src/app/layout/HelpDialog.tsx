import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useDesktopState } from '../../shared/desktop/useDesktopState';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { openLink } from '../../shared/ui/openLink';
import { setOverlays, type HelpSection } from '../../shared/ui/overlays';
import CodesCatalog from './CodesCatalog';
import { HELP_SECTIONS } from './helpSections';
import { appearSx } from '../../shared/ui/motion';

const REPOSITORY = 'https://github.com/Masterofowls/APIForge';
const LINKS = [
  ['repository', REPOSITORY],
  ['releases', `${REPOSITORY}/releases`],
  ['issues', `${REPOSITORY}/issues`],
] as const;
const STEPS = ['send', 'collections', 'variables', 'checks'] as const;
const SHORTCUTS = [
  ['F1, Ctrl+Shift+P', 'commands'],
  ['Ctrl+T', 'new_request'],
  ['Ctrl+Enter', 'send'],
  ['Ctrl+S', 'save'],
  ['Ctrl+O', 'open_file'],
  ['Ctrl+,', 'settings'],
  ['Ctrl+`', 'terminal'],
] as const;
const QUESTIONS = ['data', 'account', 'localhost', 'move', 'secrets', 'import', 'updates'] as const;

export default function HelpDialog({ section }: { section: HelpSection }) {
  const { t } = useTranslation();
  const version = useDesktopState()?.version;
  const close = () => setOverlays({ help: null });
  return (
    <Dialog open fullWidth maxWidth="md" onClose={close} aria-labelledby="help-title">
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', p: 2 }}>
        <Typography id="help-title" component="h2" variant="h6">
          {t(`help.${section}`)}
        </Typography>
        <IconButton size="small" aria-label={t('common.close')} onClick={close}>
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ height: 'min(480px, 70vh)' }}>
        <Tabs
          orientation="vertical"
          value={section}
          onChange={(_, value: HelpSection) => setOverlays({ help: value })}
          aria-labelledby="help-title"
          sx={{ flexShrink: 0, width: { sm: 180 }, px: 1 }}
        >
          {HELP_SECTIONS.map((name) => (
            <Tab key={name} value={name} label={t(`help.${name}`)} />
          ))}
        </Tabs>
        <Box
          key={section}
          role="tabpanel"
          sx={{ ...appearSx, flexGrow: 1, overflowY: 'auto', px: 3, pb: 3, pt: 1 }}
        >
          {section === 'help' && (
            <Stack sx={{ gap: 2 }}>
              <Box component="ol" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 1 }}>
                {STEPS.map((step) => (
                  <Typography component="li" variant="body2" key={step}>
                    {t(`help.step_${step}`)}
                  </Typography>
                ))}
              </Box>
              <Typography component="h3" variant="subtitle2">
                {t('help.shortcuts')}
              </Typography>
              <Box
                component="dl"
                sx={{
                  m: 0,
                  display: 'grid',
                  gridTemplateColumns: 'max-content 1fr',
                  columnGap: 3,
                  rowGap: 0.75,
                  fontSize: 14,
                }}
              >
                {SHORTCUTS.map(([keys, action]) => (
                  <Box key={action} sx={{ display: 'contents' }}>
                    <Box component="dt" sx={{ fontFamily: monoFamily, fontSize: 13 }}>
                      {keys}
                    </Box>
                    <Box component="dd" sx={{ m: 0 }}>
                      {t(`help.key_${action}`)}
                    </Box>
                  </Box>
                ))}
              </Box>
            </Stack>
          )}
          {section === 'codes' && <CodesCatalog />}
          {section === 'faq' &&
            QUESTIONS.map((name) => (
              <Accordion key={name} disableGutters>
                <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}>
                  <Typography variant="subtitle2" component="span">
                    {t(`help.q_${name}`)}
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Typography variant="body2">{t(`help.a_${name}`)}</Typography>
                </AccordionDetails>
              </Accordion>
            ))}
          {section === 'about' && (
            <Stack sx={{ gap: 1.5, alignItems: 'flex-start' }}>
              <Typography variant="h5" component="h3">
                APIForge
              </Typography>
              {version && (
                <Typography sx={{ color: 'text.secondary' }}>
                  {t('help.version', { version })}
                </Typography>
              )}
              <Typography variant="body2">{t('help.description')}</Typography>
              <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1 }}>
                {LINKS.map(([name, url]) => (
                  <li key={name}>
                    <Link href={url} target="_blank" rel="noreferrer" onClick={openLink}>
                      {t(`help.${name}`)}
                    </Link>
                  </li>
                ))}
              </Box>
            </Stack>
          )}
        </Box>
      </Stack>
    </Dialog>
  );
}
