import { Outlet, RouterProvider, ScrollRestoration, createHashRouter } from 'react-router';
import type { AppRuntime, Services } from './composition';
import { ConnectionBanner } from './ui/components/ConnectionBanner';
import { PageHeaderBannerContext } from './ui/components/PageHeader';
import { AdviceSettingsPage } from './ui/pages/AdviceSettingsPage';
import { InfoImportPage } from './ui/pages/InfoImportPage';
import { InfoSourcePage } from './ui/pages/InfoSourcePage';
import { InfoSourcesPage } from './ui/pages/InfoSourcesPage';
import { AppSettingsPage } from './ui/pages/AppSettingsPage';
import { ChecklistEditPage } from './ui/pages/ChecklistEditPage';
import { ChecklistPage } from './ui/pages/ChecklistPage';
import { ChecklistSettingsPage } from './ui/pages/ChecklistSettingsPage';
import { InvitePage } from './ui/pages/InvitePage';
import { ListIndexPage } from './ui/pages/ListIndexPage';
import { NotFoundPage } from './ui/pages/NotFoundPage';
import { ServiceProvider, useServices } from './ui/ServiceContext';
import { MembersProvider } from './ui/shared/MembersProvider';
import { SharedAppGate } from './ui/shared/SharedAppGate';

function RootLayout() {
  const { shared } = useServices();
  if (shared === undefined) {
    // ローカルモード（第1段階のまま）
    return (
      <>
        <Outlet />
        <ScrollRestoration />
      </>
    );
  }
  // 共有モード: オフラインの表示を各画面のヘッダーの直下に出す
  return (
    <PageHeaderBannerContext.Provider value={<ConnectionBanner connection={shared.connection} />}>
      <Outlet />
      <ScrollRestoration />
    </PageHeaderBannerContext.Provider>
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
      { path: '/settings/invite', element: <InvitePage /> },
      { path: '/settings/advice', element: <AdviceSettingsPage /> },
      { path: '/info', element: <InfoSourcesPage /> },
      { path: '/info/new', element: <InfoImportPage /> },
      { path: '/info/:id', element: <InfoSourcePage /> },
      { path: '/info/:id/edit', element: <InfoImportPage /> },
      { path: '/info/:id/replace', element: <InfoImportPage replace /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

function MainApp({ services }: { services: Services }) {
  return (
    <ServiceProvider services={services}>
      {services.shared === undefined ? (
        <RouterProvider router={router} />
      ) : (
        <MembersProvider shared={services.shared}>
          <RouterProvider router={router} />
        </MembersProvider>
      )}
    </ServiceProvider>
  );
}

/** ローカルモードは第1段階のまま。共有モードはゲート（ログイン・世帯の準備）を通ってからアプリ本体を出す */
export function App({ runtime }: { runtime: AppRuntime }) {
  if (runtime.mode === 'local') return <MainApp services={runtime.services} />;
  return <SharedAppGate shared={runtime.shared}>{(services) => <MainApp services={services} />}</SharedAppGate>;
}
