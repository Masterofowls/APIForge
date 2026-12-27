import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { Collection, RequestAuth } from '../../shared/api/types';
import VariableField from '../environments/VariableField';
import OAuthFields from './OAuthFields';

const TYPES: RequestAuth['type'][] = ['none', 'bearer', 'basic', 'api_key', 'oauth2'];

type Props = {
  auth: RequestAuth;
  onChange: (auth: RequestAuth) => void;
  /** Given for a request: `null` while it is not in a collection. */
  collection?: Collection | null;
};

export default function AuthEditor({ auth, onChange, collection }: Props) {
  const { t } = useTranslation();
  const field = (name: 'token' | 'username' | 'password' | 'key' | 'value', label: string) => (
    <VariableField
      label={label}
      value={auth[name]}
      onChange={(value) => onChange({ ...auth, [name]: value })}
    />
  );

  function describe(): string {
    if (auth.type === 'none') return t('requests.auth_none_text');
    if (auth.type !== 'inherit') return t('requests.auth_hint');
    if (!collection) return t('requests.auth_inherit_draft');
    const { name } = collection;
    const type = collection.auth?.type ?? 'none';
    return type === 'none'
      ? t('requests.auth_inherit_none', { name })
      : t('requests.auth_inherit_text', { name, type: t(`requests.auth_${type}`) });
  }

  return (
    <Stack sx={{ gap: 2, maxWidth: 520 }}>
      <TextField
        select
        size="small"
        label={t('requests.auth_type')}
        value={auth.type}
        onChange={(event) => onChange({ ...auth, type: event.target.value as RequestAuth['type'] })}
      >
        {(collection === undefined ? TYPES : (['inherit', ...TYPES] as const)).map((type) => (
          <MenuItem key={type} value={type}>
            {t(`requests.auth_${type}`)}
          </MenuItem>
        ))}
      </TextField>
      {auth.type === 'bearer' && field('token', t('requests.token'))}
      {auth.type === 'basic' && (
        <>
          {field('username', t('requests.username'))}
          {field('password', t('requests.password'))}
        </>
      )}
      {auth.type === 'api_key' && (
        <>
          {field('key', t('requests.key'))}
          {field('value', t('requests.value'))}
          <TextField
            select
            size="small"
            label={t('requests.placement')}
            value={auth.placement}
            onChange={(event) =>
              onChange({ ...auth, placement: event.target.value as RequestAuth['placement'] })
            }
          >
            <MenuItem value="header">{t('requests.placement_header')}</MenuItem>
            <MenuItem value="query">{t('requests.placement_query')}</MenuItem>
          </TextField>
        </>
      )}
      {auth.type === 'oauth2' && <OAuthFields auth={auth} onChange={onChange} />}
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {describe()}
      </Typography>
    </Stack>
  );
}
