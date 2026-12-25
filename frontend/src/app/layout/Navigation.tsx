import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import SwapHorizRoundedIcon from '@mui/icons-material/SwapHorizRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { DURATION } from '../../shared/ui/motion';
import { useSlidingIndicator } from '../../shared/ui/useSlidingIndicator';

const ITEMS = [
  { key: 'dashboard', to: '/', Icon: DashboardRoundedIcon },
  { key: 'requests', to: '/requests', Icon: SwapHorizRoundedIcon },
  { key: 'environments', to: '/environments', Icon: TuneRoundedIcon },
  { key: 'runs', to: '/runs', Icon: PlayCircleOutlineRoundedIcon },
  { key: 'history', to: '/history', Icon: HistoryRoundedIcon },
];

/** A rail on the left; on small screens a bar at the bottom, within reach of the thumb. */
export default function Navigation() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const activeKey =
    ITEMS.find(({ to }) => (to === '/' ? pathname === '/' : pathname.startsWith(to)))?.key ?? null;
  const { containerRef, indicator } = useSlidingIndicator(activeKey, {
    bgcolor: 'background.default',
  });
  return (
    <Box
      component="nav"
      ref={containerRef}
      aria-label={t('nav.main')}
      sx={{
        position: 'relative',
        flexShrink: 0,
        width: { md: 92 },
        px: { xs: 0, md: 1 },
        pb: 'env(safe-area-inset-bottom)',
      }}
    >
      {indicator}
      <Box
        component="ul"
        sx={{
          m: 0,
          p: 0,
          listStyle: 'none',
          display: 'flex',
          flexDirection: { xs: 'row', md: 'column' },
          gap: { xs: 0, md: 0.5 },
        }}
      >
        {ITEMS.map(({ key, to, Icon }) => {
          const active = key === activeKey;
          return (
            <Box
              component="li"
              key={key}
              data-active={active || undefined}
              sx={{ position: 'relative', flex: { xs: '1 1 0', md: 'none' }, minWidth: 0 }}
            >
              <ButtonBase
                component={Link}
                to={to}
                viewTransition
                aria-current={active ? 'page' : undefined}
                sx={{
                  width: '100%',
                  height: 56,
                  flexDirection: 'column',
                  gap: 0.5,
                  borderRadius: 1,
                  fontSize: 11,
                  fontWeight: 500,
                  color: active ? 'primary.main' : 'text.secondary',
                  transition: `color ${DURATION}ms`,
                  '&:hover': {
                    color: active ? 'primary.main' : 'text.primary',
                    bgcolor: active ? undefined : 'action.hover',
                  },
                }}
              >
                <Icon sx={{ fontSize: 22 }} />
                <Box
                  component="span"
                  sx={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}
                >
                  {t(`nav.${key}`)}
                </Box>
              </ButtonBase>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
