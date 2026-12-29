import RadarRoundedIcon from '@mui/icons-material/RadarRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { useAutoSync } from '../../features/github/useAutoSync';
import OfflineButton from '../../features/network/OfflineButton';
import OfflineNotice from '../../features/network/OfflineNotice';
import ScanDialog from '../../features/network/ScanDialog';
import { lazy, Suspense, useState } from 'react';
import AssistantButton from '../../features/assistant/AssistantButton';
import AssistantDialog from '../../features/assistant/AssistantDialog';
import DesktopBridgeEffects from '../../features/desktop/DesktopBridgeEffects';
import EnvironmentSelect from '../../features/environments/EnvironmentSelect';
import FileDrop from '../../features/workspace/FileDrop';
import { useProject } from '../../features/workspace/useProject';
import { useDesktopState } from '../../shared/desktop/useDesktopState';
import { setOverlays, useOverlays } from '../../shared/ui/overlays';
import AppShortcuts from './AppShortcuts';
import Navigation from './Navigation';
import ProjectMenu from './ProjectMenu';
import { showWindowMenu } from './windowMenu';
import { CONTROLS_WIDTH } from './WindowControls';

const TerminalPanel = lazy(() => import('../../features/terminal/TerminalPanel'));

export default function AppLayout() {
  const { terminal, scan } = useOverlays();
  // Once opened, the shell lives on while its panel is hidden.
  const [terminalStarted, setTerminalStarted] = useState(false);
  if (terminal && !terminalStarted) setTerminalStarted(true);
  const { t } = useTranslation();
  const project = useProject();
  useAutoSync();
  const state = useDesktopState();
  const bgcolor = state?.backdrop ? 'transparent' : 'background.paper';
  return (
    <Stack sx={{ height: '100dvh', bgcolor }}>
      <Link
        href="#content"
        sx={{
          position: 'absolute',
          zIndex: 2000,
          p: 1,
          bgcolor: 'background.default',
          top: -60,
          '&:focus': { top: 0 },
        }}
      >
        {t('app.skip_to_content')}
      </Link>
      <Box
        component="header"
        // In the program with its own title bar, the free space of the header moves the window.
        data-tauri-drag-region
        onContextMenu={(event) => {
          const control = (event.target as Element).closest(
            'button:not([data-window-menu]), a, input, [role="combobox"]',
          );
          // In a browser its own menu has the reload.
          if (!window.desktop || control) return;
          event.preventDefault();
          showWindowMenu(t, undefined, Boolean(state?.customTitleBar));
        }}
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'auto auto', md: '1fr minmax(0, 420px) 1fr' },
          justifyContent: { xs: 'space-between', md: 'stretch' },
          alignItems: 'center',
          columnGap: 1,
          pl: 1,
          pr: state?.customTitleBar ? `${CONTROLS_WIDTH}px` : 1,
          height: 44,
          flexShrink: 0,
        }}
      >
        <Stack direction="row" data-tauri-drag-region sx={{ alignItems: 'center', minWidth: 0 }}>
          <Logo windowMenu={Boolean(state?.customTitleBar)} />
          <Box sx={{ minWidth: 0, maxWidth: 280 }}>
            <ProjectMenu />
          </Box>
        </Stack>
        <ButtonBase
          onClick={() => setOverlays({ palette: 'commands' })}
          sx={{
            display: { xs: 'none', md: 'flex' },
            height: 28,
            gap: 1,
            borderRadius: 1,
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'action.hover',
            color: 'text.secondary',
            fontSize: 12,
            '&:hover': { bgcolor: 'action.selected', color: 'text.primary' },
          }}
        >
          <SearchRoundedIcon sx={{ fontSize: 16 }} />
          {t('palette.title')}
          <Box component="span" sx={{ opacity: 0.7 }}>
            Ctrl+Shift+P
          </Box>
        </ButtonBase>
        <Stack
          direction="row"
          data-tauri-drag-region
          sx={{ justifyContent: 'flex-end', alignItems: 'center', gap: 0.5 }}
        >
          <IconButton
            size="small"
            aria-label={t('scan.title')}
            title={t('scan.title')}
            onClick={() => setOverlays({ scan: true })}
          >
            <RadarRoundedIcon />
          </IconButton>
          <OfflineButton />
          <AssistantButton />
          <EnvironmentSelect />
        </Stack>
      </Box>
      <Box
        sx={{
          flexGrow: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: { xs: 'column-reverse', md: 'row' },
        }}
      >
        <Navigation />
        <Stack sx={{ flexGrow: 1, minWidth: 0, minHeight: 0 }}>
          <OfflineNotice />
          <Box
            component="main"
            id="content"
            tabIndex={-1}
            sx={{
              flex: '1 1 0',
              minWidth: 0,
              minHeight: 0,
              overflow: 'auto',
              outline: 'none',
              viewTransitionName: 'page',
              px: { xs: 0.5, md: 0 },
              pr: { md: 1 },
              pb: { xs: 0.5, md: 1 },
            }}
          >
            {/* The key resets page state such as open dialogs and page numbers. */}
            <Outlet key={project.id} />
          </Box>
          {terminalStarted && window.desktop?.terminal && (
            <Suspense>
              <TerminalPanel terminal={window.desktop.terminal} open={terminal} />
            </Suspense>
          )}
        </Stack>
      </Box>
      <FileDrop />
      <AssistantDialog />
      {scan && <ScanDialog onClose={() => setOverlays({ scan: false })} />}
      <DesktopBridgeEffects />
      <AppShortcuts />
    </Stack>
  );
}

/** The mark of the program; with an own title bar it opens the menu of the window. */
function Logo({ windowMenu }: { windowMenu: boolean }) {
  const { t } = useTranslation();
  const image = <Box component="img" src="/favicon.svg" alt="" width={24} height={24} />;
  const sx = { flexShrink: 0, display: 'flex', ml: { md: 1.5 }, mr: { md: 1 }, borderRadius: 1 };
  if (!windowMenu) return <Box sx={sx}>{image}</Box>;
  return (
    <ButtonBase
      data-window-menu
      aria-label={t('window.menu')}
      sx={sx}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        showWindowMenu(t, { x: box.left, y: box.bottom });
      }}
    >
      {image}
    </ButtonBase>
  );
}
