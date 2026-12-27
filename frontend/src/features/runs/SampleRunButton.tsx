import { useState } from 'react';
import Button, { type ButtonProps } from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAppDispatch } from '../../app/store';
import { usePrepareSamplesMutation, useStartRunMutation } from '../../shared/api/api';
import { useNotify } from '../../shared/ui/useNotify';
import { environmentSelected } from '../requests/workspaceSlice';
import { useProject } from '../workspace/useProject';

/** Adds the sample collection if needed and runs it against a public echo service. */
export default function SampleRunButton({ variant = 'outlined', size }: ButtonProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { notify, notifyError } = useNotify();
  const project = useProject();
  const [prepareSamples] = usePrepareSamplesMutation();
  const [startRun] = useStartRunMutation();
  const [starting, setStarting] = useState(false);

  async function handleClick() {
    setStarting(true);
    try {
      const samples = await prepareSamples(project.id).unwrap();
      dispatch(
        environmentSelected({ projectId: project.id, environmentId: samples.environment_id }),
      );
      const run = await startRun({
        collectionId: samples.collection_id,
        environment_id: samples.environment_id,
      }).unwrap();
      notify(t('samples.started', { service: samples.service }));
      await navigate(`/runs/${run.id}`, { viewTransition: true });
    } catch (error) {
      notifyError(error);
    } finally {
      setStarting(false);
    }
  }

  return (
    <Button variant={variant} size={size} loading={starting} onClick={() => void handleClick()}>
      {t('samples.run')}
    </Button>
  );
}
