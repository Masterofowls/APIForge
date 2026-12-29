import { useId, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Popper from '@mui/material/Popper';
import { useTranslation } from 'react-i18next';
import { useVariableHints } from './useVariableHints';
import { monoFamily } from '../../shared/theme/themePrimitives';

const LIMIT = 50;
const OPEN_REFERENCE = /\{\{\s*(\$?[\p{L}\p{N}_.-]*)$/u;
const REST_OF_REFERENCE = /^\$?[\p{L}\p{N}_.-]*\s*\}\}/u;

type Item = { text: string; hint?: string };
type State = { items: Item[]; active: number; from: number };

type Options = {
  value: string;
  onChange: (value: string) => void;
  /** Whole values to offer, such as header names. */
  options?: readonly string[];
};

/** Offers environment variables after "{{" and, optionally, known values of a field. */
export function useSuggestions({ value, onChange, options }: Options) {
  const { t } = useTranslation();
  const variables = useVariableHints();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State | null>(null);
  const listId = useId();

  function find(text: string, caret: number): State | null {
    const reference = OPEN_REFERENCE.exec(text.slice(0, caret));
    if (reference) {
      const typed = reference[1].toLowerCase();
      const items = variables
        .filter((item) => item.name.toLowerCase().includes(typed))
        .slice(0, LIMIT)
        .map((item) => ({ text: item.name, hint: item.hint }));
      return items.length > 0 ? { items, active: 0, from: reference.index } : null;
    }
    const typed = text.trim().toLowerCase();
    if (!options || !typed) return null;
    const items = options
      .filter((item) => item.toLowerCase().includes(typed) && item.toLowerCase() !== typed)
      .slice(0, 8)
      .map((text) => ({ text }));
    // Nothing is chosen in advance: Enter must not replace a name that was typed on purpose.
    return items.length > 0 ? { items, active: -1, from: -1 } : null;
  }

  function choose(index: number) {
    if (!state) return;
    const { text } = state.items[index];
    setState(null);
    if (state.from < 0) {
      onChange(text);
      return;
    }
    const caret = input.current?.selectionStart ?? value.length;
    const before = `${value.slice(0, state.from)}{{${text}}}`;
    onChange(before + value.slice(caret).replace(REST_OF_REFERENCE, ''));
    requestAnimationFrame(() => input.current?.setSelectionRange(before.length, before.length));
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (!state) return;
    const { items, active } = state;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setState({
        ...state,
        active: (Math.max(active, step > 0 ? -1 : 0) + step + items.length) % items.length,
      });
    } else if ((event.key === 'Enter' || event.key === 'Tab') && active >= 0 && !event.ctrlKey) {
      choose(active);
    } else if (event.key === 'Escape') {
      setState(null);
      event.stopPropagation();
    } else return;
    event.preventDefault();
  }

  const activeId = state && state.active >= 0 ? `${listId}-${state.active}` : undefined;
  const inputProps = {
    ref: input,
    'aria-autocomplete': 'list' as const,
    'aria-controls': state ? listId : undefined,
    'aria-activedescendant': activeId,
    autoComplete: 'off',
    spellCheck: false,
    onKeyDown: handleKeyDown,
    onBlur: () => setState(null),
    onChange: (event: SyntheticEvent<HTMLInputElement>) => {
      const { value: text, selectionStart } = event.currentTarget;
      onChange(text);
      setState(find(text, selectionStart ?? text.length));
    },
  };

  const popup = (
    <Popper
      open={state !== null}
      anchorEl={() => input.current as HTMLInputElement}
      placement="bottom-start"
      sx={{ zIndex: 'tooltip' }}
    >
      <Paper
        component="ul"
        id={listId}
        role="listbox"
        aria-label={t('requests.suggestions')}
        sx={{
          m: 0,
          mt: 0.5,
          p: 0.5,
          listStyle: 'none',
          minWidth: 200,
          maxWidth: 'min(420px, 92vw)',
          maxHeight: 260,
          overflowY: 'auto',
          border: '1px solid',
          borderColor: 'divider',
          boxShadow: 'var(--template-palette-baseShadow)',
        }}
      >
        {state?.items.map((item, index) => (
          <Box
            key={item.text}
            component="li"
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === state.active}
            ref={(node: HTMLLIElement | null) => {
              if (index === state.active) node?.scrollIntoView?.({ block: 'nearest' });
            }}
            // The field must keep the focus.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
            sx={{
              display: 'flex',
              gap: 2,
              justifyContent: 'space-between',
              px: 1,
              py: 0.75,
              borderRadius: 1,
              cursor: 'pointer',
              fontFamily: monoFamily,
              fontSize: 13,
              bgcolor: index === state.active ? 'action.selected' : undefined,
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <span>{item.text}</span>
            {item.hint && (
              <Box
                component="span"
                sx={{
                  color: 'text.secondary',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.hint}
              </Box>
            )}
          </Box>
        ))}
      </Paper>
    </Popper>
  );
  return { inputProps, popup };
}
