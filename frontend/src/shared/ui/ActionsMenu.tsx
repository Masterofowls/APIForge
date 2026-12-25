import { useId, useState, type ReactNode, type SyntheticEvent } from 'react';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { showSystemMenu } from './systemMenu';

export type MenuAction = { label: string; onSelect: () => void; disabled?: boolean };
type Props = { label: string; actions: MenuAction[]; icon?: ReactNode };

const stop = (event: SyntheticEvent) => event.stopPropagation();

export default function ActionsMenu({ label, actions, icon }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  return (
    <>
      <IconButton
        size="small"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-controls={anchor ? id : undefined}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (!showSystemMenu(actions, { x: box.left, y: box.bottom })) {
            setAnchor(event.currentTarget);
          }
        }}
        sx={{ width: 28, height: 28 }}
      >
        {icon ?? <MoreVertRoundedIcon sx={{ fontSize: 18 }} />}
      </IconButton>
      <Menu
        id={id}
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        // React passes events of the menu to the row around the button, which can be dragged.
        onMouseDown={stop}
        onTouchStart={stop}
        onContextMenu={stop}
      >
        {actions.map((action) => (
          <MenuItem
            key={action.label}
            disabled={action.disabled}
            onClick={() => {
              setAnchor(null);
              action.onSelect();
            }}
          >
            {action.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
