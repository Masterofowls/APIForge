import { createApi, fetchBaseQuery, type BaseQueryFn } from '@reduxjs/toolkit/query/react';
import { saveBlob } from '../lib/download';
import type { FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { backendConfig } from './backend';
import type {
  Collection,
  Dashboard,
  Environment,
  ExecutionResult,
  Gist,
  GitHubAccount,
  GitHubCode,
  GitHubPoll,
  Repositories,
  RepositoryFiles,
  HistoryDetail,
  HistoryItem,
  ImportPreview,
  ImportResult,
  Page,
  Preview,
  Project,
  RequestSpec,
  RunDetail,
  RunSummary,
  SamplesResult,
  SavedRequest,
  VariableInput,
} from './types';

const baseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = (
  args,
  api,
  extra,
) => {
  const { baseUrl, token } = backendConfig();
  return fetchBaseQuery({
    baseUrl: `${baseUrl}/api`,
    prepareHeaders: (headers) => headers.set('X-APIForge-Token', token),
  })(args, api, extra);
};

type RequestArgs = {
  project_id: string;
  environment_id: string | null;
  collection_id: string | null;
  spec: RequestSpec;
};
type ExecuteArgs = RequestArgs & { request_name: string };
type CollectionChanges = Partial<Pick<Collection, 'name' | 'auth' | 'color' | 'icon'>>;

export const api = createApi({
  baseQuery,
  tagTypes: [
    'Project',
    'Collection',
    'Request',
    'Environment',
    'History',
    'Run',
    'Dashboard',
    'GitHub',
    'Gist',
  ],
  endpoints: (build) => ({
    getProjects: build.query<Project[], void>({
      query: () => '/projects',
      providesTags: ['Project'],
    }),
    createProject: build.mutation<Project, string>({
      query: (name) => ({ url: '/projects', method: 'POST', body: { name } }),
      invalidatesTags: ['Project'],
    }),
    openDefaultProject: build.mutation<Project, string>({
      query: (name) => ({ url: '/projects/default', method: 'POST', body: { name } }),
      invalidatesTags: ['Project'],
    }),
    renameProject: build.mutation<Project, { id: string; name: string }>({
      query: ({ id, name }) => ({ url: `/projects/${id}`, method: 'PATCH', body: { name } }),
      invalidatesTags: ['Project'],
    }),
    deleteProject: build.mutation<void, string>({
      query: (id) => ({ url: `/projects/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Project'],
    }),

    getCollections: build.query<Collection[], string>({
      query: (projectId) => `/projects/${projectId}/collections`,
      providesTags: ['Collection'],
    }),
    createCollection: build.mutation<Collection, { project_id: string; name: string }>({
      query: (body) => ({ url: '/collections', method: 'POST', body }),
      invalidatesTags: ['Collection'],
    }),
    updateCollection: build.mutation<Collection, { id: string } & CollectionChanges>({
      query: ({ id, ...body }) => ({ url: `/collections/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Collection'],
    }),
    deleteCollection: build.mutation<void, string>({
      query: (id) => ({ url: `/collections/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Collection', 'Request', 'Run'],
    }),
    duplicateCollection: build.mutation<Collection, { id: string; name: string }>({
      query: ({ id, name }) => ({
        url: `/collections/${id}/duplicate`,
        method: 'POST',
        body: { name },
      }),
      invalidatesTags: ['Collection'],
    }),
    reorderCollections: build.mutation<void, { projectId: string; ids: string[] }>({
      query: ({ projectId, ids }) => ({
        url: `/projects/${projectId}/collection-order`,
        method: 'PUT',
        body: { collection_ids: ids },
      }),
      onQueryStarted: ({ projectId, ids }, { dispatch, queryFulfilled }) => {
        const patch = dispatch(
          api.util.updateQueryData('getCollections', projectId, (draft) => {
            draft.sort((left, right) => ids.indexOf(left.id) - ids.indexOf(right.id));
          }),
        );
        queryFulfilled.catch(patch.undo);
      },
      invalidatesTags: ['Collection'],
    }),
    moveRequest: build.mutation<
      SavedRequest,
      { projectId: string; id: string; collectionId: string; position: number }
    >({
      query: ({ id, collectionId, position }) => ({
        url: `/requests/${id}`,
        method: 'PATCH',
        body: { collection_id: collectionId, position },
      }),
      // The row stays where it was dropped instead of jumping back until the server answers.
      onQueryStarted: ({ projectId, id, collectionId, position }, api_) => {
        const patch = api_.dispatch(
          api.util.updateQueryData('getCollections', projectId, (draft) => {
            const source = draft.find((item) => item.requests.some((row) => row.id === id));
            const target = draft.find((item) => item.id === collectionId);
            if (!source || !target) return;
            const index = source.requests.findIndex((row) => row.id === id);
            const [request] = source.requests.splice(index, 1);
            target.requests.splice(position, 0, { ...request, collection_id: collectionId });
          }),
        );
        api_.queryFulfilled.catch(patch.undo);
      },
      invalidatesTags: (_result, _error, { id }) => ['Collection', { type: 'Request', id }],
    }),

    getRequest: build.query<SavedRequest, string>({
      query: (id) => `/requests/${id}`,
      providesTags: (_result, _error, id) => [{ type: 'Request', id }],
    }),
    createRequest: build.mutation<
      SavedRequest,
      { collection_id: string; name: string; spec: RequestSpec }
    >({
      query: (body) => ({ url: '/requests', method: 'POST', body }),
      invalidatesTags: ['Collection'],
    }),
    updateRequest: build.mutation<SavedRequest, { id: string; name?: string; spec?: RequestSpec }>({
      query: ({ id, ...body }) => ({ url: `/requests/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_result, _error, { id }) => ['Collection', { type: 'Request', id }],
    }),
    deleteRequest: build.mutation<void, string>({
      query: (id) => ({ url: `/requests/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Collection'],
    }),

    getEnvironments: build.query<Environment[], string>({
      query: (projectId) => `/projects/${projectId}/environments`,
      providesTags: ['Environment'],
    }),
    createEnvironment: build.mutation<Environment, { project_id: string; name: string }>({
      query: (body) => ({ url: '/environments', method: 'POST', body }),
      invalidatesTags: ['Environment'],
    }),
    updateEnvironment: build.mutation<
      Environment,
      { id: string; name?: string; variables?: VariableInput[] }
    >({
      query: ({ id, ...body }) => ({ url: `/environments/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Environment'],
    }),
    duplicateEnvironment: build.mutation<Environment, { id: string; name: string }>({
      query: ({ id, name }) => ({
        url: `/environments/${id}/duplicate`,
        method: 'POST',
        body: { name },
      }),
      invalidatesTags: ['Environment'],
    }),
    renameVariable: build.mutation<
      { environments: number; requests: number },
      { projectId: string; old_key: string; new_key: string }
    >({
      query: ({ projectId, ...body }) => ({
        url: `/projects/${projectId}/variables/rename`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Environment', 'Collection', 'Request'],
    }),
    deleteEnvironment: build.mutation<void, string>({
      query: (id) => ({ url: `/environments/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Environment'],
    }),

    execute: build.mutation<ExecutionResult, ExecuteArgs>({
      query: (body) => ({ url: '/execute', method: 'POST', body }),
      invalidatesTags: ['History', 'Dashboard'],
    }),
    previewRequest: build.query<Preview, RequestArgs & { show_secrets: boolean }>({
      query: (body) => ({ url: '/preview', method: 'POST', body }),
      keepUnusedDataFor: 0,
    }),
    sendHidden: build.mutation<ExecutionResult, RequestArgs>({
      query: (body) => ({
        url: '/execute',
        method: 'POST',
        body: { ...body, save_history: false },
      }),
    }),
    filterResponse: build.mutation<{ result: string | null }, { path: string; body: string }>({
      query: (body) => ({ url: '/response/filter', method: 'POST', body }),
    }),
    parseCurl: build.mutation<{ spec: RequestSpec; files_skipped: number }, string>({
      query: (command) => ({ url: '/curl/parse', method: 'POST', body: { command } }),
    }),
    uploadFile: build.mutation<{ id: string; name: string; size: number }, File>({
      query: (file) => {
        const body = new FormData();
        body.append('file', file);
        return { url: '/files', method: 'POST', body };
      },
    }),

    getHistory: build.query<
      Page<HistoryItem>,
      { projectId: string; search: string; limit: number; offset: number }
    >({
      query: ({ projectId, ...params }) => ({ url: `/projects/${projectId}/history`, params }),
      providesTags: ['History'],
    }),
    getHistoryEntry: build.query<HistoryDetail, string>({ query: (id) => `/history/${id}` }),
    clearHistory: build.mutation<void, string>({
      query: (projectId) => ({ url: `/projects/${projectId}/history`, method: 'DELETE' }),
      invalidatesTags: ['History', 'Dashboard'],
    }),

    getRuns: build.query<Page<RunSummary>, { projectId: string; limit: number; offset: number }>({
      query: ({ projectId, ...params }) => ({ url: `/projects/${projectId}/runs`, params }),
      providesTags: [{ type: 'Run', id: 'LIST' }],
    }),
    getRun: build.query<RunDetail, string>({
      query: (id) => `/runs/${id}`,
      providesTags: (_result, _error, id) => [{ type: 'Run', id }],
    }),
    startRun: build.mutation<RunSummary, { collectionId: string; environment_id: string | null }>({
      query: ({ collectionId, environment_id }) => ({
        url: `/collections/${collectionId}/runs`,
        method: 'POST',
        body: { environment_id },
      }),
      invalidatesTags: ['Run'],
    }),
    cancelRun: build.mutation<void, string>({
      query: (id) => ({ url: `/runs/${id}/cancel`, method: 'POST' }),
    }),
    deleteRun: build.mutation<void, string>({
      query: (id) => ({ url: `/runs/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Dashboard', { type: 'Run', id: 'LIST' }],
    }),

    getDashboard: build.query<Dashboard, string>({
      query: (projectId) => `/projects/${projectId}/dashboard`,
      providesTags: ['Dashboard'],
    }),
    createBackup: build.mutation<null, { projectId: string | null; secrets: boolean }>({
      query: ({ projectId, secrets }) => ({
        url: '/backup',
        params: { ...(projectId && { project_id: projectId }), secrets },
        // The archive goes straight to a file: the store keeps only serializable data.
        responseHandler: async (response) => {
          if (!response.ok) return response.json();
          const day = new Date().toISOString().slice(0, 10);
          saveBlob(await response.blob(), `apiforge-${day}.apiforge`);
          return null;
        },
      }),
    }),
    restoreBackup: build.mutation<Project[], File>({
      query: (file) => {
        const body = new FormData();
        body.append('file', file);
        return { url: '/backup/restore', method: 'POST', body };
      },
      invalidatesTags: ['Project'],
    }),
    getGitHubAccount: build.query<GitHubAccount, void>({
      query: () => '/github/account',
      providesTags: ['GitHub'],
    }),
    startGitHubLogin: build.mutation<GitHubCode, void>({
      query: () => ({ url: '/github/login', method: 'POST' }),
    }),
    pollGitHubLogin: build.mutation<GitHubPoll, void>({
      query: () => ({ url: '/github/login/poll', method: 'POST' }),
      invalidatesTags: (result) => (result?.state === 'connected' ? ['GitHub', 'Gist'] : []),
    }),
    signOutGitHub: build.mutation<void, void>({
      query: () => ({ url: '/github/login', method: 'DELETE' }),
      invalidatesTags: ['GitHub', 'Gist'],
    }),
    getGist: build.query<Gist, void>({ query: () => '/github/gist', providesTags: ['Gist'] }),
    saveGist: build.mutation<Gist, void>({
      query: () => ({ url: '/github/gist', method: 'POST' }),
      invalidatesTags: ['Gist'],
    }),
    restoreGist: build.mutation<Project[], void>({
      query: () => ({ url: '/github/gist/restore', method: 'POST' }),
      invalidatesTags: ['Project'],
    }),
    getRepositories: build.query<Repositories, number>({
      query: (page) => `/github/repositories?page=${page}`,
      providesTags: ['GitHub'],
    }),
    getRepositoryFiles: build.query<RepositoryFiles, string>({
      query: (repository) => `/github/repositories/${repository}/files`,
    }),
    readRepositoryFile: build.mutation<{ content: string }, { repository: string; path: string }>({
      query: ({ repository, path }) => ({
        url: `/github/repositories/${repository}/file`,
        params: { path },
      }),
    }),
    previewImport: build.mutation<
      ImportPreview,
      { projectId: string; content?: string; url?: string }
    >({
      query: ({ projectId, ...body }) => ({
        url: `/projects/${projectId}/import/preview`,
        method: 'POST',
        body,
      }),
    }),
    importDocument: build.mutation<
      ImportResult,
      { projectId: string; content?: string; url?: string }
    >({
      query: ({ projectId, ...body }) => ({
        url: `/projects/${projectId}/import`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Collection', 'Environment'],
    }),
    prepareSamples: build.mutation<SamplesResult, string>({
      query: (projectId) => ({ url: `/projects/${projectId}/samples`, method: 'POST' }),
      invalidatesTags: ['Collection', 'Environment'],
    }),
    exportPostman: build.query<unknown, string>({
      query: (collectionId) => `/collections/${collectionId}/export/postman`,
      keepUnusedDataFor: 0,
    }),
  }),
});

export const {
  useGetProjectsQuery,
  useCreateProjectMutation,
  useOpenDefaultProjectMutation,
  useRenameProjectMutation,
  useDeleteProjectMutation,
  useGetCollectionsQuery,
  useCreateCollectionMutation,
  useUpdateCollectionMutation,
  useDuplicateCollectionMutation,
  useReorderCollectionsMutation,
  useDeleteCollectionMutation,
  useMoveRequestMutation,
  useLazyGetRequestQuery,
  useCreateRequestMutation,
  useUpdateRequestMutation,
  useDeleteRequestMutation,
  useGetEnvironmentsQuery,
  useCreateEnvironmentMutation,
  useUpdateEnvironmentMutation,
  useDeleteEnvironmentMutation,
  useDuplicateEnvironmentMutation,
  useRenameVariableMutation,
  usePreviewRequestQuery,
  useLazyPreviewRequestQuery,
  useSendHiddenMutation,
  useFilterResponseMutation,
  useParseCurlMutation,
  useUploadFileMutation,
  useGetHistoryQuery,
  useGetHistoryEntryQuery,
  useLazyGetHistoryEntryQuery,
  useClearHistoryMutation,
  useGetRunsQuery,
  useGetRunQuery,
  useStartRunMutation,
  useCancelRunMutation,
  useDeleteRunMutation,
  useGetDashboardQuery,
  useImportDocumentMutation,
  usePreviewImportMutation,
  useGetGitHubAccountQuery,
  useStartGitHubLoginMutation,
  usePollGitHubLoginMutation,
  useSignOutGitHubMutation,
  useGetGistQuery,
  useSaveGistMutation,
  useRestoreGistMutation,
  useGetRepositoriesQuery,
  useGetRepositoryFilesQuery,
  useReadRepositoryFileMutation,
  useCreateBackupMutation,
  useRestoreBackupMutation,
  usePrepareSamplesMutation,
  useLazyExportPostmanQuery,
} = api;
