import { useState } from 'react';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import IconButton from '@mui/material/IconButton';
import { useTranslation } from 'react-i18next';
import { useLazyPreviewRequestQuery } from '../../shared/api/api';
import { copyText } from '../../shared/lib/clipboard';
import ActionsMenu from '../../shared/ui/ActionsMenu';
import { openExternal } from '../../shared/ui/openLink';
import { useNotify } from '../../shared/ui/useNotify';
import { useEnvironment } from '../environments/useEnvironment';
import BulkDialog from './BulkDialog';
import type { RequestTab } from './workspaceSlice';

/** Copy and open the address with its variables filled in. */
export default function UrlActions({ tab }: { tab: RequestTab }) {
  const { t } = useTranslation();
  const { notify, notifyError } = useNotify();
  const { selected } = useEnvironment();
  const [previewRequest] = useLazyPreviewRequestQuery();
  const [bulk, setBulk] = useState(false);
  const empty = !tab.draft.url.trim();

  const resolve = (showSecrets: boolean) =>
    previewRequest({
      project_id: tab.projectId,
      environment_id: selected?.id ?? null,
      collection_id: tab.collectionId,
      spec: tab.draft,
      show_secrets: showSecrets,
    }).unwrap();

  async function copy() {
    try {
      const preview = await resolve(false);
      await copyText(preview.url);
      notify(t(preview.url.includes('••') ? 'requests.copied_masked' : 'common.copied'));
    } catch (error) {
      if (error instanceof DOMException) notify(t('common.copy_failed'), 'error');
      else notifyError(error);
    }
  }

  async function open(inApp: boolean) {
    try {
      const { url } = await resolve(true);
      if (!/^https?:\/\//i.test(url)) notify(t('requests.not_a_page'), 'info');
      else if (inApp && window.desktop) await window.desktop.openPreview(url);
      else openExternal(url);
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <>
      <IconButton
        size="small"
        aria-label={t('requests.copy_url')}
        title={t('requests.copy_url')}
        disabled={empty}
        onClick={() => void copy()}
      >
        <ContentCopyRoundedIcon fontSize="small" />
      </IconButton>
      <ActionsMenu
        label={t('requests.url_actions')}
        actions={[
          { label: t('requests.open_browser'), disabled: empty, onSelect: () => void open(false) },
          ...(window.desktop
            ? [{ label: t('requests.open_view'), disabled: empty, onSelect: () => void open(true) }]
            : []),
          { label: t('bulk.title'), disabled: empty, onSelect: () => setBulk(true) },
        ]}
      />
      {bulk && <BulkDialog tab={tab} onClose={() => setBulk(false)} />}
    </>
  );
}
