import { colorSchemes } from './themePrimitives';

export type Mode = 'light' | 'dark';

type Surfaces = {
  background: { default: string; paper: string };
  text: { primary: string; secondary: string };
  divider: string;
};

export type ColorTheme = { id: string; name: string; mode: Mode; surfaces?: Surfaces };

const surfaces = (
  base: string,
  canvas: string,
  text: string,
  muted: string,
  divider: string,
): Surfaces => ({
  background: { default: base, paper: canvas },
  text: { primary: text, secondary: muted },
  divider,
});

/** Color themes of the program. All of them keep the orange accent. */
export const THEMES: ColorTheme[] = [
  { id: 'apiforge-dark', name: 'APIForge Dark', mode: 'dark' },
  { id: 'apiforge-light', name: 'APIForge Light', mode: 'light' },
  {
    id: 'dark-modern',
    name: 'Dark Modern',
    mode: 'dark',
    surfaces: surfaces('#1f1f1f', '#181818', '#d7d7d7', '#9d9d9d', '#ffffff14'),
  },
  {
    id: 'monokai',
    name: 'Monokai',
    mode: 'dark',
    surfaces: surfaces('#272822', '#1e1f1c', '#f8f8f2', '#a5a291', '#ffffff17'),
  },
  {
    id: 'light-modern',
    name: 'Light Modern',
    mode: 'light',
    surfaces: surfaces('#ffffff', '#f3f3f3', '#1f1f1f', '#616161', '#00000014'),
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    mode: 'light',
    surfaces: surfaces('#fdf6e3', '#eee8d5', '#3b4a50', '#586e75', '#00000014'),
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    mode: 'dark',
    surfaces: surfaces('#000000', '#000000', '#ffffff', '#d4d4d4', '#ffffff73'),
  },
];

export function findTheme(id: string | null) {
  return THEMES.find((item) => item.id === id);
}

/** The palettes of MUI with the surfaces of the chosen theme. */
export function schemesFor(chosen: ColorTheme | undefined) {
  if (!chosen?.surfaces) return colorSchemes;
  const { palette } = colorSchemes[chosen.mode];
  return {
    ...colorSchemes,
    [chosen.mode]: { palette: { ...palette, ...chosen.surfaces } },
  };
}
