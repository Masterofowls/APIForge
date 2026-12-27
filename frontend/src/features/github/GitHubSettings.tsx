import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useGetGitHubAccountQuery, useSignOutGitHubMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import GistBackup from './GistBackup';
import GitHubLogin from './GitHubLogin';
import SyncPanel from './SyncPanel';

/** The GitHub account: sign-in, or the profile with the backup. */
export default function GitHubSettings({ signIn = false }: { signIn?: boolean }) {
  const { t } = useTranslation();
  const account = useGetGitHubAccountQuery();
  const [signOut] = useSignOutGitHubMutation();

  if (account.isLoading) return <CircularProgress size={24} aria-label={t('github.loading')} />;
  if (account.error) {
    return (
      <Stack sx={{ gap: 1, alignItems: 'flex-start' }}>
        <Typography role="alert">{errorText(t, account.error)}</Typography>
        <Button onClick={() => void account.refetch()}>{t('common.retry')}</Button>
        <Button onClick={() => void signOut()}>{t('github.sign_out')}</Button>
      </Stack>
    );
  }
  if (!account.data?.connected) return <GitHubLogin autoStart={signIn} />;
  const { login, name, avatar } = account.data;
  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5 }}>
        <Avatar src={avatar ?? undefined} alt="" />
        <Stack sx={{ mr: 'auto', minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600 }}>{name ?? login}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {login}
          </Typography>
        </Stack>
        <Button onClick={() => void signOut()}>{t('github.sign_out')}</Button>
      </Stack>
      <SyncPanel />
      <GistBackup />
    </>
  );
}
