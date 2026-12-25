import { useEffect, useRef, useState, type PointerEvent } from 'react';
import '@xterm/xterm/css/xterm.css';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import type { Terminal, TerminalMessage } from '../../shared/desktop/bridge';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { setOverlays } from '../../shared/ui/overlays';

const MIN = 120;

// The colors of the panel follow the theme in use.
function colors(host: HTMLElement) {
  const style = getComputedStyle(host);
  return {
    background: style.backgroundColor,
    foreground: style.color,
    cursor: style.color,
    selectionBackground: 'rgba(128, 128, 128, 0.35)',
  };
}

type Props = { terminal: Terminal; open: boolean };

export default function TerminalPanel({ terminal, open }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<{ xterm: XTerm; fit: FitAddon } | null>(null);
  const [height, setHeight] = useState(260);
  const [run, setRun] = useState(0);
  // `t` changes with the language and must not restart the shell.
  const texts = useRef(t);
  useEffect(() => {
    texts.current = t;
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const xterm = new XTerm({
      fontFamily: monoFamily,
      fontSize: 13,
      cursorBlink: true,
      theme: colors(element),
    });
    const fit = new FitAddon();
    xterm.loadAddon(fit);
    xterm.open(element);
    fit.fit();
    view.current = { xterm, fit };

    let id: number | null = null;
    let disposed = false;
    // Output can arrive before the number of the shell is known.
    const early: TerminalMessage[] = [];
    const report = (error: unknown) => console.error('[terminal]', error);
    function show(message: TerminalMessage) {
      if (message.id !== id) return;
      if (message.data) xterm.write(message.data);
      if (message.exit) xterm.write(`\r\n${texts.current('terminal.ended')}\r\n`);
    }
    const stop = terminal.listen((message) => (id === null ? early.push(message) : show(message)));
    terminal.open(xterm.cols, xterm.rows).then(
      (opened) => {
        if (disposed) return void terminal.close(opened).catch(report);
        id = opened;
        early.splice(0).forEach(show);
      },
      (error: unknown) => {
        report(error);
        xterm.write(texts.current('terminal.failed'));
      },
    );
    xterm.onData((data) => {
      if (id !== null) terminal.write(id, data).catch(report);
    });
    xterm.onResize(({ cols, rows }) => {
      if (id !== null) terminal.resize(id, cols, rows).catch(report);
    });
    xterm.attachCustomKeyEventHandler((event) => {
      // Ctrl+C copies when something is selected, as in code editors.
      if (event.ctrlKey && event.code === 'KeyC' && xterm.hasSelection()) return false;
      // These keys belong to the program, not to the shell.
      return !(
        event.ctrlKey &&
        (event.code === 'Backquote' || (event.shiftKey && event.code === 'KeyP'))
      );
    });
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            // A hidden panel has no size to fit into.
            if (element.clientHeight > 0) fit.fit();
          });
    observer?.observe(element);

    return () => {
      disposed = true;
      observer?.disconnect();
      stop();
      if (id !== null) terminal.close(id).catch(report);
      xterm.dispose();
      view.current = null;
    };
  }, [terminal, run]);

  useEffect(() => {
    if (open) view.current?.xterm.focus();
  }, [open, run]);

  // The CSS variables change after the theme is applied to the document.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (host.current && view.current) view.current.xterm.options.theme = colors(host.current);
    });
    return () => cancelAnimationFrame(frame);
  });

  function resize(event: PointerEvent) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bottom = event.currentTarget.parentElement?.getBoundingClientRect().bottom ?? 0;
    setHeight(Math.min(window.innerHeight - 160, Math.max(MIN, bottom - event.clientY)));
  }

  return (
    <Stack
      component="section"
      aria-label={t('terminal.title')}
      sx={{
        display: open ? 'flex' : 'none',
        height,
        flexShrink: 0,
        mr: { md: 1 },
        mb: { md: 1 },
        borderRadius: 1.5,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.default',
        overflow: 'hidden',
      }}
    >
      <Box
        role="separator"
        tabIndex={0}
        aria-label={t('response.resize')}
        aria-orientation="horizontal"
        aria-valuenow={height}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={resize}
        onKeyDown={(event) => {
          const step = event.key === 'ArrowUp' ? 20 : event.key === 'ArrowDown' ? -20 : 0;
          if (step) setHeight((current) => Math.max(MIN, current + step));
        }}
        sx={{
          height: 4,
          flexShrink: 0,
          cursor: 'row-resize',
          touchAction: 'none',
          '&:hover, &:focus-visible': { bgcolor: 'primary.main', outline: 'none' },
        }}
      />
      <Stack direction="row" sx={{ alignItems: 'center', px: 1.5, gap: 0.5 }}>
        <Typography component="h2" variant="subtitle2" sx={{ mr: 'auto' }}>
          {t('terminal.title')}
        </Typography>
        <IconButton
          size="small"
          aria-label={t('terminal.restart')}
          title={t('terminal.restart')}
          onClick={() => setRun((current) => current + 1)}
        >
          <RestartAltRoundedIcon fontSize="small" />
        </IconButton>
        <IconButton
          size="small"
          aria-label={t('terminal.close')}
          title={t('terminal.close')}
          onClick={() => setOverlays({ terminal: false })}
        >
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Box
        ref={host}
        sx={{
          flexGrow: 1,
          minHeight: 0,
          px: 1.5,
          bgcolor: (theme.vars ?? theme).palette.background.default,
          color: (theme.vars ?? theme).palette.text.primary,
        }}
      />
    </Stack>
  );
}
