import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import { useTranslation } from 'react-i18next';
import { useAppDispatch, useAppSelector } from '../../app/store';
import { noticeClosed } from './noticeSlice';

export default function NoticeBar() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const notice = useAppSelector((state) => state.notice.current);
  if (!notice) return null;
  const close = () => dispatch(noticeClosed());
  return (
    <Snackbar
      key={notice.id}
      open
      autoHideDuration={notice.severity === 'success' ? 2500 : null}
      onClose={(_event, reason) => reason !== 'clickaway' && close()}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
    >
      <Alert
        severity={notice.severity}
        onClose={close}
        closeText={t('common.close')}
        sx={{ whiteSpace: 'pre-line', maxWidth: 480 }}
      >
        {notice.text}
      </Alert>
    </Snackbar>
  );
}
