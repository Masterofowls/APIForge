import type { SystemStyleObject } from '@mui/system';
import type { Theme } from '@mui/material/styles';

/** A work surface that lies on the tinted canvas of the window. */
export const panelSx: SystemStyleObject<Theme> = {
  bgcolor: 'background.default',
  border: '1px solid',
  borderColor: 'divider',
  borderRadius: 1.5,
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
};
