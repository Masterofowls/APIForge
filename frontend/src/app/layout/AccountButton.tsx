import { useState } from 'react';
import Avatar from '@mui/material/Avatar';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import { useTranslation } from 'react-i18next';
import { useGetGitHubAccountQuery, useSignOutGitHubMutation } from '../../shared/api/api';
import { setOverlays } from '../../shared/ui/overlays';
import { showSystemMenu } from '../../shared/ui/systemMenu';

/** The user's picture, or an empty one, with the menu to sign in and out. */
export default function AccountButton() {
  const { t } = useTranslation();
  const { data: github } = useGetGitHubAccountQuery();
  const [signOut] = useSignOutGitHubMutation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const name = github?.connected ? (github.name ?? github.login ?? '') : null;
  const label = name === null ? t('github.account') : `GitHub: ${name}`;
  const actions =
    name === null
      ? [{ label: t('github.sign_in'), onSelect: () => setOverlays({ github: 'login' }) }]
      : [
          { label: t('github.backup'), onSelect: () => setOverlays({ github: 'account' }) },
          { label: t('github.sign_out'), onSelect: () => void signOut() },
        ];
  return (
    <>
      <IconButton
        aria-label={label}
        aria-haspopup="menu"
        title={label}
        sx={{ width: 44, height: 44 }}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (!showSystemMenu(actions, { x: box.right, y: box.top })) {
            setAnchor(event.currentTarget);
          }
        }}
      >
        <Avatar
          src={github?.connected ? (github.avatar ?? undefined) : undefined}
          alt=""
          sx={{ width: 30, height: 30 }}
        >
          <PersonOutlineRoundedIcon fontSize="small" />
        </Avatar>
      </IconButton>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {actions.map((action) => (
          <MenuItem
            key={action.label}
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
