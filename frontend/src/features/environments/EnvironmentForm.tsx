import { useState, type FormEvent } from 'react';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useRenameVariableMutation, useUpdateEnvironmentMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { Environment } from '../../shared/api/types';
import { useNotify } from '../../shared/ui/useNotify';
import { renameInText } from '../requests/spec';
import { variableRenamed } from '../requests/workspaceSlice';

type Row = {
  rowId: string;
  id?: string;
  key: string;
  value: string | null;
  secret: boolean;
  enabled: boolean;
  hasSavedSecret: boolean;
};

const VALID_NAME = /^[\p{L}\p{N}_.-]+$/u;

const toRows = (environment: Environment): Row[] =>
  environment.variables.map((item) => ({
    rowId: item.id,
    id: item.id,
    key: item.key,
    value: item.value,
    secret: item.secret,
    enabled: item.enabled,
    hasSavedSecret: item.secret && item.has_value,
  }));

const blankRow = (): Row => ({
  rowId: crypto.randomUUID(),
  key: '',
  value: '',
  secret: false,
  enabled: true,
  hasSavedSecret: false,
});

type Props = { environment: Environment; onDelete: () => void; onDuplicate: () => void };

export default function EnvironmentForm({ environment, onDelete, onDuplicate }: Props) {
  const dispatch = useAppDispatch();
  const [renameVariable] = useRenameVariableMutation();
  const [renameEverywhere, setRenameEverywhere] = useState(true);
  const { t } = useTranslation();
  const { notify } = useNotify();
  const [updateEnvironment, { isLoading }] = useUpdateEnvironmentMutation();
  const [name, setName] = useState(environment.name);
  const [rows, setRows] = useState(() => toRows(environment));
  const [error, setError] = useState<string | null>(null);

  const filled = rows.filter((row) => row.key.trim() || row.value);
  const invalid = filled.some((row) => !VALID_NAME.test(row.key.trim()));
  const dirty =
    name !== environment.name || JSON.stringify(filled) !== JSON.stringify(toRows(environment));

  const savedKeys = new Map(environment.variables.map((item) => [item.id, item.key]));
  const renamed = filled.flatMap((row) => {
    const oldKey = row.id && savedKeys.get(row.id);
    const newKey = row.key.trim();
    return oldKey && newKey && oldKey !== newKey ? [{ oldKey, newKey }] : [];
  });

  const update = (rowId: string, changes: Partial<Row>) =>
    setRows((current) =>
      current.map((row) => (row.rowId === rowId ? { ...row, ...changes } : row)),
    );

  const withNewNames = (value: string) =>
    renameEverywhere
      ? renamed.reduce((text, item) => renameInText(text, item.oldKey, item.newKey), value)
      : value;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (renameEverywhere) {
        // Before saving, because the server looks for the old name in this environment as well.
        for (const { oldKey, newKey } of renamed) {
          const names = { projectId: environment.project_id, oldKey, newKey };
          await renameVariable({
            projectId: names.projectId,
            old_key: oldKey,
            new_key: newKey,
          }).unwrap();
          dispatch(variableRenamed(names));
        }
      }
      const saved = await updateEnvironment({
        id: environment.id,
        name: name.trim(),
        variables: filled.map(({ id, key, value, secret, enabled }) => ({
          id,
          key: key.trim(),
          value: value === null ? null : withNewNames(value),
          secret,
          enabled,
        })),
      }).unwrap();
      setName(saved.name);
      setRows(toRows(saved));
      notify(t('common.saved'));
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  return (
    <Stack component="form" onSubmit={handleSubmit} sx={{ gap: 2, minWidth: 0 }}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <TextField
          required
          size="small"
          label={t('common.name')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 200 } }}
          sx={{ flex: '1 1 220px', maxWidth: 360 }}
        />
        <Button
          type="submit"
          variant="contained"
          disabled={!dirty || !name.trim() || invalid || isLoading}
        >
          {t('common.save')}
        </Button>
        <Button onClick={onDuplicate}>{t('common.duplicate')}</Button>
        <Button color="error" onClick={onDelete}>
          {t('common.delete')}
        </Button>
      </Stack>
      {renamed.length > 0 && !invalid && (
        <FormControlLabel
          label={t('environments.rename_everywhere')}
          control={
            <Checkbox
              checked={renameEverywhere}
              onChange={(event) => setRenameEverywhere(event.target.checked)}
            />
          }
        />
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {rows.length > 0 && (
        <TableContainer>
          <Table size="small" sx={{ minWidth: 620 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" aria-label={t('common.enabled')} />
                <TableCell sx={{ width: '32%' }}>{t('environments.variable')}</TableCell>
                <TableCell>{t('requests.value')}</TableCell>
                <TableCell sx={{ width: 84 }}>{t('environments.secret')}</TableCell>
                <TableCell padding="checkbox" aria-label={t('common.delete')} />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, index) => {
                const number = index + 1;
                const badName = row.key.trim() !== '' && !VALID_NAME.test(row.key.trim());
                return (
                  <TableRow key={row.rowId}>
                    <TableCell padding="checkbox">
                      <Checkbox
                        size="small"
                        checked={row.enabled}
                        onChange={(event) => update(row.rowId, { enabled: event.target.checked })}
                        slotProps={{
                          input: { 'aria-label': t('requests.row_enabled', { row: number }) },
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <TextField
                        fullWidth
                        size="small"
                        value={row.key}
                        error={badName}
                        helperText={badName ? t('environments.invalid_name') : undefined}
                        onChange={(event) => update(row.rowId, { key: event.target.value })}
                        slotProps={{
                          htmlInput: {
                            'aria-label': t('requests.row_key', { row: number }),
                            spellCheck: false,
                          },
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <TextField
                        fullWidth
                        size="small"
                        type={row.secret ? 'password' : 'text'}
                        value={row.value ?? ''}
                        placeholder={
                          row.value === null && row.hasSavedSecret
                            ? t('environments.secret_saved')
                            : undefined
                        }
                        onChange={(event) => update(row.rowId, { value: event.target.value })}
                        slotProps={{
                          htmlInput: {
                            'aria-label': t('requests.row_value', { row: number }),
                            autoComplete: 'new-password',
                            spellCheck: false,
                          },
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Checkbox
                        size="small"
                        checked={row.secret}
                        onChange={(event) => update(row.rowId, { secret: event.target.checked })}
                        slotProps={{
                          input: { 'aria-label': t('environments.row_secret', { row: number }) },
                        }}
                      />
                    </TableCell>
                    <TableCell padding="checkbox">
                      <IconButton
                        size="small"
                        aria-label={t('requests.row_delete', { row: number })}
                        onClick={() =>
                          setRows((current) => current.filter((item) => item.rowId !== row.rowId))
                        }
                      >
                        <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Button
        variant="outlined"
        size="small"
        onClick={() => setRows((current) => [...current, blankRow()])}
        sx={{ alignSelf: 'flex-start' }}
      >
        {t('environments.add_variable')}
      </Button>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('environments.secret_hint')}
      </Typography>
    </Stack>
  );
}
