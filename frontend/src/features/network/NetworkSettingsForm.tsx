import { useState, type FormEvent } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useEnvironment } from '../environments/useEnvironment';
import { useProject } from '../workspace/useProject';
import { useGetNetworkSettingsQuery, useSaveNetworkSettingsMutation } from '../../shared/api/api';
import type { ClientCertificate, NetworkSettings } from '../../shared/api/types';
import QueryGate from '../../shared/ui/QueryGate';
import { useNotify } from '../../shared/ui/useNotify';
import ConnectionCheck from './ConnectionCheck';

const MODES: NetworkSettings['proxy_mode'][] = ['system', 'none', 'custom'];
const FIELDS = ['host', 'cert_file', 'key_file', 'passphrase'] as const;

export default function NetworkSettingsForm() {
  const query = useGetNetworkSettingsQuery();
  return <QueryGate query={query}>{(data) => <Form stored={data} />}</QueryGate>;
}

function Form({ stored }: { stored: NetworkSettings }) {
  const { t } = useTranslation();
  const { notify, notifyError } = useNotify();
  const [settings, setSettings] = useState(stored);
  const [save, { isLoading }] = useSaveNetworkSettingsMutation();
  const [url, setUrl] = useState('');
  const projectId = useProject().id;
  const environmentId = useEnvironment().selected?.id ?? null;
  const change = (changes: Partial<NetworkSettings>) => setSettings({ ...settings, ...changes });
  const certificates = settings.client_certificates;
  const changeCertificate = (index: number, changes: Partial<ClientCertificate>) =>
    change({
      client_certificates: certificates.map((item, i) =>
        i === index ? { ...item, ...changes } : item,
      ),
    });

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      await save({
        ...settings,
        // A row that was added and left empty is not a certificate.
        client_certificates: certificates.filter((item) => item.host && item.cert_file),
      }).unwrap();
      notify(t('common.saved'));
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <Stack component="form" onSubmit={handleSubmit} sx={{ gap: 2, alignItems: 'stretch' }}>
      <TextField
        select
        size="small"
        label={t('network.proxy')}
        value={settings.proxy_mode}
        onChange={(event) =>
          change({ proxy_mode: event.target.value as NetworkSettings['proxy_mode'] })
        }
      >
        {MODES.map((mode) => (
          <MenuItem key={mode} value={mode}>
            {t(`network.proxy_${mode}`)}
          </MenuItem>
        ))}
      </TextField>
      {settings.proxy_mode === 'custom' && (
        <>
          <TextField
            size="small"
            label={t('network.proxy_url')}
            placeholder="http://user:password@proxy:3128"
            value={settings.proxy_url}
            onChange={(event) => change({ proxy_url: event.target.value })}
          />
          <TextField
            size="small"
            label={t('network.no_proxy')}
            value={settings.no_proxy}
            onChange={(event) => change({ no_proxy: event.target.value })}
          />
        </>
      )}
      <TextField
        size="small"
        label={t('network.ca_file')}
        value={settings.ca_file}
        helperText={t('network.path_hint')}
        onChange={(event) => change({ ca_file: event.target.value })}
      />
      <Typography component="h3" variant="subtitle2">
        {t('network.certificates')}
      </Typography>
      {certificates.map((certificate, index) => (
        <Stack key={index} sx={{ gap: 1 }}>
          {FIELDS.map((name) => (
            <TextField
              key={name}
              size="small"
              type={name === 'passphrase' ? 'password' : 'text'}
              label={t(`network.${name}`)}
              value={certificate[name]}
              onChange={(event) => changeCertificate(index, { [name]: event.target.value })}
            />
          ))}
          <IconButton
            aria-label={t('network.delete_certificate', { row: index + 1 })}
            sx={{ alignSelf: 'flex-end' }}
            onClick={() =>
              change({ client_certificates: certificates.filter((_, i) => i !== index) })
            }
          >
            <DeleteOutlineRoundedIcon fontSize="small" />
          </IconButton>
        </Stack>
      ))}
      <Button
        size="small"
        startIcon={<AddRoundedIcon />}
        sx={{ alignSelf: 'flex-start' }}
        onClick={() =>
          change({
            client_certificates: [
              ...certificates,
              { host: '', cert_file: '', key_file: '', passphrase: '' },
            ],
          })
        }
      >
        {t('network.add_certificate')}
      </Button>
      <Button
        type="submit"
        variant="contained"
        loading={isLoading}
        sx={{ alignSelf: 'flex-start' }}
      >
        {t('common.save')}
      </Button>
      <TextField
        size="small"
        label={t('network.check_url')}
        placeholder="https://api.example.com"
        value={url}
        onChange={(event) => setUrl(event.target.value)}
      />
      <ConnectionCheck projectId={projectId} environmentId={environmentId} url={url} />
    </Stack>
  );
}
