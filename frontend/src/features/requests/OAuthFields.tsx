import { useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import {
  useCancelOAuthLoginMutation,
  useFetchOAuthTokenMutation,
  useLazyGetOAuthLoginQuery,
  useStartOAuthLoginMutation,
} from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { OAuthToken, RequestAuth } from '../../shared/api/types';
import { openExternal } from '../../shared/ui/openLink';
import { useEnvironment } from '../environments/useEnvironment';
import VariableField from '../environments/VariableField';
import { useProject } from '../workspace/useProject';

const GRANTS: RequestAuth['grant'][] = ['client_credentials', 'password', 'authorization_code'];
type TextName =
  | 'token'
  | 'refresh_token'
  | 'token_url'
  | 'auth_url'
  | 'client_id'
  | 'client_secret'
  | 'scope'
  | 'username'
  | 'password';

type Props = { auth: RequestAuth; onChange: (auth: RequestAuth) => void };

export default function OAuthFields({ auth, onChange }: Props) {
  const { t } = useTranslation();
  const project = useProject();
  const { selected } = useEnvironment();
  const [fetchToken, { isLoading }] = useFetchOAuthTokenMutation();
  const [startLogin] = useStartOAuthLoginMutation();
  const [loginStatus] = useLazyGetOAuthLoginQuery();
  const [cancelLogin] = useCancelOAuthLoginMutation();
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  // The answer arrives later, when the fields may have changed again.
  const latest = useRef({ auth, onChange });
  useEffect(() => {
    latest.current = { auth, onChange };
  });
  const byBrowser = auth.grant === 'authorization_code';

  const field = (name: TextName, secret = false) => (
    <VariableField
      label={t(name === 'username' || name === 'password' ? `requests.${name}` : `oauth.${name}`)}
      type={secret ? 'password' : 'text'}
      value={auth[name]}
      onChange={(value) => onChange({ ...auth, [name]: value })}
    />
  );
  const args = () => ({
    project_id: project.id,
    environment_id: selected?.id ?? null,
    auth,
  });

  function accept(token: OAuthToken) {
    latest.current.onChange({
      ...latest.current.auth,
      token: token.access_token,
      refresh_token: token.refresh_token,
    });
    setMessage({ text: t('oauth.received'), failed: false });
  }
  const fail = (reason: string) =>
    setMessage({ text: t('oauth.failed', { reason }), failed: true });

  async function handleToken() {
    setMessage(null);
    try {
      accept(await fetchToken(args()).unwrap());
    } catch (error) {
      setMessage({ text: errorText(t, error), failed: true });
    }
  }

  async function handleSignIn() {
    setMessage(null);
    try {
      const { url } = await startLogin(args()).unwrap();
      openExternal(url);
      setWaiting(true);
    } catch (error) {
      setMessage({ text: errorText(t, error), failed: true });
    }
  }

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      void (async () => {
        const { data } = await loginStatus();
        if (!data || data.state === 'pending') return;
        clearInterval(timer);
        setWaiting(false);
        if (data.token) accept(data.token);
        else fail(data.error);
      })();
    }, 1000);
    return () => clearInterval(timer);
  });

  return (
    <Stack sx={{ gap: 2 }}>
      <TextField
        select
        size="small"
        label={t('oauth.grant')}
        value={auth.grant}
        onChange={(event) =>
          onChange({ ...auth, grant: event.target.value as RequestAuth['grant'] })
        }
      >
        {GRANTS.map((grant) => (
          <MenuItem key={grant} value={grant}>
            {t(`oauth.grant_${grant}`)}
          </MenuItem>
        ))}
      </TextField>
      {byBrowser && field('auth_url')}
      {field('token_url')}
      {field('client_id')}
      {field('client_secret', true)}
      {field('scope')}
      {auth.grant === 'password' && (
        <>
          {field('username')}
          {field('password', true)}
        </>
      )}
      {byBrowser && (
        <TextField
          size="small"
          type="number"
          label={t('oauth.redirect_port')}
          value={auth.redirect_port}
          helperText={t('oauth.redirect_hint', {
            uri: `http://127.0.0.1:${auth.redirect_port}/callback`,
          })}
          onChange={(event) =>
            onChange({ ...auth, redirect_port: Number(event.target.value) || 8765 })
          }
        />
      )}
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        {waiting ? (
          <Button
            variant="outlined"
            color="error"
            onClick={() => {
              setWaiting(false);
              void cancelLogin();
            }}
          >
            {t('oauth.cancel')}
          </Button>
        ) : (
          <Button
            variant="outlined"
            loading={isLoading}
            disabled={!auth.token_url.trim()}
            onClick={() => void (byBrowser ? handleSignIn() : handleToken())}
          >
            {t(byBrowser ? 'oauth.sign_in' : 'oauth.get')}
          </Button>
        )}
        <Typography
          role="status"
          variant="body2"
          sx={{ color: message?.failed ? 'error.main' : 'text.secondary' }}
        >
          {waiting ? t('oauth.waiting') : message?.text}
        </Typography>
      </Stack>
      {field('token', true)}
      {field('refresh_token', true)}
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('oauth.auto_hint')}
      </Typography>
    </Stack>
  );
}
