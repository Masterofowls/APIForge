import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { errorText } from '../api/errors';
import { noticeShown } from './noticeSlice';

export function useNotify() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const notify = useCallback(
    (text: string, severity: 'success' | 'info' | 'error' = 'success') => {
      dispatch(noticeShown({ text, severity }));
    },
    [dispatch],
  );
  const notifyError = useCallback(
    (error: unknown) => notify(errorText(t, error), 'error'),
    [notify, t],
  );
  return { notify, notifyError };
}
