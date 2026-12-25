import { useRef } from 'react';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { useUploadFileMutation } from '../../shared/api/api';
import { useNotify } from '../../shared/ui/useNotify';

type Props = {
  fileName: string | null;
  onPick: (file: { file_id: string; file_name: string }) => void;
};

export default function FilePicker({ fileName, onPick }: Props) {
  const { t } = useTranslation();
  const { notifyError } = useNotify();
  const [upload, { isLoading }] = useUploadFileMutation();
  const input = useRef<HTMLInputElement>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    try {
      const stored = await upload(file).unwrap();
      onPick({ file_id: stored.id, file_name: stored.name });
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <>
      <Button
        size="small"
        startIcon={<UploadFileRoundedIcon />}
        loading={isLoading}
        onClick={() => input.current?.click()}
        sx={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {fileName ?? t('requests.choose_file')}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={t('requests.choose_file')}
        onChange={(event) => {
          void handleFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </>
  );
}
