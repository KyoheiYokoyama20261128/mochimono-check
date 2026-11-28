import { Outlet, RouterProvider, ScrollRestoration, createHashRouter } from 'react-router';
import type { Services } from './composition';
import { AppSettingsPage } from './ui/pages/AppSettingsPage';
import { ChecklistEditPage } from './ui/pages/ChecklistEditPage';
import { ChecklistPage } from './ui/pages/ChecklistPage';
import { ChecklistSettingsPage } from './ui/pages/ChecklistSettingsPage';
import { ListIndexPage } from './ui/pages/ListIndexPage';
import { NotFoundPage } from './ui/pages/NotFoundPage';
import { ServiceProvider } from './ui/ServiceContext';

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

export function App({ services }: { services: Services }) {
  return (
    <ServiceProvider services={services}>
      <RouterProvider router={router} />
    </ServiceProvider>
  );
}
