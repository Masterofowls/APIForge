import { useEffect, useState } from 'react';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import CropSquareRoundedIcon from '@mui/icons-material/CropSquareRounded';
import FilterNoneRoundedIcon from '@mui/icons-material/FilterNoneRounded';
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useTranslation } from 'react-i18next';
import { useDesktopState } from '../../shared/desktop/useDesktopState';
import { windowAction } from './windowMenu';

const BUTTONS = [
  { action: 'minimize', label: 'window.minimize', Icon: RemoveRoundedIcon },
  { action: 'toggle_maximize', label: 'window.maximize', Icon: CropSquareRoundedIcon },
  { action: 'close', label: 'common.close', Icon: CloseRoundedIcon },
] as const;

const WIDTH = 46;
export const CONTROLS_WIDTH = WIDTH * BUTTONS.length;

/** The title bar of the program: window buttons, above every screen and dialog. */
export default function WindowControls() {
  const { t } = useTranslation();
  const custom = Boolean(useDesktopState()?.customTitleBar);
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!custom) return;
    const check = () =>
      void windowAction('is_maximized').then((value) => setMaximized(value === true));
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [custom]);
  if (!custom) return null;
  return (
    <>
      {/* The screens without a header still have to be movable. */}
      <Box
        data-tauri-drag-region
        sx={{ position: 'fixed', top: 0, left: 0, right: CONTROLS_WIDTH, height: 6, zIndex: 2001 }}
      />
      <Box sx={{ position: 'fixed', top: 0, right: 0, display: 'flex', zIndex: 2001 }}>
        {BUTTONS.map(({ action, label, Icon }) => (
          <ButtonBase
            key={action}
            aria-label={t(maximized && action === 'toggle_maximize' ? 'window.restore' : label)}
            onClick={() => void windowAction(action)}
            sx={{
              width: WIDTH,
              height: 44,
              '&:hover':
                action === 'close'
                  ? { bgcolor: '#c42b1c', color: '#fff' }
                  : { bgcolor: 'action.hover' },
            }}
          >
            {maximized && action === 'toggle_maximize' ? (
              <FilterNoneRoundedIcon sx={{ fontSize: 14 }} />
            ) : (
              <Icon sx={{ fontSize: 16 }} />
            )}
          </ButtonBase>
        ))}
      </Box>
    </>
  );
}
