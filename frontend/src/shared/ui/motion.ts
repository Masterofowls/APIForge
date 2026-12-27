import { keyframes } from '@mui/material/styles';

const appear = keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const rise = keyframes({
  from: { opacity: 0, transform: 'translateY(6px)' },
  to: { opacity: 1, transform: 'none' },
});

export const EASING = 'cubic-bezier(0.2, 0, 0, 1)';
export const DURATION = 220;

/** For content that replaces other content in the same place. */
export const appearSx = { animation: `${rise} ${DURATION}ms ${EASING}` };
/** For waiting signs: they show up only when the wait is noticeable. */
export const lateSx = { animation: `${appear} ${DURATION}ms ease-out 250ms both` };
