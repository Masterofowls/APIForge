import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import EnvironmentSelect from '../../features/environments/EnvironmentSelect';
import FileDrop from '../../features/workspace/FileDrop';
import { useProject } from '../../features/workspace/useProject';
import Navigation from './Navigation';
import ProjectMenu from './ProjectMenu';
import SettingsMenu from './SettingsMenu';

export default function AppLayout() {
  const { t } = useTranslation();
  const project = useProject();
  return (
    <Stack sx={{ height: '100dvh', bgcolor: 'background.paper' }}>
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
      <Stack
        component="header"
        direction="row"
        sx={{ alignItems: 'center', gap: 1, px: 1, height: 52, flexShrink: 0 }}
      >
        <Box
          component="img"
          src="/favicon.svg"
          alt=""
          width={32}
          height={32}
          sx={{ flexShrink: 0, ml: { md: 1.5 }, mr: { md: 1 } }}
        />
        <Box sx={{ mr: 'auto', minWidth: 0, maxWidth: 280 }}>
          <ProjectMenu />
        </Box>
        <EnvironmentSelect />
        <SettingsMenu />
      </Stack>
      <Box
        sx={{
          flexGrow: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: { xs: 'column-reverse', md: 'row' },
        }}
      >
        <Navigation />
        <Box
          component="main"
          id="content"
          tabIndex={-1}
          sx={{
            flexGrow: 1,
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
      </Box>
      <FileDrop />
    </Stack>
  );
}
