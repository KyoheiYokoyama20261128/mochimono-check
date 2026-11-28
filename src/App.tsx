import { Outlet, RouterProvider, ScrollRestoration, createHashRouter } from 'react-router';
import type { AppRuntime, Services } from './composition';
import { AppSettingsPage } from './ui/pages/AppSettingsPage';
import { ChecklistEditPage } from './ui/pages/ChecklistEditPage';
import { ChecklistPage } from './ui/pages/ChecklistPage';
import { ChecklistSettingsPage } from './ui/pages/ChecklistSettingsPage';
import { ListIndexPage } from './ui/pages/ListIndexPage';
import { NotFoundPage } from './ui/pages/NotFoundPage';
import { ServiceProvider } from './ui/ServiceContext';
import { SharedAppGate } from './ui/shared/SharedAppGate';

function RootLayout() {
  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  );
}

// GitHub Pages のサブパスで 404 にならないよう HashRouter（#/lists/:id など）
const router = createHashRouter([
  {
    element: <RootLayout />,
    errorElement: <NotFoundPage />,
    children: [
      { index: true, element: <ListIndexPage /> },
      { path: '/lists/:id', element: <ChecklistPage /> },
      { path: '/lists/:id/edit', element: <ChecklistEditPage /> },
      { path: '/lists/:id/settings', element: <ChecklistSettingsPage /> },
      { path: '/settings', element: <AppSettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

function MainApp({ services }: { services: Services }) {
  return (
    <ServiceProvider services={services}>
      <RouterProvider router={router} />
    </ServiceProvider>
  );
}

/** ローカルモードは第1段階のまま。共有モードはゲート（ログイン・世帯の準備）を通ってからアプリ本体を出す */
export function App({ runtime }: { runtime: AppRuntime }) {
  if (runtime.mode === 'local') return <MainApp services={runtime.services} />;
  return <SharedAppGate shared={runtime.shared}>{(services) => <MainApp services={services} />}</SharedAppGate>;
}
