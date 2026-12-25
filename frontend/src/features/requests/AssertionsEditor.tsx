import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { Assertion, AssertionOperator, AssertionType } from '../../shared/api/types';
import { newAssertion } from './spec';

const ALL: AssertionOperator[] = [
  'equals',
  'not_equals',
  'less_than',
  'greater_than',
  'contains',
  'exists',
  'not_exists',
];
const OPERATORS: Record<AssertionType, AssertionOperator[]> = {
  status: ['equals', 'not_equals', 'less_than', 'greater_than'],
  response_time: ['less_than', 'greater_than'],
  header: ['equals', 'not_equals', 'contains', 'exists', 'not_exists'],
  json_path: ALL,
  body_text: ['contains', 'equals', 'not_equals', 'exists', 'not_exists'],
};
const TYPES = Object.keys(OPERATORS) as AssertionType[];
const needsTarget = (type: AssertionType) => type === 'header' || type === 'json_path';
const needsExpected = (operator: AssertionOperator) =>
  operator !== 'exists' && operator !== 'not_exists';

type Props = { assertions: Assertion[]; onChange: (assertions: Assertion[]) => void };

export default function AssertionsEditor({ assertions, onChange }: Props) {
  const { t } = useTranslation();

  const update = (index: number, changes: Partial<Assertion>) =>
    onChange(assertions.map((item, i) => (i === index ? { ...item, ...changes } : item)));

  function changeType(index: number, type: AssertionType) {
    const { operator } = assertions[index];
    update(index, {
      type,
      target: '',
      expected: '',
      operator: OPERATORS[type].includes(operator) ? operator : OPERATORS[type][0],
    });
  }

  return (
    <Stack sx={{ gap: 1.5, alignItems: 'flex-start' }}>
      {assertions.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('assertions.empty')}
        </Typography>
      )}
      {assertions.map((assertion, index) => (
        <Stack
          key={index}
          direction="row"
          sx={{
            width: '100%',
            gap: 1,
            flexWrap: 'wrap',
            alignItems: 'center',
            opacity: assertion.enabled ? 1 : 0.55,
          }}
        >
          <Checkbox
            size="small"
            checked={assertion.enabled}
            onChange={(event) => update(index, { enabled: event.target.checked })}
            slotProps={{ input: { 'aria-label': t('assertions.enable', { row: index + 1 }) } }}
          />
          <TextField
            select
            size="small"
            value={assertion.type}
            onChange={(event) => changeType(index, event.target.value as AssertionType)}
            slotProps={{ htmlInput: { 'aria-label': t('assertions.type') } }}
            sx={{ width: 180 }}
          >
            {TYPES.map((type) => (
              <MenuItem key={type} value={type}>
                {t(`assertions.type_${type}`)}
              </MenuItem>
            ))}
          </TextField>
          {needsTarget(assertion.type) && (
            <TextField
              size="small"
              value={assertion.target}
              placeholder={t(`assertions.target_${assertion.type}`)}
              onChange={(event) => update(index, { target: event.target.value })}
              slotProps={{ htmlInput: { 'aria-label': t('assertions.target'), spellCheck: false } }}
              sx={{ flex: '1 1 160px' }}
            />
          )}
          <TextField
            select
            size="small"
            value={assertion.operator}
            onChange={(event) =>
              update(index, { operator: event.target.value as AssertionOperator })
            }
            slotProps={{ htmlInput: { 'aria-label': t('assertions.operator') } }}
            sx={{ width: 140 }}
          >
            {OPERATORS[assertion.type].map((operator) => (
              <MenuItem key={operator} value={operator}>
                {t(`assertions.operator_${operator}`)}
              </MenuItem>
            ))}
          </TextField>
          {needsExpected(assertion.operator) && (
            <TextField
              size="small"
              value={assertion.expected}
              onChange={(event) => update(index, { expected: event.target.value })}
              slotProps={{
                htmlInput: { 'aria-label': t('assertions.expected'), spellCheck: false },
              }}
              sx={{ flex: '1 1 160px' }}
            />
          )}
          <Box sx={{ ml: 'auto' }}>
            <IconButton
              size="small"
              aria-label={t('assertions.delete', { row: index + 1 })}
              onClick={() => onChange(assertions.filter((_, i) => i !== index))}
            >
              <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Box>
        </Stack>
      ))}
      <Button
        size="small"
        variant="outlined"
        startIcon={<AddRoundedIcon />}
        onClick={() => onChange([...assertions, newAssertion()])}
      >
        {t('assertions.add')}
      </Button>
    </Stack>
  );
}
