import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useGetCollectionsQuery } from '../../shared/api/api';
import type { RequestBody, RequestSpec } from '../../shared/api/types';
import { appearSx } from '../../shared/ui/motion';
import { panelSx } from '../../shared/ui/panel';
import AssertionsEditor from './AssertionsEditor';
import AuthEditor from './AuthEditor';
import BodyEditor from './BodyEditor';
import { HEADER_NAMES } from './headerNames';
import KeyValueTable from './KeyValueTable';
import OptionsEditor from './OptionsEditor';
import PathParams from './PathParams';
import { emptyRow, pathParamNames } from './spec';
import { draftChanged, type RequestTab } from './workspaceSlice';

const SECTIONS = ['params', 'headers', 'body', 'auth', 'assertions', 'options'] as const;
export type RequestSection = (typeof SECTIONS)[number];

type Props = {
  tab: RequestTab;
  section: RequestSection;
  onSectionChange: (section: RequestSection) => void;
};

export default function RequestEditor({ tab, section, onSectionChange }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { draft } = tab;
  const { data: collections } = useGetCollectionsQuery(tab.projectId);
  const collection = collections?.find((item) => item.id === tab.collectionId) ?? null;
  const pathParams = pathParamNames(draft.url);

  const change = (changes: Partial<RequestSpec>) =>
    dispatch(draftChanged({ tabId: tab.id, changes }));

  function changeBody(body: RequestBody) {
    // A body in a GET request is ignored by most servers.
    const starts = draft.body.mode === 'none' && body.mode !== 'none';
    change(starts && draft.method === 'GET' ? { body, method: 'POST' } : { body });
  }

  const counts: Partial<Record<RequestSection, number>> = {
    params: pathParams.length + draft.params.filter((row) => row.enabled && row.key).length,
    headers: draft.headers.filter((row) => row.enabled && row.key).length,
    assertions: draft.assertions.filter((item) => item.enabled).length,
  };
  const label = (name: RequestSection) =>
    counts[name] ? `${t(`requests.${name}`)} (${counts[name]})` : t(`requests.${name}`);

  return (
    <Stack sx={[panelSx, { height: '100%' }]}>
      <Tabs
        value={section}
        onChange={(_event, value: RequestSection) => onSectionChange(value)}
        variant="scrollable"
        aria-label={t('requests.section_label')}
        sx={{ px: 1, py: 0.75, flexShrink: 0 }}
      >
        {SECTIONS.map((name) => (
          <Tab
            key={name}
            value={name}
            label={label(name)}
            id={`request-tab-${name}`}
            aria-controls="request-section"
          />
        ))}
      </Tabs>
      <Box
        key={section}
        role="tabpanel"
        id="request-section"
        aria-labelledby={`request-tab-${section}`}
        sx={{ ...appearSx, flexGrow: 1, minHeight: 0, overflow: 'auto', p: 1.5, pt: 0.5 }}
      >
        {section === 'params' && (
          <>
            <PathParams
              names={pathParams}
              rows={draft.path_params}
              onChange={(path_params) => change({ path_params })}
            />
            <KeyValueTable
              label={t('requests.params')}
              rows={draft.params}
              createRow={emptyRow}
              onChange={(params) => change({ params })}
            />
          </>
        )}
        {section === 'headers' && (
          <KeyValueTable
            label={t('requests.headers')}
            rows={draft.headers}
            createRow={emptyRow}
            onChange={(headers) => change({ headers })}
            keyOptions={HEADER_NAMES}
          />
        )}
        {section === 'body' && <BodyEditor tab={tab} onChange={changeBody} />}
        {section === 'auth' && (
          <AuthEditor
            auth={draft.auth}
            onChange={(auth) => change({ auth })}
            collection={collection}
          />
        )}
        {section === 'assertions' && (
          <AssertionsEditor
            assertions={draft.assertions}
            onChange={(assertions) => change({ assertions })}
          />
        )}
        {section === 'options' && (
          <OptionsEditor options={draft.options} onChange={(options) => change({ options })} />
        )}
      </Box>
    </Stack>
  );
}
