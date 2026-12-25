import { useEffect, useRef, useState } from 'react';
import { useColorScheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { api, useGetRunQuery, useGetRunsQuery } from '../../shared/api/api';
import type { RunSummary as Run } from '../../shared/api/types';
import type { DesktopBridge } from '../../shared/desktop/bridge';
import { currentLanguage } from '../../shared/i18n';
import { useNotify } from '../../shared/ui/useNotify';
import { useImport } from '../workspace/useImport';
import { useProject } from '../workspace/useProject';
import { setFoundUpdate } from './foundUpdate';
import UpdateDialog from './UpdateDialog';

const POLL_INTERVAL = 600;

/** Keeps the desktop program in step with the page; shows only a found update. */
export default function DesktopBridgeEffects() {
  const desktop = window.desktop;
  return desktop ? <Effects desktop={desktop} /> : null;
}

function Effects({ desktop }: { desktop: DesktopBridge }) {
  useLook(desktop);
  useOpenedFiles(desktop);
  useRunProgress(desktop);
  const [offered, offer] = useStartupUpdate(desktop);
  return offered ? <UpdateDialog desktop={desktop} onClose={() => offer(false)} /> : null;
}

/** One check for each start of the program; a reload of the page has a new bridge. */
const checked = new WeakSet<DesktopBridge>();

function useStartupUpdate(desktop: DesktopBridge) {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    const { canUpdate, settings } = desktop.getState();
    if (!canUpdate || !settings.checkUpdates || checked.has(desktop)) return;
    checked.add(desktop);
    desktop.checkUpdate().then(
      (version) => {
        if (!version) return;
        setFoundUpdate(version);
        setOffered(true);
      },
      // Offline at start is usual: the button in the settings shows the error.
      (error: unknown) => console.warn('[updates] the check at start failed', error),
    );
  }, [desktop]);
  return [offered, setOffered] as const;
}

/** The title bar and the tray menu follow the theme and the language of the page. */
function useLook(desktop: DesktopBridge) {
  const { mode } = useColorScheme();
  // The component renders again when the language changes.
  useTranslation();
  const language = currentLanguage();
  useEffect(() => {
    desktop.saveSettings({ theme: mode ?? 'system', language }).catch((error: unknown) => {
      console.error('[desktop] the look was not saved', error);
    });
  }, [desktop, mode, language]);
}

/** Imports the files that the system asked the program to open. */
function useOpenedFiles(desktop: DesktopBridge) {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const { importFiles } = useImport();

  async function openAll() {
    const paths = await desktop.takeOpened();
    const files: File[] = [];
    for (const path of paths) {
      const name = path.split(/[\\/]/).pop() ?? path;
      try {
        const response = await fetch(desktop.fileUrl(path));
        if (!response.ok) throw new Error(`status ${response.status}`);
        files.push(new File([await response.blob()], name));
      } catch (error) {
        console.error('[desktop] the file was not read', error);
        notify(t('desktop.open_failed', { name }), 'error');
      }
    }
    if (files.length === 0) return;
    const { text, severity } = await importFiles(files);
    notify(text, severity);
  }

  const latest = useRef(openAll);
  useEffect(() => {
    latest.current = openAll;
  });

  useEffect(() => {
    const run = () => {
      latest.current().catch((error: unknown) => {
        console.error('[desktop] the files were not opened', error);
      });
    };
    run();
    return desktop.on('opened', run);
  }, [desktop]);
}

/** Tells about the end of a run when the window is not in front. */
function useRunNotification(desktop: DesktopBridge, run: Run | undefined) {
  const { t } = useTranslation();
  const watched = useRef<string | null>(null);
  useEffect(() => {
    if (!run) return;
    if (run.status === 'running') {
      watched.current = run.id;
      return;
    }
    if (watched.current !== run.id) return;
    watched.current = null;
    if (document.hasFocus() || run.status === 'cancelled') return;
    const title = t(run.status === 'passed' ? 'desktop.run_passed' : 'desktop.run_failed', {
      name: run.collection_name,
    });
    const body = t('desktop.run_summary', { passed: run.passed, total: run.total });
    desktop.notify(title, body).catch((error: unknown) => {
      console.error('[desktop] the notification was not shown', error);
    });
  }, [desktop, run, t]);
}

/** Shows the progress of a run on the icon in the taskbar. */
function useRunProgress(desktop: DesktopBridge) {
  const project = useProject();
  const newest = useGetRunsQuery({ projectId: project.id, limit: 1, offset: 0 }).data?.items[0];
  const running = newest?.status === 'running';
  const known = api.endpoints.getRun.useQueryState(newest?.id ?? '', { skip: !running });
  const run = useGetRunQuery(newest?.id ?? '', {
    skip: !running,
    // The list still says "running" after the run has ended.
    pollingInterval: !known.data || known.data.status === 'running' ? POLL_INTERVAL : 0,
  }).data;
  const percent =
    running && run?.status === 'running'
      ? Math.round((run.results.length / Math.max(run.total, 1)) * 100)
      : null;
  useRunNotification(desktop, run);
  const shown = useRef(false);
  useEffect(() => {
    if (percent === null && !shown.current) return;
    shown.current = percent !== null;
    desktop.setProgress(percent).catch((error: unknown) => {
      console.error('[desktop] the progress was not shown', error);
    });
  }, [desktop, percent]);
}
