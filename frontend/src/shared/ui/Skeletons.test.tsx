import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import '../i18n';
import Skeletons, { type SkeletonShape } from './Skeletons';

it.each<SkeletonShape>(['rows', 'cards', 'split', 'window'])(
  'announces the loading behind the outline of %s',
  (shape) => {
    const { container } = render(<Skeletons shape={shape} />);
    expect(screen.getByRole('status').getAttribute('aria-label')).toBeTruthy();
    expect(container.querySelector('.MuiSkeleton-root')).not.toBeNull();
  },
);
