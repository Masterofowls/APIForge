import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import Box from '@mui/material/Box';

const MIN = 20;
const MAX = 80;
const clamp = (value: number) => Math.min(MAX, Math.max(MIN, value));
const STEPS: Record<string, number> = { ArrowUp: -5, ArrowLeft: -5, ArrowDown: 5, ArrowRight: 5 };

type Props = { label: string; columns: boolean; first: ReactNode; second: ReactNode };

export default function SplitView({ label, columns, first, second }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(48);

  function handleMove(event: PointerEvent) {
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const part = columns
      ? (event.clientX - bounds.left) / bounds.width
      : (event.clientY - bounds.top) / bounds.height;
    setShare(clamp(part * 100));
  }

  function handleKey(event: KeyboardEvent) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    setShare((current) => clamp(current + step));
  }

  return (
    <Box
      ref={container}
      sx={{
        flexGrow: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: columns ? 'row' : 'column',
      }}
    >
      <Box sx={{ flex: `0 1 ${share}%`, minWidth: 0, minHeight: 0 }}>{first}</Box>
      <Box
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation={columns ? 'vertical' : 'horizontal'}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={Math.round(share)}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={handleMove}
        onKeyDown={handleKey}
        sx={{
          flex: '0 0 8px',
          cursor: columns ? 'col-resize' : 'row-resize',
          touchAction: 'none',
          borderRadius: 1,
          '&:hover, &:focus-visible': { bgcolor: 'primary.main', outline: 'none' },
        }}
      />
      <Box sx={{ flex: '1 1 0', minWidth: 0, minHeight: 0 }}>{second}</Box>
    </Box>
  );
}
