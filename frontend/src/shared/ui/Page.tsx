import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { panelSx } from './panel';

type Props = { title: string; actions?: ReactNode; children: ReactNode };

export default function Page({ title, actions, children }: Props) {
  return (
    <Box sx={[panelSx, { minHeight: '100%', px: { xs: 2, md: 3 }, py: 2.5 }]}>
      <Stack
        direction="row"
        sx={{ mb: 2.5, gap: 1.5, flexWrap: 'wrap', alignItems: 'center', minHeight: 40 }}
      >
        <Typography component="h1" variant="h5" sx={{ mr: 'auto' }}>
          {title}
        </Typography>
        {actions}
      </Stack>
      {children}
    </Box>
  );
}
