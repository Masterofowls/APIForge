import type { ReactNode } from 'react';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import IconButton from '@mui/material/IconButton';
import { useTranslation } from 'react-i18next';
import type { KeyValue } from '../../shared/api/types';
import { monoFamily } from '../../shared/theme/themePrimitives';
import SuggestInput from '../environments/SuggestInput';

type Props<T extends KeyValue> = {
  label: string;
  rows: T[];
  createRow: () => T;
  onChange: (rows: T[]) => void;
  keyOptions?: readonly string[];
  renderValue?: (row: T, index: number, update: (changes: Partial<T>) => void) => ReactNode;
};

export const cellInputSx = {
  width: '100%',
  px: 1.25,
  minHeight: 36,
  fontFamily: monoFamily,
  fontSize: 13,
  '&.Mui-focused': { boxShadow: 'inset 0 0 0 2px var(--template-palette-primary-main)' },
};

/** Always shows one blank row; typing in it adds a real one. */
export default function KeyValueTable<T extends KeyValue>(props: Props<T>) {
  const { label, rows, createRow, onChange, keyOptions, renderValue } = props;
  const { t } = useTranslation();

  function update(index: number, changes: Partial<T>) {
    onChange(
      index === rows.length
        ? [...rows, { ...createRow(), ...changes }]
        : rows.map((row, position) => (position === index ? { ...row, ...changes } : row)),
    );
  }

  return (
    <Box
      component="table"
      aria-label={label}
      sx={{
        width: '100%',
        borderCollapse: 'collapse',
        tableLayout: 'fixed',
        '& td, & th': { borderBottom: '1px solid', borderColor: 'divider', p: 0 },
        '& th': {
          textAlign: 'left',
          px: 1.25,
          py: 0.75,
          fontWeight: 500,
          fontSize: 13,
          color: 'text.secondary',
        },
      }}
    >
      <thead>
        <tr>
          <Box component="th" scope="col" aria-label={t('common.enabled')} sx={{ width: 40 }} />
          <Box component="th" scope="col" sx={{ width: '36%' }}>
            {t('requests.key')}
          </Box>
          <th scope="col">{t('requests.value')}</th>
          <Box component="th" scope="col" aria-label={t('common.delete')} sx={{ width: 40 }} />
        </tr>
      </thead>
      <tbody>
        {[...rows, createRow()].map((row, index) => {
          const blank = index === rows.length;
          const number = index + 1;
          return (
            // Rows have no identity of their own; inputs are controlled, so the index is enough.
            <Box component="tr" key={index} sx={{ opacity: row.enabled ? 1 : 0.55 }}>
              <Box component="td" sx={{ textAlign: 'center' }}>
                {!blank && (
                  <Checkbox
                    size="small"
                    checked={row.enabled}
                    onChange={(event) =>
                      update(index, { enabled: event.target.checked } as Partial<T>)
                    }
                    slotProps={{
                      input: { 'aria-label': t('requests.row_enabled', { row: number }) },
                    }}
                  />
                )}
              </Box>
              <td>
                <SuggestInput
                  label={t('requests.row_key', { row: number })}
                  value={row.key}
                  placeholder={blank ? t('requests.key') : undefined}
                  onChange={(key) => update(index, { key } as Partial<T>)}
                  options={keyOptions}
                  sx={{ ...cellInputSx, color: 'primary.main' }}
                />
              </td>
              <td>
                {renderValue && !blank ? (
                  renderValue(row, index, (changes) => update(index, changes))
                ) : (
                  <SuggestInput
                    label={t('requests.row_value', { row: number })}
                    value={row.value}
                    placeholder={blank ? t('requests.value') : undefined}
                    onChange={(value) => update(index, { value } as Partial<T>)}
                    sx={cellInputSx}
                  />
                )}
              </td>
              <Box component="td" sx={{ textAlign: 'center' }}>
                {!blank && (
                  <IconButton
                    size="small"
                    aria-label={t('requests.row_delete', { row: number })}
                    onClick={() => onChange(rows.filter((_, position) => position !== index))}
                    sx={{ width: 30, height: 30 }}
                  >
                    <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                )}
              </Box>
            </Box>
          );
        })}
      </tbody>
    </Box>
  );
}
