import { useEffect, useRef, type ChangeEvent } from 'react';
import GitHubDialog from '../../features/github/GitHubDialog';
import { useImport } from '../../features/workspace/useImport';
import { setOverlays, toggleTerminal, useOverlays } from '../../shared/ui/overlays';
import { useNotify } from '../../shared/ui/useNotify';
import CommandPalette from './CommandPalette';
import HelpDialog from './HelpDialog';
import SettingsDialog from './SettingsDialog';

/** Keys that work on every page, and the windows that they open. */
export default function AppShortcuts() {
  const { notify } = useNotify();
  const { importFiles } = useImport();
  const overlays = useOverlays();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (!event.ctrlKey && !event.metaKey && event.key !== 'F1') return;
      if (event.altKey || document.querySelector('[role="dialog"]')) return;
      if (event.key === 'F1' || (event.shiftKey && event.code === 'KeyP')) {
        setOverlays({ palette: 'commands' });
      } else if (event.code === 'KeyO') input.current?.click();
      else if (event.code === 'Comma') setOverlays({ settings: true });
      else if (event.code === 'Backquote') toggleTerminal();
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    // The same file may be chosen again.
    event.target.value = '';
    if (files.length === 0) return;
    const { text, severity } = await importFiles(files);
    notify(text, severity);
  }

  return (
    <>
      {overlays.palette && <CommandPalette key={overlays.palette} mode={overlays.palette} />}
      {overlays.settings && <SettingsDialog onClose={() => setOverlays({ settings: false })} />}
      {overlays.github && (
        <GitHubDialog
          signIn={overlays.github === 'login'}
          onClose={() => setOverlays({ github: null })}
        />
      )}
      {overlays.help && <HelpDialog section={overlays.help} />}
      <input
        id="open-file"
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="open-file"
        accept=".apiforge,.zip,.json,.yaml,.yml"
        onChange={(event) => void handleFiles(event)}
      />
    </>
  );
}
