import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { lateSx } from './motion';

export type SkeletonShape = 'rows' | 'cards' | 'split' | 'window';

const block = (height: number | string, width: number | string = '100%') => (
  <Skeleton variant="rounded" height={height} width={width} />
);

function Rows({ count }: { count: number }) {
  return (
    <Stack sx={{ gap: 1 }}>
      {Array.from({ length: count }, (_, index) => (
        <Box key={index}>{block(36)}</Box>
      ))}
    </Stack>
  );
}

function Shape({ shape }: { shape: SkeletonShape }) {
  if (shape === 'rows') return <Rows count={5} />;
  if (shape === 'cards') {
    return (
      <Stack sx={{ gap: 3 }}>
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          }}
        >
          {[0, 1, 2, 3].map((index) => (
            <Box key={index}>{block(120)}</Box>
          ))}
        </Box>
        {block(240)}
      </Stack>
    );
  }
  if (shape === 'split') {
    return (
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { md: '220px minmax(0, 1fr)' } }}>
        <Rows count={3} />
        <Rows count={6} />
      </Box>
    );
  }
  // The frame of the program: header, rail and work area.
  return (
    <Stack sx={{ height: '100dvh', p: 1, gap: 1 }}>
      <Box sx={{ alignSelf: 'center', width: 420, maxWidth: '100%' }}>{block(28)}</Box>
      <Box
        sx={{
          flexGrow: 1,
          display: 'grid',
          gap: 1,
          gridTemplateColumns: { xs: '1fr', md: '76px 1fr' },
        }}
      >
        <Box sx={{ display: { xs: 'none', md: 'block' } }}>
          <Rows count={5} />
        </Box>
        {block('100%')}
      </Box>
    </Stack>
  );
}

/** The outline of what is coming, in the place where it will appear. */
export default function Skeletons({ shape = 'rows' }: { shape?: SkeletonShape }) {
  const { t } = useTranslation();
  return (
    // A quick answer must not flash an outline.
    <Box role="status" aria-label={t('common.loading')} sx={[{ width: '100%' }, lateSx]}>
      <Box aria-hidden>
        <Shape shape={shape} />
      </Box>
    </Box>
  );
}
