// Based on the Material UI dashboard template (MIT, https://github.com/mui/material-ui).
import type { Shadows } from '@mui/material/styles';
import { createTheme, alpha } from '@mui/material/styles';

declare module '@mui/material/Paper' {
  interface PaperPropsVariantOverrides {
    highlighted: true;
  }
}
declare module '@mui/material/styles' {
  interface ColorRange {
    50: string;
    100: string;
    200: string;
    300: string;
    400: string;
    500: string;
    600: string;
    700: string;
    800: string;
    900: string;
  }

  interface PaletteColor extends ColorRange {}

  interface Palette {
    baseShadow: string;
    code: { literal: string };
  }
}

const defaultTheme = createTheme();

/** Orange fills carry dark text: white on this orange is too pale to read. */
export const ink = 'hsl(24, 60%, 8%)';

export const brand = {
  50: 'hsl(26, 100%, 96%)',
  100: 'hsl(26, 100%, 90%)',
  200: 'hsl(26, 100%, 80%)',
  300: 'hsl(25, 100%, 67%)',
  400: 'hsl(24, 100%, 56%)',
  500: 'hsl(22, 94%, 48%)',
  600: 'hsl(20, 100%, 36%)',
  700: 'hsl(19, 100%, 28%)',
  800: 'hsl(18, 90%, 18%)',
  900: 'hsl(18, 80%, 12%)',
};

export const gray = {
  50: 'hsl(212, 20%, 97%)',
  100: 'hsl(212, 18%, 93%)',
  200: 'hsl(212, 15%, 87%)',
  300: 'hsl(212, 13%, 78%)',
  400: 'hsl(212, 11%, 64%)',
  500: 'hsl(212, 10%, 42%)',
  600: 'hsl(212, 11%, 34%)',
  700: 'hsl(212, 13%, 24%)',
  800: 'hsl(212, 15%, 13%)',
  900: 'hsl(212, 17%, 9%)',
};

export const green = {
  50: 'hsl(150, 80%, 98%)',
  100: 'hsl(150, 75%, 94%)',
  200: 'hsl(150, 75%, 87%)',
  300: 'hsl(150, 61%, 77%)',
  400: 'hsl(150, 44%, 53%)',
  500: 'hsl(150, 59%, 30%)',
  600: 'hsl(150, 70%, 25%)',
  700: 'hsl(150, 75%, 16%)',
  800: 'hsl(150, 84%, 10%)',
  900: 'hsl(150, 87%, 6%)',
};

export const orange = {
  50: 'hsl(45, 100%, 97%)',
  100: 'hsl(45, 92%, 90%)',
  200: 'hsl(45, 94%, 80%)',
  300: 'hsl(45, 90%, 65%)',
  400: 'hsl(45, 90%, 40%)',
  500: 'hsl(45, 90%, 35%)',
  600: 'hsl(45, 91%, 25%)',
  700: 'hsl(45, 94%, 20%)',
  800: 'hsl(45, 95%, 16%)',
  900: 'hsl(45, 93%, 12%)',
};

export const red = {
  50: 'hsl(0, 100%, 97%)',
  100: 'hsl(0, 92%, 90%)',
  200: 'hsl(0, 94%, 80%)',
  300: 'hsl(0, 90%, 65%)',
  400: 'hsl(0, 90%, 40%)',
  500: 'hsl(0, 90%, 30%)',
  600: 'hsl(0, 91%, 25%)',
  700: 'hsl(0, 94%, 18%)',
  800: 'hsl(0, 95%, 12%)',
  900: 'hsl(0, 93%, 6%)',
};

