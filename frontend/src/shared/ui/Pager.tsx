import TablePagination from '@mui/material/TablePagination';
import { useTranslation } from 'react-i18next';

export const PAGE_SIZE = 50;

type Props = { page: number; total: number; onChange: (page: number) => void };

export default function Pager({ page, total, onChange }: Props) {
  const { t } = useTranslation();
  if (total <= PAGE_SIZE) return null;
  return (
    <TablePagination
      component="div"
      count={total}
      page={Math.min(page, Math.ceil(total / PAGE_SIZE) - 1)}
      rowsPerPage={PAGE_SIZE}
      rowsPerPageOptions={[PAGE_SIZE]}
      onPageChange={(_event, value) => onChange(value)}
      labelRowsPerPage={t('history.rows_per_page')}
      labelDisplayedRows={({ from, to, count }) => t('history.range', { from, to, count })}
    />
  );
}
