import Box from '@mui/material/Box';
import { monoFamily } from '../theme/themePrimitives';
import { methodColor } from './tones';

/** `aligned` reserves the width of DELETE, so that names in a list start on one line. */
type Props = { method: string; aligned?: boolean };

export default function MethodLabel({ method, aligned }: Props) {
  return (
    <Box
      component="span"
      sx={[
        {
          fontFamily: monoFamily,
          fontSize: 12,
          fontWeight: 700,
          flexShrink: 0,
          minWidth: aligned ? 46 : undefined,
        },
        methodColor(method),
      ]}
    >
      {method}
    </Box>
  );
}
