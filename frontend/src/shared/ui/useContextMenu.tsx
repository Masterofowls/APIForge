import { useState, type MouseEvent } from 'react';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import type { MenuAction } from './ActionsMenu';
import { showSystemMenu } from './systemMenu';

type State = { left: number; top: number; label: string; actions: MenuAction[] };

/** Opens on a right click, on a long press and with the context menu key. */
export function useContextMenu() {
  const [state, setState] = useState<State | null>(null);
  const [open, setOpen] = useState(false);

  function openMenu(event: MouseEvent<HTMLElement>, label: string, actions: MenuAction[]) {
    event.preventDefault();
    event.stopPropagation();
    // The keyboard gives no pointer position.
    const box = event.currentTarget.getBoundingClientRect();
    const byKeyboard = event.clientX === 0 && event.clientY === 0;
    const left = byKeyboard ? box.left + 24 : event.clientX;
    const top = byKeyboard ? box.bottom : event.clientY;
    // Without a position the system opens it under the pointer.
    if (showSystemMenu(actions, byKeyboard ? { x: left, y: top } : undefined)) return;
    setState({
      left,
      top,
      label,
      actions,
    });
    setOpen(true);
  }

  const menu = state && (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      anchorReference="anchorPosition"
      anchorPosition={{ left: state.left, top: state.top }}
      slotProps={{
        list: { 'aria-label': state.label },
        root: {
          onContextMenu: (event: MouseEvent) => {
            event.preventDefault();
            setOpen(false);
          },
        },
      }}
    >
      {state.actions.map((action) => (
        <MenuItem
          key={action.label}
          disabled={action.disabled}
          onClick={() => {
            setOpen(false);
            action.onSelect();
          }}
        >
          {action.label}
        </MenuItem>
      ))}
    </Menu>
  );
  return { openMenu, menu };
}
