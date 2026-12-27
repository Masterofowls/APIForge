import type { ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import ProjectGate from './ProjectGate';
import RouteError from './RouteError';
import Skeletons from '../shared/ui/Skeletons';

type PageModule = Promise<{ default: ComponentType }>;

const pages = {
  dashboard: () => import('../pages/DashboardPage'),
  requests: () => import('../pages/RequestsPage'),
  environments: () => import('../pages/EnvironmentsPage'),
  runs: () => import('../pages/RunsPage'),
  run: () => import('../pages/RunPage'),
  history: () => import('../pages/HistoryPage'),
  compare: () => import('../pages/ComparePage'),
  notFound: () => import('../pages/NotFoundPage'),
};

// The router loads a page before it leaves the current one, so no spinner blinks in between.
const page = (load: () => PageModule) => async () => ({ Component: (await load()).default });

export const router = createBrowserRouter([
  {
    path: '/',
    element: <ProjectGate />,
    errorElement: <RouteError />,
    HydrateFallback: () => <Skeletons shape="window" />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: page(pages.dashboard) },
          { path: 'requests', lazy: page(pages.requests) },
          { path: 'environments', lazy: page(pages.environments) },
          { path: 'runs', lazy: page(pages.runs) },
          { path: 'runs/:runId', lazy: page(pages.run) },
          { path: 'history', lazy: page(pages.history) },
          { path: 'history/compare', lazy: page(pages.compare) },
          { path: '*', lazy: page(pages.notFound) },
        ],
      },
    ],
  },
]);

/** Fetches the other pages while the window is idle; a failure shows up on opening a page. */
export function preloadPages() {
  const load = () => void Promise.allSettled(Object.values(pages).map((loadPage) => loadPage()));
  if ('requestIdleCallback' in window) window.requestIdleCallback(load);
  else setTimeout(load, 1500);
}
