import { createRoot } from 'react-dom/client';
import { loadBrand } from './lib/brand';
import { getLang } from './lib/i18n';
import { boot } from './lib/store';
import { App } from './shop/App';
import './styles/app.css';

document.documentElement.lang = getLang();
void loadBrand();
void boot().then(() => createRoot(document.getElementById('root')!).render(<App />));
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
if (!import.meta.env.VITE_API_URL) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = '../manifest.webmanifest';
    document.head.append(link);
}
