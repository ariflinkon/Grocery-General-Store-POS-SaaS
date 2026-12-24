import { createRoot } from 'react-dom/client';
import { getBrand, lettersOn, loadBrand } from './lib/brand';
import { getLang } from './lib/i18n';
import { APP, startApp } from './lib/native';
import { boot } from './lib/store';
import { App } from './shop/App';
import './styles/app.css';

document.documentElement.lang = getLang();
void loadBrand();
void boot().then(() => createRoot(document.getElementById('root')!).render(<App />));
if (!APP && 'serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
if (APP) void startApp(lettersOn(getBrand()?.primary ?? '#14573c') === '#ffffff');
else {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = '../manifest.webmanifest';
    document.head.append(link);
}
