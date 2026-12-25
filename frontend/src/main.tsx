import { StrictMode } from 'react';
import '@fontsource-variable/golos-text';
import '@fontsource-variable/jetbrains-mono';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router';
import BackendGate from './app/BackendGate';
import { loadWorkspace } from './app/persistence';
import { preloadPages, router } from './app/router';
import { persistWorkspace, setupStore } from './app/store';
import './shared/i18n';
import AppTheme from './shared/theme/AppTheme';
import NoticeBar from './shared/ui/NoticeBar';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

const store = setupStore({ workspace: loadWorkspace() });
persistWorkspace(store);

preloadPages();

createRoot(root).render(
  <StrictMode>
    <Provider store={store}>
      <AppTheme>
        <BackendGate>
          <RouterProvider router={router} />
        </BackendGate>
        <NoticeBar />
      </AppTheme>
    </Provider>
  </StrictMode>,
);
