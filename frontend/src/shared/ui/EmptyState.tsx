import type { ReactNode } from 'react';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

type Props = { title: string; text?: string; children?: ReactNode };

export default function EmptyState({ title, text, children }: Props) {
  return (
    <Stack sx={{ py: 3, gap: 1.5, alignItems: 'flex-start', maxWidth: 520 }}>
      <Typography component="h2" variant="h6">
        {title}
      </Typography>
      {text && <Typography sx={{ color: 'text.secondary' }}>{text}</Typography>}
      {children}
    </Stack>
  );
}
