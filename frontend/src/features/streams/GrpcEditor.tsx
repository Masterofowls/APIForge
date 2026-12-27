import { useState } from 'react';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useGrpcMethodsMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { GrpcMethod, RequestSpec } from '../../shared/api/types';
import { useEnvironment } from '../environments/useEnvironment';
import FilePicker from '../requests/FilePicker';
import type { RequestTab } from '../requests/workspaceSlice';
import { catalogKey, grpcCatalog } from './protocol';

type Props = { tab: RequestTab; onChange: (changes: Partial<RequestSpec>) => void };

const kind = (method: GrpcMethod) =>
  method.client_streaming
    ? method.server_streaming
      ? 'bidi'
      : 'client'
    : method.server_streaming
      ? 'server'
      : 'unary';

export default function GrpcEditor({ tab, onChange }: Props) {
  const { t } = useTranslation();
  const { selected } = useEnvironment();
  const { draft } = tab;
  const [load, { isLoading }] = useGrpcMethodsMutation();
  const [error, setError] = useState<string | null>(null);
  const key = catalogKey(tab.projectId, draft.url);
  const methods = grpcCatalog.get(key) ?? [];
  const chosen = methods.find((item) => item.name === draft.grpc.method);

  async function handleLoad() {
    setError(null);
    try {
      const found = await load({
        project_id: tab.projectId,
        environment_id: selected?.id ?? null,
        collection_id: tab.collectionId,
        spec: draft,
      }).unwrap();
      grpcCatalog.set(key, found);
      if (found.length && !found.some((item) => item.name === draft.grpc.method)) {
        pick(found[0]);
      }
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  function pick(method: GrpcMethod) {
    const changes: Partial<RequestSpec> = { grpc: { ...draft.grpc, method: method.name } };
    // An empty message gets the shape the method expects.
    if (!draft.body.text.trim()) {
      changes.body = { ...draft.body, mode: 'json', text: method.example };
    }
    onChange(changes);
  }

  return (
    <Stack sx={{ gap: 1.5, alignItems: 'flex-start', maxWidth: 620 }}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button
          variant="outlined"
          size="small"
          loading={isLoading}
          disabled={!draft.url.trim()}
          onClick={() => void handleLoad()}
        >
          {t('grpc.load')}
        </Button>
        {draft.grpc.protos.map((proto) => (
          <Chip
            key={proto.file_id}
            label={proto.file_name}
            onDelete={() =>
              onChange({
                grpc: {
                  ...draft.grpc,
                  protos: draft.grpc.protos.filter((item) => item.file_id !== proto.file_id),
                },
              })
            }
          />
        ))}
        <FilePicker
          fileName={null}
          onPick={(file) =>
            onChange({ grpc: { ...draft.grpc, protos: [...draft.grpc.protos, file] } })
          }
        />
      </Stack>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('grpc.hint')}
      </Typography>
      {methods.length > 0 ? (
        <TextField
          select
          fullWidth
          size="small"
          label={t('grpc.method')}
          value={chosen?.name ?? ''}
          onChange={(event) => {
            const method = methods.find((item) => item.name === event.target.value);
            if (method) pick(method);
          }}
        >
          {methods.map((method) => (
            <MenuItem key={method.name} value={method.name}>
              {method.name} ({t(`grpc.kind_${kind(method)}`)})
            </MenuItem>
          ))}
        </TextField>
      ) : (
        <TextField
          fullWidth
          size="small"
          label={t('grpc.method')}
          placeholder="package.Service/Method"
          value={draft.grpc.method}
          onChange={(event) => onChange({ grpc: { ...draft.grpc, method: event.target.value } })}
        />
      )}
      {chosen && (
        <Button
          size="small"
          onClick={() => onChange({ body: { ...draft.body, mode: 'json', text: chosen.example } })}
        >
          {t('grpc.example')}
        </Button>
      )}
      {error && (
        <Typography role="alert" variant="body2" sx={{ color: 'error.main' }}>
          {error}
        </Typography>
      )}
    </Stack>
  );
}
