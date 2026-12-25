import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { failure, renderPage } from '../test/renderPage';
import { resetOverlays } from '../shared/ui/overlays';
import ProjectGate from './ProjectGate';

const project = { id: 'p', name: 'Мой проект' };

afterEach(resetOverlays);

it('creates the first project without asking', async () => {
  const projects: object[] = [];
  const names: unknown[] = [];
  renderPage(<ProjectGate />, {
    'GET /projects': () => [...projects],
    'POST /projects/default': (body) => {
      names.push(body);
      if (projects.length === 0) projects.push(project);
      return project;
    },
  });
  expect(await screen.findByRole('button', { name: 'Проект: Мой проект' })).toBeVisible();
  expect(names[0]).toEqual({ name: 'Мой проект' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('opens the backup from the settings', async () => {
  const user = userEvent.setup();
  renderPage(<ProjectGate />, { 'GET /projects': () => [project] });
  await user.click(await screen.findByRole('button', { name: 'Управление' }));
  await user.click(screen.getByRole('menuitem', { name: 'Настройки' }));
  await user.click(await screen.findByRole('tab', { name: 'Данные' }));
  await user.click(screen.getByRole('button', { name: 'Резервная копия' }));
  expect(await screen.findByRole('dialog', { name: 'Резервная копия' })).toBeVisible();
});

it('shows why the first project was not created', async () => {
  renderPage(<ProjectGate />, {
    'GET /projects': () => [],
    'POST /projects/default': () => failure('storage'),
  });
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Повторить' })).toBeVisible();
});
