// Based on the Material UI dashboard template (MIT, https://github.com/mui/material-ui).
import type { Theme, Components } from '@mui/material/styles';
import { alpha } from '@mui/material/styles';
import { outlinedInputClasses } from '@mui/material/OutlinedInput';
import { svgIconClasses } from '@mui/material/SvgIcon';
import { toggleButtonClasses } from '@mui/material/ToggleButton';
import CheckBoxOutlineBlankRoundedIcon from '@mui/icons-material/CheckBoxOutlineBlankRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded';
import { gray, brand } from '../themePrimitives';

export const inputsCustomizations: Components<Theme> = {
  MuiButtonBase: {
    defaultProps: {
      disableTouchRipple: true,
      disableRipple: true,
    },
    styleOverrides: {
      root: {
        fontFamily: 'inherit',
        // Programs keep the arrow over their controls.
        cursor: 'default',
        boxSizing: 'border-box',
        transition: 'all 100ms ease-in',
        '&:focus-visible': {
          outline: `3px solid color-mix(in srgb, var(--accent-fill) 50%, transparent)`,
          outlineOffset: '2px',
        },
      },
    },
  },
  MuiButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        boxShadow: 'none',
        borderRadius: (theme.vars || theme).shape.borderRadius,
        textTransform: 'none',
        transition:
          'background-color 160ms, border-color 160ms, color 160ms, transform 120ms ease-out',
        '&:active': { transform: 'scale(0.97)' },
        whiteSpace: 'nowrap',
        '@media (pointer: coarse)': { minHeight: 44 },
        variants: [
          {
            props: {
              size: 'small',
            },
            style: {
              height: '1.75rem',
              padding: '8px 12px',
            },
          },
          {
            props: {
              size: 'medium',
            },
            style: {
              height: '2rem', // 32px
            },
          },
          {
            props: {
              color: 'primary',
              variant: 'contained',
            },
            style: {
              color: 'var(--accent-text)',
              fontWeight: 600,
              backgroundColor: 'var(--accent-fill)',
              '&:hover': { backgroundColor: 'color-mix(in srgb, var(--accent-fill) 88%, white)' },
              '&:active': { backgroundColor: 'color-mix(in srgb, var(--accent-fill) 88%, black)' },
            },
          },
          {
            props: {
              color: 'secondary',
              variant: 'contained',
            },
            style: {
              color: 'white',
              backgroundColor: brand[300],
              backgroundImage: `linear-gradient(to bottom, ${alpha(brand[400], 0.8)}, ${brand[500]})`,
              boxShadow: `inset 0 2px 0 ${alpha(brand[200], 0.2)}, inset 0 -2px 0 ${alpha(brand[700], 0.4)}`,
              border: `1px solid ${brand[500]}`,
              '&:hover': {
                backgroundColor: brand[700],
                boxShadow: 'none',
              },
              '&:active': {
                backgroundColor: brand[700],
                backgroundImage: 'none',
              },
            },
          },
          {
            props: {
              variant: 'outlined',
            },
            // A soft fill instead of a frame, readable on every color theme.
            style: {
              color: (theme.vars || theme).palette.text.primary,
              border: '1px solid transparent',
              backgroundColor: (theme.vars || theme).palette.action.hover,
              '&:hover': {
                backgroundColor: (theme.vars || theme).palette.action.selected,
              },
              '&:active': {
                backgroundColor: (theme.vars || theme).palette.action.selected,
              },
            },
          },
          {
            props: {
              color: 'secondary',
              variant: 'outlined',
            },
            style: {
              color: brand[700],
              border: '1px solid',
              borderColor: brand[200],
              backgroundColor: brand[50],
              '&:hover': {
                backgroundColor: brand[100],
                borderColor: brand[400],
              },
              '&:active': {
                backgroundColor: alpha(brand[200], 0.7),
              },
              ...theme.applyStyles('dark', {
                color: brand[50],
                border: '1px solid',
                borderColor: brand[900],
                backgroundColor: alpha(brand[900], 0.3),
                '&:hover': {
                  borderColor: brand[700],
                  backgroundColor: alpha(brand[900], 0.6),
                },
                '&:active': {
                  backgroundColor: alpha(brand[900], 0.5),
                },
              }),
            },
          },
          {
            props: {
              variant: 'text',
            },
            style: {
              color: gray[600],
              '&:hover': {
                backgroundColor: gray[100],
              },
              '&:active': {
                backgroundColor: gray[200],
              },
              ...theme.applyStyles('dark', {
                color: gray[50],
                '&:hover': {
                  backgroundColor: gray[700],
                },
                '&:active': {
                  backgroundColor: alpha(gray[700], 0.7),
                },
              }),
            },
          },
          {
            props: {
              color: 'secondary',
              variant: 'text',
            },
            style: {
              color: brand[700],
              '&:hover': {
                backgroundColor: alpha(brand[100], 0.5),
              },
              '&:active': {
                backgroundColor: alpha(brand[200], 0.7),
              },
              ...theme.applyStyles('dark', {
                color: brand[100],
                '&:hover': {
                  backgroundColor: alpha(brand[900], 0.5),
                },
                '&:active': {
                  backgroundColor: alpha(brand[900], 0.3),
                },
              }),
            },
          },
          {
            props: { color: 'error', variant: 'outlined' },
            // Doubled selectors outweigh the dark styles of the neutral variants above.
            style: {
              '&&': {
                color: (theme.vars || theme).palette.error.main,
                borderColor: (theme.vars || theme).palette.error.main,
              },
            },
          },
          {
            props: { color: 'error', variant: 'text' },
            style: { '&&': { color: (theme.vars || theme).palette.error.main } },
          },
        ],
      }),
    },
  },
  MuiIconButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        borderRadius: (theme.vars || theme).shape.borderRadius,
        color: (theme.vars || theme).palette.text.primary,
        '&:hover': {
          backgroundColor: (theme.vars || theme).palette.action.hover,
        },
        '@media (pointer: coarse)': { minWidth: 44, minHeight: 44 },
        variants: [
          {
            props: {
              size: 'small',
            },
            style: {
              width: '2.25rem',
              height: '1.75rem',
              padding: '0.25rem',
              [`& .${svgIconClasses.root}`]: { fontSize: '1rem' },
            },
          },
          {
            props: {
              size: 'medium',
            },
            style: {
              width: '2.5rem',
              height: '2rem',
            },
          },
        ],
      }),
    },
  },
  MuiToggleButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        padding: '4px 10px',
        textTransform: 'none',
        fontWeight: 500,
        '@media (pointer: coarse)': { minHeight: 44 },
        [`&.${toggleButtonClasses.selected}`]: {
          color: (theme.vars || theme).palette.text.primary,
        },
      }),
    },
  },
  MuiCheckbox: {
    defaultProps: {
      disableRipple: true,
      icon: <CheckBoxOutlineBlankRoundedIcon sx={{ color: 'hsla(0, 0%, 0%, 0.0)' }} />,
      checkedIcon: <CheckRoundedIcon sx={{ height: 14, width: 14 }} />,
      indeterminateIcon: <RemoveRoundedIcon sx={{ height: 14, width: 14 }} />,
    },
    styleOverrides: {
      root: ({ theme }) => ({
        margin: 10,
        height: 16,
        width: 16,
        borderRadius: 5,
        border: '1px solid ',
        borderColor: alpha(gray[300], 0.8),
        boxShadow: '0 0 0 1.5px hsla(0, 0%, 0%, 0.04) inset',
        backgroundColor: alpha(gray[100], 0.4),
        transition: 'border-color, background-color, 120ms ease-in',
        '&:hover': {
          borderColor: 'var(--accent-fill)',
        },
        '&.Mui-focusVisible': {
          outline: `3px solid color-mix(in srgb, var(--accent-fill) 50%, transparent)`,
          outlineOffset: '2px',
          borderColor: 'var(--accent-fill)',
        },
        '&.Mui-checked': {
          color: 'var(--accent-text)',
          backgroundColor: 'var(--accent-fill)',
          borderColor: 'var(--accent-fill)',
          boxShadow: `none`,
          '&:hover': {
            backgroundColor: 'var(--accent-fill)',
          },
        },
        ...theme.applyStyles('dark', {
          borderColor: gray[600],
          boxShadow: 'none',
          backgroundColor: alpha(gray[900], 0.8),
          '&:hover': {
            borderColor: 'var(--accent-fill)',
          },
          '&.Mui-focusVisible': {
            borderColor: 'var(--accent-fill)',
            outline: `3px solid color-mix(in srgb, var(--accent-fill) 50%, transparent)`,
            outlineOffset: '2px',
          },
        }),
      }),
    },
  },
  MuiInputBase: {
    styleOverrides: {
      root: {
        border: 'none',
      },
      input: ({ theme }) => ({
        '&::placeholder': {
          opacity: 1,
          color: (theme.vars || theme).palette.text.secondary,
        },
      }),
    },
  },
  MuiOutlinedInput: {
    styleOverrides: {
      input: {
        padding: 0,
      },
      root: ({ theme }) => ({
        padding: '8px 12px',
        color: (theme.vars || theme).palette.text.primary,
        borderRadius: (theme.vars || theme).shape.borderRadius,
        border: `1px solid ${(theme.vars || theme).palette.divider}`,
        backgroundColor: (theme.vars || theme).palette.background.default,
        transition: 'border 120ms ease-in',
        '&:hover': {
          borderColor: gray[400],
        },
        [`&.${outlinedInputClasses.focused}`]: {
          outline: `3px solid color-mix(in srgb, var(--accent-fill) 50%, transparent)`,
          borderColor: 'var(--accent-fill)',
        },
        // A field with several lines grows with its text.
        [`&.${outlinedInputClasses.multiline}`]: { height: 'auto' },
        ...theme.applyStyles('dark', {
          '&:hover': {
            borderColor: gray[500],
          },
        }),
        variants: [
          {
            props: {
              size: 'small',
            },
            style: {
              height: '1.75rem',
            },
          },
          {
            props: {
              size: 'medium',
            },
            style: {
              height: '2rem',
            },
          },
        ],
      }),
      notchedOutline: {
        border: 'none',
      },
    },
  },
  MuiInputAdornment: {
    styleOverrides: {
      root: ({ theme }) => ({
        color: (theme.vars || theme).palette.grey[500],
        ...theme.applyStyles('dark', {
          color: (theme.vars || theme).palette.grey[400],
        }),
      }),
    },
  },
  // Fields have no notch in the frame, so the label stands above it.
  MuiInputLabel: {
    defaultProps: { shrink: true },
    styleOverrides: {
      root: { position: 'static', transform: 'none', maxWidth: '100%', marginBottom: 4 },
    },
  },
  MuiFormLabel: {
    styleOverrides: {
      root: ({ theme }) => ({
        typography: theme.typography.caption,
        marginBottom: 8,
      }),
    },
  },
};
