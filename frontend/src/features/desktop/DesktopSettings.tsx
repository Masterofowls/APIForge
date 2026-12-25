import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import { useTranslation } from 'react-i18next';
import type { DesktopBridge, NewVersion } from '../../shared/desktop/bridge';
import { useDesktopState } from '../../shared/desktop/useDesktopState';
import { useNotify } from '../../shared/ui/useNotify';

type Props = { desktop: DesktopBridge; found: NewVersion | null; onUpdates: () => void };

/** Settings that exist only in the desktop program. */
export default function DesktopSettings({ desktop, found, onUpdates }: Props) {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const state = useDesktopState();
  if (!state) return null;

  function change(action: Promise<void>) {
    action.catch((error: unknown) => {
      console.error('[desktop] the setting was not saved', error);
      notify(t('desktop.setting_failed'), 'error');
    });
  }

  const toggle = (label: string, checked: boolean, save: (value: boolean) => Promise<void>) => (
    <FormControlLabel
      label={label}
      control={<Switch checked={checked} onChange={(_, value) => change(save(value))} />}
    />
  );

  return (
    <>
      {state.hasTray &&
        toggle(t('desktop.close_to_tray'), state.settings.closeToTray, (closeToTray) =>
          desktop.saveSettings({ closeToTray }),
        )}
      {state.autostart !== null &&
        toggle(t('desktop.autostart'), state.autostart, (value) => desktop.setAutostart(value))}
      {state.canUpdate &&
        toggle(t('desktop.check_updates'), state.settings.checkUpdates, (checkUpdates) =>
          desktop.saveSettings({ checkUpdates }),
        )}
      <Button variant="outlined" onClick={onUpdates}>
        {found ? t('updates.found', { version: found.version }) : t('updates.check')}
      </Button>
    </>
  );
}
