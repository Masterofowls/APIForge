import { useTranslation } from 'react-i18next';
import { useLazyPreviewRequestQuery } from '../../shared/api/api';
import type { RequestSpec } from '../../shared/api/types';
import { copyText } from '../../shared/lib/clipboard';
import { useNotify } from '../../shared/ui/useNotify';
import { useEnvironment } from '../environments/useEnvironment';
import { useProject } from '../workspace/useProject';

/** Secrets stay hidden in the copied command; the preview can show them. */
export function useCopyCurl() {
  const { t } = useTranslation();
  const { notify, notifyError } = useNotify();
  const project = useProject();
  const { selected } = useEnvironment();
  const [previewRequest] = useLazyPreviewRequestQuery();

  return async (spec: RequestSpec, collectionId: string | null) => {
    try {
      const preview = await previewRequest({
        project_id: project.id,
        environment_id: selected?.id ?? null,
        collection_id: collectionId,
        spec,
        show_secrets: false,
      }).unwrap();
      await copyText(preview.code.curl);
      notify(t(preview.has_secrets ? 'requests.copied_masked' : 'common.copied'));
    } catch (error) {
      if (error instanceof DOMException) notify(t('common.copy_failed'), 'error');
      else notifyError(error);
    }
  };
}
