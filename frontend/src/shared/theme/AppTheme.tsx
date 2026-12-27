import { useMemo, type ReactNode } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import { enUS, ruRU } from '@mui/material/locale';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { useStoredTheme } from './themeChoice';
import { findTheme, schemesFor } from './themes';
import { chartsCustomizations } from './customizations/charts';
import { dataDisplayCustomizations } from './customizations/dataDisplay';
import { feedbackCustomizations } from './customizations/feedback';
import { inputsCustomizations } from './customizations/inputs';
import { navigationCustomizations } from './customizations/navigation';
import { surfacesCustomizations } from './customizations/surfaces';
import { brand, ink, shadows, shape, typography } from './themePrimitives';

// Labels of controls are not text to copy, and links are not pictures to drag.
const controlStyles = {
  'button, label, nav, header, th, [role="button"], [role="tab"], [role="menuitem"], [role="option"]':
    { userSelect: 'none' },
  'a, img': { WebkitUserDrag: 'none' },
};

const motionStyles = {
  // Only the page fades: the frame around it stays the same.
  '::view-transition-old(root)': { display: 'none' },
  '::view-transition-new(root)': { animation: 'none' },
  '::view-transition-group(page)': { animationDuration: '0s' },
  // One after the other, otherwise the texts of both pages overlap.
  '::view-transition-old(page)': { animationDuration: '100ms' },
  '::view-transition-new(page)': {
    animation: 'page-in 260ms cubic-bezier(0.2, 0, 0, 1) 80ms both',
  },
  '@keyframes page-in': { from: { opacity: 0, transform: 'translateY(8px)' } },
  '@media (prefers-reduced-motion: reduce)': {
    '.MuiSkeleton-root, .MuiSkeleton-root::after': { animation: 'none !important' },
    '*, ::before, ::after, ::view-transition-old(page), ::view-transition-new(page)': {
      animationDuration: '0.01ms !important',
      animationDelay: '0s !important',
      transitionDuration: '0.01ms !important',
      transitionDelay: '0s !important',
    },
  },
};

// The accent of the program. The material of the window shows through the page.
const accentStyles = {
  ':root': { '--accent-fill': brand[400], '--accent-text': ink },
  ':root[data-backdrop] body': { backgroundColor: 'transparent' },
};

export default function AppTheme({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const locale = i18n.language === 'ru' ? ruRU : enUS;
  const chosen = findTheme(useStoredTheme());
  const theme = useMemo(
    () =>
      createTheme(
        {
          cssVariables: { colorSchemeSelector: 'data-mui-color-scheme', cssVarPrefix: 'template' },
          colorSchemes: schemesFor(chosen),
          typography,
          shadows,
          shape,
          components: {
            ...inputsCustomizations,
            ...dataDisplayCustomizations,
            ...feedbackCustomizations,
            ...navigationCustomizations,
            ...surfacesCustomizations,
            ...chartsCustomizations,
          },
        },
        locale,
      ),
    [locale, chosen],
  );
  return (
    <ThemeProvider theme={theme} defaultMode="system" disableTransitionOnChange>
      <CssBaseline enableColorScheme />
      <GlobalStyles styles={[controlStyles, motionStyles, accentStyles]} />
      {children}
    </ThemeProvider>
  );
}
