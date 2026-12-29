import { useEffect } from 'react';
import { useGetSyncQuery, useRunSyncMutation } from '../../shared/api/api';
import { useOffline } from '../../shared/ui/offline';

const INTERVAL = 5 * 60 * 1000;

/** Syncs at the start and then from time to time, when the user turned it on. */
export function useAutoSync() {
  const auto = useGetSyncQuery().data?.auto ?? false;
  const [run] = useRunSyncMutation();
  const { offline } = useOffline();

  useEffect(() => {
    if (!auto || offline) return undefined;
    // A failure (offline, signed out) waits for the next turn; the panel shows the last success.
    const attempt = () => void run();
    attempt();
    const timer = setInterval(attempt, INTERVAL);
    return () => clearInterval(timer);
  }, [auto, offline, run]);
}
