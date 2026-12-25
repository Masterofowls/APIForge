import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '../../test/renderPage';
import SampleRunButton from './SampleRunButton';

const samples = { collection_id: 'c', environment_id: 'e', service: 'httpbin' };

describe('SampleRunButton', () => {
  it('runs the sample collection with its environment and opens the report', async () => {
    const start = vi.fn(() => ({ id: 'r1' }));
    renderPage(<SampleRunButton />, {
      'POST /projects/p/samples': () => samples,
      'POST /collections/c/runs': start,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Запустить тестовые запросы' }));
    expect(await screen.findByText('path: /runs/r1')).toBeVisible();
    expect(start).toHaveBeenCalledWith({ environment_id: 'e' });
    expect(await screen.findByText(/httpbin/)).toBeVisible();
  });

  it('stays on the page and explains the reason when no service answers', async () => {
    const start = vi.fn();
    renderPage(<SampleRunButton />, {
      'POST /projects/p/samples': () => {
        throw new Error('offline');
      },
      'POST /collections/c/runs': start,
    });
    const button = screen.getByRole('button', { name: 'Запустить тестовые запросы' });
    await userEvent.click(button);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(button).toBeEnabled();
    expect(start).not.toHaveBeenCalled();
  });
});
