import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { environmentSelected } from '../requests/workspaceSlice';
import { useProject } from '../workspace/useProject';
import { useEnvironment } from './useEnvironment';

export default function EnvironmentSelect() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { environments, selected } = useEnvironment();
  return (
    <TextField
      select
      size="small"
      value={selected?.id ?? ''}
      onChange={(event) =>
        dispatch(
          environmentSelected({ projectId: project.id, environmentId: event.target.value || null }),
        )
      }
      slotProps={{
        select: { displayEmpty: true },
        htmlInput: { 'aria-label': t('environments.label') },
      }}
      sx={{
        minWidth: 0,
        width: { xs: 150, sm: 220 },
        // A flex box would cut a long name without an ellipsis.
        '& .MuiSelect-select.MuiSelect-select': { display: 'block' },
      }}
    >
      <MenuItem value="">{t('environments.none')}</MenuItem>
      {environments.map((item) => (
        <MenuItem key={item.id} value={item.id}>
          {item.name}
        </MenuItem>
      ))}
    </TextField>
  );
}
