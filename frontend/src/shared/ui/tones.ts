import type { SxProps, Theme } from '@mui/material/styles';

const METHOD_COLORS: Record<string, [light: string, dark: string]> = {
  GET: ['hsl(150, 70%, 25%)', 'hsl(150, 50%, 62%)'],
  POST: ['hsl(215, 75%, 42%)', 'hsl(213, 90%, 74%)'],
  PUT: ['hsl(265, 55%, 47%)', 'hsl(265, 85%, 80%)'],
  PATCH: ['hsl(187, 90%, 24%)', 'hsl(187, 60%, 60%)'],
  DELETE: ['hsl(355, 70%, 42%)', 'hsl(355, 85%, 75%)'],
};
const OTHER_METHOD: [string, string] = ['hsl(200, 20%, 35%)', 'hsl(200, 20%, 70%)'];

export function methodColor(method: string): (theme: Theme) => Record<string, unknown> {
  const [light, dark] = METHOD_COLORS[method] ?? OTHER_METHOD;
  return (theme) => ({ color: light, ...theme.applyStyles('dark', { color: dark }) });
}

export type Tone = 'success' | 'primary' | 'warning' | 'error';

export function statusTone(status: number | null): Tone {
  if (status === null || status >= 500 || status === 0) return 'error';
  if (status >= 400) return 'warning';
  return status >= 300 ? 'primary' : 'success';
}

export const toneColor = (tone: Tone) => `${tone}.main`;

export const visuallyHidden: SxProps<Theme> = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
};
