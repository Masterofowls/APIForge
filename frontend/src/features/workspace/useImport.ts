import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useImportDocumentMutation, useRestoreBackupMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { ImportResult } from '../../shared/api/types';
import { environmentSelected, projectSelected } from '../requests/workspaceSlice';
import { useProject } from './useProject';

export type ImportReport = { text: string; severity: 'success' | 'info' | 'error' };

const isBackup = (name: string) => /\.(apiforge|zip)$/i.test(name);
const isDocument = (name: string) => /\.(json|ya?ml)$/i.test(name);

/** Imports Postman and OpenAPI documents into the open project and restores backups next to it. */
export function useImport() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const [importDocument] = useImportDocumentMutation();
  const [restoreBackup] = useRestoreBackupMutation();

  /** The imported requests take their variables from the environment that came with them. */
  function selectEnvironment({ collection_name, environment_id }: ImportResult) {
    if (collection_name === null || !environment_id) return;
    dispatch(environmentSelected({ projectId: project.id, environmentId: environment_id }));
  }

  function describe(result: ImportResult): string {
    if (result.collection_name === null) {
      return t('collections.import_environment_done', { name: result.environment_name });
    }
    const lines = [
      t('collections.import_done', { name: result.collection_name }),
      t('collections.import_requests', { count: result.requests }),
    ];
    if (result.environment_name) {
      lines.push(t('collections.import_environment', { name: result.environment_name }));
    }
    if (result.warnings.length > 0) {
      lines.push(
        t('collections.import_warnings'),
        ...result.warnings.map(({ code, count }) => t(`collections.warning_${code}`, { count })),
      );
    }
    return lines.join('\n');
  }

  async function importText(source: { content: string } | { url: string }): Promise<ImportReport> {
    const result = await importDocument({ projectId: project.id, ...source }).unwrap();
    selectEnvironment(result);
    return { text: describe(result), severity: result.warnings.length > 0 ? 'info' : 'success' };
  }

  async function importFile(file: File): Promise<ImportReport> {
    if (isBackup(file.name)) {
      const projects = await restoreBackup(file).unwrap();
      if (projects[0]) dispatch(projectSelected(projects[0].id));
      const names = projects.map((item) => item.name).join(', ');
      return { text: t('backup.restored', { names }), severity: 'success' };
    }
    if (isDocument(file.name)) return importText({ content: await file.text() });
    return { text: t('import.unsupported', { name: file.name }), severity: 'error' };
  }

  async function importFiles(files: File[]): Promise<ImportReport> {
    const reports: ImportReport[] = [];
    // One by one, so that collections keep the order of the files.
    for (const file of files) {
      try {
        reports.push(await importFile(file));
      } catch (failure) {
        reports.push({ text: `${file.name}: ${errorText(t, failure)}`, severity: 'error' });
      }
    }
    const severity = (['error', 'info'] as const).find((level) =>
      reports.some((report) => report.severity === level),
    );
    return {
      text: reports.map((report) => report.text).join('\n\n'),
      severity: severity ?? 'success',
    };
  }

  return { importText, importFiles };
}
