import { useRef, useState, type KeyboardEvent } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import InputBase from '@mui/material/InputBase';
import { useColorScheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useProject } from '../../features/workspace/useProject';
import { draftCreated } from '../../features/requests/workspaceSlice';
import { LANGUAGES, currentLanguage, selectLanguage, type Language } from '../../shared/i18n';
import { setThemeChoice, useThemeChoice } from '../../shared/theme/themeChoice';
import { findTheme, THEMES } from '../../shared/theme/themes';
import { setOverlays, toggleTerminal } from '../../shared/ui/overlays';
import { HELP_SECTIONS } from './helpSections';
import { useAppDispatch } from '../store';

type Command = { id: string; label: string; keys?: string; run: () => void };

const PAGES = [
  ['dashboard', '/'],
  ['requests', '/requests'],
  ['environments', '/environments'],
  ['runs', '/runs'],
  ['history', '/history'],
];

/** Every action of the program by its name. The theme list previews while you move. */
export default function CommandPalette({ mode }: { mode: 'commands' | 'themes' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const project = useProject();
  const theme = useThemeChoice();
  const { setMode } = useColorScheme();
  const before = useRef(theme.id);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(() =>
    mode === 'themes'
      ? Math.max(
          0,
          THEMES.findIndex((item) => item.id === theme.id),
        )
      : 0,
  );

  const go = (to: string) => void navigate(to, { viewTransition: true });

  const commands: Command[] =
    mode === 'themes'
      ? THEMES.map((item) => ({ id: item.id, label: item.name, run: () => {} }))
      : [
          ...PAGES.map(([key, to]) => ({
            id: key,
            label: `${t('palette.go_to')}: ${t(`nav.${key}`)}`,
            run: () => go(to),
          })),
          {
            id: 'new-request',
            label: t('collections.new_request'),
            keys: 'Ctrl+T',
            run: () => {
              dispatch(draftCreated(project.id));
              go('/requests');
            },
          },
          {
            id: 'open-file',
            label: t('palette.open_file'),
            keys: 'Ctrl+O',
            run: () => document.getElementById('open-file')?.click(),
          },
          {
            id: 'settings',
            label: t('app.settings'),
            keys: 'Ctrl+,',
            run: () => setOverlays({ settings: true }),
          },
          { id: 'scan', label: t('scan.title'), run: () => setOverlays({ scan: true }) },
          {
            id: 'theme',
            label: t('palette.color_theme'),
            run: () => setOverlays({ palette: 'themes' }),
          },
          ...HELP_SECTIONS.map((name) => ({
            id: name,
            label: t(`help.${name}`),
            run: () => setOverlays({ help: name }),
          })),
          ...Object.entries(LANGUAGES)
            .filter(([code]) => code !== currentLanguage())
            .map(([code, name]) => ({
              id: code,
              label: `${t('app.language')}: ${name}`,
              run: () => void selectLanguage(code as Language),
            })),
          ...(window.desktop?.terminal
            ? [{ id: 'terminal', label: t('terminal.title'), keys: 'Ctrl+`', run: toggleTerminal }]
            : []),
        ];

  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = commands.filter((command) =>
    words.every((word) => command.label.toLocaleLowerCase().includes(word)),
  );
  const current = found[Math.min(picked, found.length - 1)];

  function preview(command: Command | undefined) {
    if (mode !== 'themes' || !command) return;
    setThemeChoice(command.id);
    setMode(findTheme(command.id)?.mode ?? 'system');
  }

  function close() {
    if (mode === 'themes' && theme.id !== before.current) theme.choose(before.current);
    setOverlays({ palette: null });
  }

  function accept(command: Command) {
    if (mode === 'themes') {
      theme.choose(command.id);
      setOverlays({ palette: null });
      return;
    }
    setOverlays({ palette: null });
    command.run();
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && current) {
      event.preventDefault();
      accept(current);
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step || found.length === 0) return;
    event.preventDefault();
    const next = (found.indexOf(current) + step + found.length) % found.length;
    setPicked(next);
    preview(found[next]);
    document.getElementById(`command-${found[next].id}`)?.scrollIntoView?.({ block: 'nearest' });
  }

  return (
    <Dialog
      open
      onClose={close}
      aria-label={t(mode === 'themes' ? 'palette.color_theme' : 'palette.title')}
      sx={{ '& .MuiDialog-container': { alignItems: 'flex-start' } }}
      slotProps={{ paper: { sx: { width: 560, maxWidth: '92vw', mt: 6, mx: 1 } } }}
    >
      <InputBase
        autoFocus
        fullWidth
        value={query}
        placeholder={t(mode === 'themes' ? 'palette.color_theme' : 'palette.placeholder')}
        onChange={(event) => {
          setQuery(event.target.value);
          setPicked(0);
        }}
        onKeyDown={handleKey}
        inputProps={{
          role: 'combobox',
          'aria-expanded': true,
          'aria-controls': 'commands',
          'aria-activedescendant': current ? `command-${current.id}` : undefined,
          'aria-label': t('palette.placeholder'),
        }}
        sx={{ px: 2, py: 1.25, borderBottom: '1px solid', borderColor: 'divider' }}
      />
      <Box id="commands" role="listbox" sx={{ maxHeight: 360, overflow: 'auto', p: 0.75 }}>
        {found.map((command) => (
          <ButtonBase
            key={command.id}
            id={`command-${command.id}`}
            role="option"
            tabIndex={-1}
            aria-selected={command === current}
            onClick={() => accept(command)}
            sx={{
              width: '100%',
              minHeight: 32,
              px: 1.25,
              gap: 2,
              borderRadius: 1,
              justifyContent: 'space-between',
              fontSize: 13,
              bgcolor: command === current ? 'action.selected' : undefined,
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <span>{command.label}</span>
            {command.keys && (
              <Box component="span" sx={{ color: 'text.secondary', fontSize: 12 }}>
                {command.keys}
              </Box>
            )}
          </ButtonBase>
        ))}
        {found.length === 0 && (
          <Box sx={{ px: 1.25, py: 1, color: 'text.secondary' }}>{t('palette.nothing')}</Box>
        )}
      </Box>
    </Dialog>
  );
}
