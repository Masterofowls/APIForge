import { useMemo, type ReactNode } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import { enUS, ruRU } from '@mui/material/locale';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { chartsCustomizations } from './customizations/charts';
import { dataDisplayCustomizations } from './customizations/dataDisplay';
import { feedbackCustomizations } from './customizations/feedback';
import { inputsCustomizations } from './customizations/inputs';
import { navigationCustomizations } from './customizations/navigation';
import { surfacesCustomizations } from './customizations/surfaces';
import { colorSchemes, shadows, shape, typography } from './themePrimitives';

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
  '::view-transition-old(page)': { animationDuration: '80ms' },
  '::view-transition-new(page)': { animationDuration: '140ms', animationDelay: '70ms' },
  '@media (prefers-reduced-motion: reduce)': {
    '*, ::before, ::after, ::view-transition-old(page), ::view-transition-new(page)': {
      animationDuration: '0.01ms !important',
      animationDelay: '0s !important',
      transitionDuration: '0.01ms !important',
      transitionDelay: '0s !important',
    },
  },
};

export default function AppTheme({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const locale = i18n.language === 'ru' ? ruRU : enUS;
  const theme = useMemo(
    () =>
      createTheme(
        {
          cssVariables: { colorSchemeSelector: 'data-mui-color-scheme', cssVarPrefix: 'template' },
          colorSchemes,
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
    [locale],
  );
  return (
    <ThemeProvider theme={theme} defaultMode="system" disableTransitionOnChange>
      <CssBaseline enableColorScheme />
      <GlobalStyles styles={[controlStyles, motionStyles]} />
      {children}
    </ThemeProvider>
  );
}
