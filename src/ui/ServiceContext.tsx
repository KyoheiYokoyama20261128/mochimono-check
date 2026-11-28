import { createContext, useContext, type ReactNode } from 'react';
import type { Services } from '../composition';

const ServiceContext = createContext<Services | null>(null);

/** composition root で組み立てたサービスを配布する */
export function ServiceProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServiceContext.Provider value={services}>{children}</ServiceContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServiceContext);
  if (services === null) throw new Error('ServiceProvider の外で useServices が呼ばれました');
  return services;
}
