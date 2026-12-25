import { useEffect, useRef, useState } from 'react';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import Backdrop from '@mui/material/Backdrop';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { useNotify } from '../../shared/ui/useNotify';
import { useImport } from './useImport';

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
const dialogIsOpen = () => document.querySelector('[role="dialog"]') !== null;

/** Imports files dropped on the window. */
export default function FileDrop() {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const { importFiles } = useImport();
  const [over, setOver] = useState(false);

  async function importAll(files: File[]) {
    if (files.length === 0) return;
    const { text, severity } = await importFiles(files);
    notify(text, severity);
  }

  const latest = useRef(importAll);
  useEffect(() => {
    latest.current = importAll;
  });

  useEffect(() => {
    // A child under the pointer changes often, and every change sends a pair of enter and leave.
    let depth = 0;
    function handleDrag(event: DragEvent) {
      if (!hasFiles(event)) return;
      if (event.target instanceof Element && event.target.closest('[data-drop-zone]')) return;
      // The capture phase runs before the code editor, which would paste the file as text.
      event.preventDefault();
      event.stopPropagation();
      const blocked = dialogIsOpen();
      if (event.dataTransfer) event.dataTransfer.dropEffect = blocked ? 'none' : 'copy';
      if (event.type === 'dragenter') depth += 1;
      if (event.type === 'dragleave') depth -= 1;
      if (event.type === 'drop') {
        depth = 0;
        if (!blocked) void latest.current(Array.from(event.dataTransfer?.files ?? []));
      }
      setOver(depth > 0 && !blocked);
    }
    const types = ['dragenter', 'dragover', 'dragleave', 'drop'] as const;
    types.forEach((type) => window.addEventListener(type, handleDrag, true));
    return () => types.forEach((type) => window.removeEventListener(type, handleDrag, true));
  }, []);

  return (
    <Backdrop open={over} sx={{ zIndex: 'tooltip', pointerEvents: 'none' }}>
      <Stack
        role="status"
        sx={{
          alignItems: 'center',
          gap: 1,
          px: 5,
          py: 4,
          border: '2px dashed',
          borderColor: 'primary.main',
          borderRadius: 2,
          bgcolor: 'background.default',
        }}
      >
        <UploadFileRoundedIcon color="primary" sx={{ fontSize: 32 }} />
        {over && t('import.drop')}
      </Stack>
    </Backdrop>
  );
}
