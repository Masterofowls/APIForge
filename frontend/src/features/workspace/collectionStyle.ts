import type { Theme } from '@mui/material/styles';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import CloudRoundedIcon from '@mui/icons-material/CloudRounded';
import FolderRoundedIcon from '@mui/icons-material/FolderRounded';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import PersonRoundedIcon from '@mui/icons-material/PersonRounded';
import ShoppingCartRoundedIcon from '@mui/icons-material/ShoppingCartRounded';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import StorageRoundedIcon from '@mui/icons-material/StorageRounded';
import type { CollectionColor, CollectionIcon } from '../../shared/api/types';

export const COLLECTION_ICONS: Record<CollectionIcon, typeof FolderRoundedIcon> = {
  folder: FolderRoundedIcon,
  cart: ShoppingCartRoundedIcon,
  user: PersonRoundedIcon,
  lock: LockRoundedIcon,
  bolt: BoltRoundedIcon,
  database: StorageRoundedIcon,
  cloud: CloudRoundedIcon,
  star: StarRoundedIcon,
};

const COLORS: Record<CollectionColor, [light: string, dark: string]> = {
  orange: ['hsl(24, 90%, 42%)', 'hsl(28, 95%, 62%)'],
  red: ['hsl(355, 70%, 46%)', 'hsl(355, 85%, 72%)'],
  green: ['hsl(140, 60%, 30%)', 'hsl(140, 45%, 60%)'],
  teal: ['hsl(187, 90%, 27%)', 'hsl(187, 55%, 58%)'],
  blue: ['hsl(215, 75%, 45%)', 'hsl(213, 90%, 72%)'],
  purple: ['hsl(265, 55%, 50%)', 'hsl(265, 85%, 78%)'],
};
export const COLLECTION_COLORS = Object.keys(COLORS) as CollectionColor[];

export function collectionColor(color: CollectionColor | null) {
  if (!color) return { color: 'text.secondary' };
  const [light, dark] = COLORS[color];
  return (theme: Theme) => ({ color: light, ...theme.applyStyles('dark', { color: dark }) });
}
