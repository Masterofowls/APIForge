import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { vi } from 'vitest';
import { setupStore } from '../app/store';
import { ProjectContext } from '../features/workspace/useProject';
import { connectBackend } from '../shared/api/backend';
import NoticeBar from '../shared/ui/NoticeBar';
import AppTheme from '../shared/theme/AppTheme';

class Failure {
  code: string;
  constructor(code: string) {
    this.code = code;
  }
}

/** Makes a handler answer with an error of the server. */
export const failure = (code: string) => new Failure(code);

export type Backend = Record<string, (body: unknown) => unknown>;

function CurrentPath() {
  const { pathname, search } = useLocation();
  return <p>path: {pathname + search}</p>;
}

/** Renders a page inside project "p"; list endpoints answer with an empty list by default. */
export function renderPage(page: ReactNode, backend: Backend, path = '/', url = path) {
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname.replace(/^\/api/, '');
    const isJson = request.headers.get('content-type')?.includes('json');
    const text = isJson ? await request.clone().text() : '';
    const handler = backend[`${request.method} ${path}`] ?? (() => []);
    const answer = await handler(text ? JSON.parse(text) : undefined);
    if (answer instanceof Failure) {
      const error = { code: answer.code, message: '', details: {} };
      return Response.json({ error }, { status: 422 });
    }
    return Response.json(answer);
  });
  connectBackend();
  return render(
    <Provider store={setupStore()}>
      <AppTheme>
        <ProjectContext value={{ id: 'p', name: 'Магазин' }}>
          <MemoryRouter initialEntries={[url]}>
            <Routes>
              <Route path={path} element={page} />
              <Route path="*" element={<CurrentPath />} />
            </Routes>
          </MemoryRouter>
        </ProjectContext>
        <NoticeBar />
      </AppTheme>
    </Provider>,
  );
}
