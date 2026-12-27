import { useEffect } from 'react';
import { Outlet, RouterProvider, ScrollRestoration, createHashRouter } from 'react-router';
import type { AppRuntime, Services } from './composition';
import { listenForPushNavigation } from './infrastructure/push/pushNavigation';
import { ConnectionBanner } from './ui/components/ConnectionBanner';
import { PageHeaderBannerContext } from './ui/components/PageHeader';
import { ChecklistEditPage } from './ui/pages/ChecklistEditPage';
import { ChecklistPage } from './ui/pages/ChecklistPage';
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

// 毎日使う画面（一覧・チェック・持ち物の編集）は最初に読み込み、設定・登録情報の画面は開いたときに読み込む
// （起動を軽くする。読み込み中は前の画面のまま。PWA のプリキャッシュに入るのでオフラインでも開ける）
const settingsPages = () => import('./ui/pages/settingsPages');
const infoPages = () => import('./ui/pages/infoPages');

// GitHub Pages のサブパスで 404 にならないよう HashRouter（#/lists/:id など）
const router = createHashRouter([
  {
    element: <RootLayout />,
    errorElement: <NotFoundPage />,
    // 設定などの画面を直接開いた（再読み込みした）ときの、最初の読み込みの間の表示
    hydrateFallbackElement: <div className="page" aria-busy="true" />,
    children: [
      { index: true, element: <ListIndexPage /> },
      { path: '/lists/:id', element: <ChecklistPage /> },
      { path: '/lists/:id/edit', element: <ChecklistEditPage /> },
      { path: '/lists/:id/settings', lazy: async () => ({ Component: (await settingsPages()).ChecklistSettingsPage }) },
      { path: '/lists/:id/timetable', lazy: async () => ({ Component: (await settingsPages()).TimetablePage }) },
      { path: '/settings', lazy: async () => ({ Component: (await settingsPages()).AppSettingsPage }) },
      { path: '/settings/invite', lazy: async () => ({ Component: (await settingsPages()).InvitePage }) },
      { path: '/settings/advice', lazy: async () => ({ Component: (await settingsPages()).AdviceSettingsPage }) },
      { path: '/settings/notifications', lazy: async () => ({ Component: (await settingsPages()).NotificationSettingsPage }) },
      { path: '/info', lazy: async () => ({ Component: (await infoPages()).InfoSourcesPage }) },
      { path: '/info/new', lazy: async () => ({ Component: (await infoPages()).InfoImportPage }) },
      { path: '/info/:id', lazy: async () => ({ Component: (await infoPages()).InfoSourcePage }) },
      { path: '/info/:id/edit', lazy: async () => ({ Component: (await infoPages()).InfoImportPage }) },
      { path: '/info/:id/replace', lazy: async () => ({ Component: (await infoPages()).InfoReplacePage }) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

function MainApp({ services }: { services: Services }) {
  // 通知（design.md 5.17）: 起動したら購読の記録を新しくし（共有モード）、通知を押されたらその画面を開く
  useEffect(() => {
    void services.shared?.push.sync();
  }, [services]);
  useEffect(() => listenForPushNavigation((path) => void router.navigate(path)), []);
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
