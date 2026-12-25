import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { usePollGitHubLoginMutation, useStartGitHubLoginMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { GitHubCode } from '../../shared/api/types';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { openLink } from '../../shared/ui/openLink';

export default function GitHubLogin({ autoStart = false }: { autoStart?: boolean }) {
  const { t } = useTranslation();
  const [start, started] = useStartGitHubLoginMutation();
  const [poll] = usePollGitHubLoginMutation();
  const [code, setCode] = useState<GitHubCode | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    function wait(seconds: number) {
      timer = setTimeout(async () => {
        try {
          const { state, interval } = await poll().unwrap();
          if (stopped || state === 'connected') return;
          if (state === 'pending') return wait(interval);
          setFailure(t(`github.${state}`));
        } catch (error) {
          if (stopped) return;
          setFailure(errorText(t, error));
        }
        setCode(null);
      }, seconds * 1000);
    }
    wait(code.interval);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [code, poll, t]);

  const signIn = useCallback(async () => {
    setFailure(null);
    try {
      setCode(await start().unwrap());
    } catch (error) {
      setFailure(errorText(t, error));
    }
  }, [start, t]);

  // Strict Mode runs effects twice, and each start would replace the code.
  const requested = useRef(false);
  useEffect(() => {
    if (!autoStart || requested.current) return;
    requested.current = true;
    void signIn();
  }, [autoStart, signIn]);

  return (
    <Stack sx={{ gap: 1.5, alignItems: 'flex-start' }}>
      {code ? (
        <>
          <Typography variant="body2">{t('github.enter_code')}</Typography>
          <Typography
            role="status"
            sx={{ fontFamily: monoFamily, fontSize: 28, letterSpacing: 4, userSelect: 'all' }}
          >
            {code.user_code}
          </Typography>
          <Button
            variant="contained"
            href={code.verification_uri}
            target="_blank"
            rel="noreferrer"
            onClick={openLink}
          >
            {t('github.open_page')}
          </Button>
          <Button onClick={() => void navigator.clipboard.writeText(code.user_code)}>
            {t('github.copy_code')}
          </Button>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('github.waiting')}
          </Typography>
        </>
      ) : (
        <>
          <Typography variant="body2">{t('github.why')}</Typography>
          <Button variant="contained" disabled={started.isLoading} onClick={() => void signIn()}>
            {t('github.sign_in')}
          </Button>
          <Link
            variant="body2"
            href="https://github.com/settings/applications"
            target="_blank"
            rel="noreferrer"
            onClick={openLink}
          >
            {t('github.access')}
          </Link>
        </>
      )}
      {failure && <Alert severity="error">{failure}</Alert>}
    </Stack>
  );
}
