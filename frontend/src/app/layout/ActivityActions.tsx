import { useRef, useState } from 'react';
import Badge from '@mui/material/Badge';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { useFoundUpdate } from '../../features/desktop/foundUpdate';
import { SettingsIcon } from '../../shared/icons/settings';
import { TerminalIcon } from '../../shared/icons/terminal';
import { setOverlays, toggleTerminal, useOverlays } from '../../shared/ui/overlays';
import { showSystemMenu } from '../../shared/ui/systemMenu';
import AccountButton from './AccountButton';
import { HELP_SECTIONS } from './helpSections';
import type { IconHandle } from './Navigation';

/** The bottom of the rail: the terminal and the gear with its menu, as in code editors. */
export default function ActivityActions() {
  const { t } = useTranslation();
  const found = useFoundUpdate();
  const { terminal } = useOverlays();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const gear = useRef<IconHandle>(null);
  const prompt = useRef<IconHandle>(null);
  const actions = [
    { label: t('palette.title'), onSelect: () => setOverlays({ palette: 'commands' }) },
    { label: t('app.settings'), onSelect: () => setOverlays({ settings: true }) },
    { label: t('palette.color_theme'), onSelect: () => setOverlays({ palette: 'themes' }) },
    ...HELP_SECTIONS.map((name) => ({
      label: t(`help.${name}`),
      onSelect: () => setOverlays({ help: name }),
    })),
  ];
  return (
    <Stack
      sx={{
        flexDirection: { xs: 'row', md: 'column' },
        alignItems: 'center',
        justifyContent: 'center',
        gap: 0.5,
        px: { xs: 0.5, md: 0 },
        pb: { md: 1 },
      }}
    >
      {window.desktop?.terminal && (
        <IconButton
          aria-label={t('terminal.title')}
          aria-pressed={terminal}
          title={t('terminal.title') + ' (Ctrl+`)'}
          color={terminal ? 'primary' : 'default'}
          onClick={toggleTerminal}
          onMouseEnter={() => prompt.current?.startAnimation()}
          onMouseLeave={() => prompt.current?.stopAnimation()}
        >
          <TerminalIcon ref={prompt} size={20} aria-hidden style={{ display: 'flex' }} />
        </IconButton>
      )}
      <AccountButton />
      <IconButton
        aria-label={t('app.manage')}
        aria-haspopup="menu"
        sx={{ width: 44, height: 44 }}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (!showSystemMenu(actions, { x: box.right, y: box.top })) {
            setAnchor(event.currentTarget);
          }
        }}
        onMouseEnter={() => gear.current?.startAnimation()}
        onMouseLeave={() => gear.current?.stopAnimation()}
      >
        <Badge variant="dot" color="primary" invisible={!found}>
          <SettingsIcon ref={gear} size={28} aria-hidden style={{ display: 'flex' }} />
        </Badge>
      </IconButton>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {actions.map((action) => (
          <MenuItem
            key={action.label}
            onClick={() => {
              setAnchor(null);
              action.onSelect();
            }}
          >
            {action.label}
          </MenuItem>
        ))}
      </Menu>
    </Stack>
  );
}
