import { useRef, type ComponentType, type HTMLAttributes, type Ref } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { HistoryIcon } from '../../shared/icons/history';
import { LayoutGridIcon } from '../../shared/icons/layout-grid';
import { PlayIcon } from '../../shared/icons/play';
import { SendIcon } from '../../shared/icons/send';
import { SlidersHorizontalIcon } from '../../shared/icons/sliders-horizontal';
import { DURATION } from '../../shared/ui/motion';
import { useSlidingIndicator } from '../../shared/ui/useSlidingIndicator';
import ActivityActions from './ActivityActions';

export type IconHandle = { startAnimation: () => void; stopAnimation: () => void };
export type AnimatedIcon = ComponentType<
  HTMLAttributes<HTMLDivElement> & { size?: number; ref?: Ref<IconHandle> }
>;

const ITEMS: { key: string; to: string; Icon: AnimatedIcon }[] = [
  { key: 'dashboard', to: '/', Icon: LayoutGridIcon },
  { key: 'requests', to: '/requests', Icon: SendIcon },
  { key: 'environments', to: '/environments', Icon: SlidersHorizontalIcon },
  { key: 'runs', to: '/runs', Icon: PlayIcon },
  { key: 'history', to: '/history', Icon: HistoryIcon },
];

type ItemProps = { to: string; Icon: AnimatedIcon; label: string; active: boolean };

function Item({ to, Icon, label, active }: ItemProps) {
  const icon = useRef<IconHandle>(null);
  const start = () => icon.current?.startAnimation();
  const stop = () => icon.current?.stopAnimation();
  return (
    <ButtonBase
      component={Link}
      to={to}
      viewTransition
      aria-current={active ? 'page' : undefined}
      onMouseEnter={start}
      onMouseLeave={stop}
      onFocus={start}
      onBlur={stop}
      sx={{
        width: '100%',
        height: 56,
        flexDirection: 'column',
        justifyContent: 'center',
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
      <Icon ref={icon} size={22} aria-hidden style={{ display: 'flex' }} />
      <Box component="span" sx={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {label}
      </Box>
    </ButtonBase>
  );
}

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
    <Stack
      component="nav"
      ref={containerRef}
      aria-label={t('nav.main')}
      sx={{
        position: 'relative',
        flexDirection: { xs: 'row', md: 'column' },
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
          flexGrow: 1,
          listStyle: 'none',
          display: 'flex',
          flexDirection: { xs: 'row', md: 'column' },
          gap: { xs: 0, md: 0.5 },
        }}
      >
        {ITEMS.map((item) => {
          const active = item.key === activeKey;
          return (
            <Box
              component="li"
              key={item.key}
              data-active={active || undefined}
              sx={{ position: 'relative', flex: { xs: '1 1 0', md: 'none' }, minWidth: 0 }}
            >
              <Item to={item.to} Icon={item.Icon} active={active} label={t(`nav.${item.key}`)} />
            </Box>
          );
        })}
      </Box>
      <ActivityActions />
    </Stack>
  );
}
