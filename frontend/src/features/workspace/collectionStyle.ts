import type { Theme } from '@mui/material/styles';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import CodeRoundedIcon from '@mui/icons-material/CodeRounded';
import PublicRoundedIcon from '@mui/icons-material/PublicRounded';
import KeyRoundedIcon from '@mui/icons-material/KeyRounded';
import RocketLaunchRoundedIcon from '@mui/icons-material/RocketLaunchRounded';
import FavoriteRoundedIcon from '@mui/icons-material/FavoriteRounded';
import FlagRoundedIcon from '@mui/icons-material/FlagRounded';
import MailRoundedIcon from '@mui/icons-material/MailRounded';
import CreditCardRoundedIcon from '@mui/icons-material/CreditCardRounded';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import BugReportRoundedIcon from '@mui/icons-material/BugReportRounded';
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
  code: CodeRoundedIcon,
  globe: PublicRoundedIcon,
  key: KeyRoundedIcon,
  rocket: RocketLaunchRoundedIcon,
  heart: FavoriteRoundedIcon,
  flag: FlagRoundedIcon,
  mail: MailRoundedIcon,
  card: CreditCardRoundedIcon,
  chart: BarChartRoundedIcon,
  bug: BugReportRoundedIcon,
};

const COLORS: Record<CollectionColor, [light: string, dark: string]> = {
  orange: ['hsl(24, 90%, 42%)', 'hsl(28, 95%, 62%)'],
  red: ['hsl(355, 70%, 46%)', 'hsl(355, 85%, 72%)'],
  green: ['hsl(140, 60%, 30%)', 'hsl(140, 45%, 60%)'],
  teal: ['hsl(187, 90%, 27%)', 'hsl(187, 55%, 58%)'],
  blue: ['hsl(215, 75%, 45%)', 'hsl(213, 90%, 72%)'],
  purple: ['hsl(265, 55%, 50%)', 'hsl(265, 85%, 78%)'],
  yellow: ['hsl(44, 90%, 30%)', 'hsl(46, 90%, 62%)'],
  pink: ['hsl(330, 70%, 44%)', 'hsl(330, 85%, 75%)'],
  gray: ['hsl(215, 15%, 40%)', 'hsl(215, 20%, 72%)'],
};
export const COLLECTION_COLORS = Object.keys(COLORS) as CollectionColor[];

export function collectionColor(color: CollectionColor | null) {
  // A backup may bring a color that this version does not know.
  if (!color || !COLORS[color]) return { color: 'text.secondary' };
  const [light, dark] = COLORS[color];
  return (theme: Theme) => ({ color: light, ...theme.applyStyles('dark', { color: dark }) });
}
