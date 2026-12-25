import { useLayoutEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import { DURATION, EASING } from './motion';

type Position = { left: number; top: number; width: number; height: number };

/**
 * Draws one background that slides to the element marked with `data-active`.
 * The container and the marked elements need `position: relative`.
 */
export function useSlidingIndicator(activeKey: string | null, sx: SxProps<Theme>) {
  const containerRef = useRef<HTMLElement>(null);
  const [position, setPosition] = useState<Position | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const active = container?.querySelector<HTMLElement>('[data-active]');
    function measure() {
      setPosition(
        active
          ? {
              left: active.offsetLeft,
              top: active.offsetTop,
              width: active.offsetWidth,
              height: active.offsetHeight,
            }
          : null,
      );
    }
    measure();
    if (!container || !active || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeKey]);

  const indicator = position && (
    <Box
      aria-hidden
      style={{
        width: position.width,
        height: position.height,
        transform: `translate(${position.left}px, ${position.top}px)`,
      }}
      sx={[
        {
          position: 'absolute',
          left: 0,
          top: 0,
          borderRadius: 1,
          pointerEvents: 'none',
          transition: `transform ${DURATION}ms ${EASING}, width ${DURATION}ms ${EASING}`,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
  return { containerRef, indicator };
}
