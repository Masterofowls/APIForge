import { useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useCreateEnvironmentMutation, useUpdateEnvironmentMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import { environmentSelected } from '../requests/workspaceSlice';
import { useProject } from '../workspace/useProject';
import { useEnvironment } from './useEnvironment';

const NEW_ENVIRONMENT = 'new';

type Props = { name: string; onClose: () => void };

export default function CreateVariableDialog({ name, onClose }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { environments, selected } = useEnvironment();
  const [createEnvironment] = useCreateEnvironmentMutation();
  const [updateEnvironment] = useUpdateEnvironmentMutation();
  const [target, setTarget] = useState(selected?.id ?? environments[0]?.id ?? NEW_ENVIRONMENT);
  const [value, setValue] = useState('');
  const [secret, setSecret] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const environment =
        environments.find((item) => item.id === target) ??
        (await createEnvironment({
          project_id: project.id,
          name: t('environments.default_name'),
        }).unwrap());
      setTarget(environment.id);
      const kept = environment.variables.filter((item) => item.enabled || item.key !== name);
      await updateEnvironment({
        id: environment.id,
        name: environment.name,
        variables: [
          ...kept.map(({ id, key, value: saved, secret: hidden, enabled }) => ({
            id,
            key,
            value: saved,
            secret: hidden,
            enabled,
          })),
          { key: name, value, secret, enabled: true },
        ],
      }).unwrap();
      dispatch(environmentSelected({ projectId: project.id, environmentId: environment.id }));
      onClose();
    } catch (failure) {
      setError(errorText(t, failure));
      setPending(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{t('environments.create_variable', { name })}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <TextField
            autoFocus
            margin="dense"
            label={t('requests.value')}
            type={secret ? 'password' : 'text'}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            slotProps={{ htmlInput: { autoComplete: 'new-password', spellCheck: false } }}
          />
          <TextField
            select
            label={t('environments.label')}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            {environments.map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.name}
              </MenuItem>
            ))}
            {!environments.some((item) => item.id === target) && target !== NEW_ENVIRONMENT && (
              <MenuItem value={target}>{t('environments.default_name')}</MenuItem>
            )}
            <MenuItem value={NEW_ENVIRONMENT}>{t('environments.new')}</MenuItem>
          </TextField>
          <FormControlLabel
            label={t('environments.secret')}
            control={
              <Switch checked={secret} onChange={(event) => setSecret(event.target.checked)} />
            }
          />
          {error && (
            <FormHelperText error role="alert">
              {error}
            </FormHelperText>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={pending}>
            {t('common.create')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