export const colorSchemes = {
  light: {
    palette: {
      primary: {
        light: brand[200],
        main: brand[600],
        dark: brand[700],
        contrastText: 'hsl(0, 0%, 100%)',
      },
      info: {
        light: brand[100],
        main: brand[300],
        dark: brand[600],
        contrastText: gray[50],
      },
      warning: {
        light: orange[300],
        main: orange[600],
        dark: orange[800],
      },
      error: {
        light: red[300],
        main: red[400],
        dark: red[800],
      },
      success: {
        light: green[300],
        main: green[500],
        dark: green[800],
      },
      grey: {
        ...gray,
      },
      divider: alpha(gray[300], 0.6),
      background: {
        default: 'hsl(0, 0%, 100%)',
        paper: gray[100],
      },
      text: {
        primary: gray[800],
        secondary: gray[600],
        warning: orange[600],
      },
      action: {
        hover: alpha(gray[400], 0.14),
        selected: alpha(gray[400], 0.22),
      },
      code: { literal: 'hsl(215, 75%, 42%)' },
      baseShadow:
        'hsla(200, 30%, 5%, 0.07) 0px 4px 16px 0px, hsla(200, 25%, 10%, 0.07) 0px 8px 16px -5px',
    },
  },
  dark: {
    palette: {
      primary: {
        contrastText: ink,
        light: brand[200],
        main: brand[300],
        dark: brand[600],
      },
      info: {
        contrastText: brand[300],
        light: brand[500],
        main: brand[700],
        dark: brand[900],
      },
      warning: {
        light: orange[200],
        main: orange[300],
        dark: orange[700],
      },
      error: {
        light: red[200],
        main: 'hsl(0, 85%, 70%)',
        dark: red[700],
      },
      success: {
        light: green[300],
        main: 'hsl(150, 50%, 58%)',
        dark: green[700],
      },
      grey: {
        ...gray,
      },
      divider: alpha(gray[700], 0.8),
      background: {
        default: gray[800],
        paper: gray[900],
      },
      text: {
        primary: gray[100],
        secondary: gray[400],
      },
      action: {
        hover: alpha(gray[400], 0.1),
        selected: alpha(gray[400], 0.18),
      },
      code: { literal: 'hsl(213, 90%, 74%)' },
      baseShadow:
        'hsla(200, 30%, 5%, 0.7) 0px 4px 16px 0px, hsla(200, 25%, 10%, 0.8) 0px 8px 16px -5px',
    },
  },
};

const fontFamily = '"Golos Text Variable", "Segoe UI", sans-serif';
export const monoFamily = '"JetBrains Mono Variable", Consolas, monospace';

export const typography = {
  fontFamily,
  h1: {
    fontSize: defaultTheme.typography.pxToRem(48),
    fontWeight: 600,
    lineHeight: 1.2,
    letterSpacing: -0.5,
  },
  h2: {
    fontSize: defaultTheme.typography.pxToRem(36),
    fontWeight: 600,
    lineHeight: 1.2,
  },
  h3: {
    fontSize: defaultTheme.typography.pxToRem(30),
    lineHeight: 1.2,
  },
  h4: {
    fontSize: defaultTheme.typography.pxToRem(24),
    fontWeight: 600,
    lineHeight: 1.5,
  },
  h5: {
    fontSize: defaultTheme.typography.pxToRem(20),
    fontWeight: 600,
  },
  h6: {
    fontSize: defaultTheme.typography.pxToRem(18),
    fontWeight: 600,
  },
  subtitle1: {
    fontSize: defaultTheme.typography.pxToRem(18),
  },
  subtitle2: {
    fontSize: defaultTheme.typography.pxToRem(14),
    fontWeight: 500,
  },
  body1: {
    fontSize: defaultTheme.typography.pxToRem(14),
  },
  body2: {
    fontSize: defaultTheme.typography.pxToRem(14),
    fontWeight: 400,
  },
  caption: {
    fontSize: defaultTheme.typography.pxToRem(12),
    fontWeight: 400,
  },
};

export const shape = {
  borderRadius: 8,
};

// @ts-expect-error: Spreading the sliced default shadows loses the fixed 25-entry tuple length.
const defaultShadows: Shadows = [
  'none',
  'var(--template-palette-baseShadow)',
  ...defaultTheme.shadows.slice(2),
];
export const shadows = defaultShadows;
