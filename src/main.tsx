import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createServices } from './composition';
import { requestPersistentStorage } from './infrastructure/persistentStorage';
import './ui/styles/index.css';

const services = createServices();

// データが消されにくくなるよう永続化を頼む（対応していなければ何もしない）
void requestPersistentStorage(typeof navigator === 'undefined' ? undefined : navigator.storage);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App services={services} />
  </StrictMode>,
);
