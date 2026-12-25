import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { brand, ink } from '../theme/themePrimitives';

type Props = { title: string; text: string; image: string; children?: ReactNode };

/** The cover of the readme as an empty page: orange, the words and a picture of the program. */
export default function Banner({ title, text, image, children }: Props) {
  return (
    <Box sx={{ containerType: 'inline-size' }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          '@container (min-width: 720px)': { gridTemplateColumns: '1fr 1fr' },
          maxWidth: 960,
          mx: 'auto',
          borderRadius: 3,
          overflow: 'hidden',
          bgcolor: brand[400],
          color: ink,
          // Buttons turn dark here: orange would be lost on orange.
          '--accent-fill': ink,
          '--accent-text': '#fff',
          '& .MuiButton-outlined': { color: ink, bgcolor: 'rgb(0 0 0 / 0.1)' },
          '& .MuiButton-outlined:hover': { bgcolor: 'rgb(0 0 0 / 0.18)' },
        }}
      >
        <Stack sx={{ p: 4, gap: 2, justifyContent: 'center', alignItems: 'flex-start' }}>
          <Typography component="h2" variant="h4" sx={{ fontWeight: 700, textWrap: 'balance' }}>
            {title}
          </Typography>
          <Typography>{text}</Typography>
          {children}
        </Stack>
        <Box
          sx={{
            display: 'none',
            '@container (min-width: 720px)': { display: 'block' },
            position: 'relative',
            minHeight: 300,
          }}
        >
          <Box
            component="img"
            src={image}
            alt=""
            sx={{
              position: 'absolute',
              top: 32,
              left: 0,
              width: '100%',
              height: 'calc(100% - 32px)',
              objectFit: 'cover',
              objectPosition: 'left top',
              borderTopLeftRadius: 12,
              boxShadow: '0 8px 32px rgb(0 0 0 / 0.3)',
            }}
          />
        </Box>
      </Box>
    </Box>
  );
}
