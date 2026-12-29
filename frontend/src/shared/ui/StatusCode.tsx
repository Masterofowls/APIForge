import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import type { ReactNode } from 'react';
import { currentLanguage } from '../i18n';
import { describeStatus } from '../lib/statusCodes';

type Props = { code: number; grpc?: boolean; children?: ReactNode };

/** A status with its meaning on hover and on keyboard focus. */
export default function StatusCode({ code, grpc, children }: Props) {
  const text = describeStatus(code, currentLanguage(), grpc);
  return (
    <Tooltip title={text} describeChild arrow>
      <Box component="span" tabIndex={0} sx={{ cursor: 'help' }}>
        {children ?? code}
      </Box>
    </Tooltip>
  );
}
