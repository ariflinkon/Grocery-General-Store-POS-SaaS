import { t } from './i18n';

/**
 * Everything that only the phone apps can do. In the web build APP is false at build time, so none of the plugins get into it.
 * One build serves Android and iOS: which one it is, is asked of the phone.
 */
export const APP = !!import.meta.env.VITE_API_URL;
const core = () => import('@capacitor/core');
export const platform = async () => (APP ? (await core()).Capacitor.getPlatform() as 'android' | 'ios' | 'web' : 'web');

/** Bluetooth printers. */
export const bluetoothPrinters = async () => { if (!APP) throw new Error('only in the app'); return import('./btprinter'); };

/** Opens WhatsApp or a page outside. The shopkeeper presses Send there. */
export function openOut(url: string) {
    if (!APP) { window.open(url, '_blank', 'noopener'); return; }
    void import('@capacitor/app-launcher').then(({ AppLauncher }) => AppLauncher.openUrl({ url }));
}

const base64 = (blob: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done((r.result as string).split(',')[1]); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });

/** Hands a file to the share sheet of the phone. Only for the apps. */
export async function shareFile(blob: Blob, name: string, title: string) {
    if (!APP) return;
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const path = `share/${name.replace(/[\\/:*?"<>|]/g, '-')}`;
    await Filesystem.rmdir({ path: 'share', directory: Directory.Cache, recursive: true }).catch(() => {});      // what was shared before
    const { uri } = await Filesystem.writeFile({ path, directory: Directory.Cache, data: await base64(blob), recursive: true });
    await Share.share({ title, files: [uri] }).catch((e: Error) => { if (!/cancel/i.test(e.message)) throw e; });
}

/** Prints through the print window of the phone. Style sheets and fonts are put into the page, because it is drawn outside the app. */
export async function printHtml(html: string, css: string) {
    if (!APP) return;
    const { Printer } = await import('@capgo/capacitor-printer');
    const sheets = await Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].map(async (l) => {
        let text = await (await fetch(l.href)).text();
        for (const [whole, , file] of text.matchAll(/url\((['"]?)([^)'"]+\.woff2)\1\)/g)) {
            if (!/bengali|latin-wght/.test(file)) continue;
            text = text.replace(whole, `url(data:font/woff2;base64,${await base64(await (await fetch(new URL(file, l.href))).blob())})`);
        }
        return text;
    }));
    await Printer.printHtml({ name: 'print', html: `<!doctype html><html><head><meta charset="utf-8"><style>${sheets.join('\n')}</style>${[...document.querySelectorAll('style')].map((s) => s.outerHTML).join('')}<style>html,body{margin:0;background:#fff!important;height:auto;overflow:visible}${css}</style></head><body class="print">${html}</body></html>` });
}

/**
 * The camera reader of the phone. It draws the camera behind the page, so the page around the frame is made see-through.
 * Null when it cannot start; then the slower reader in the page is used.
 */
export async function nativeScan(found: (code: string) => void): Promise<(() => void) | null> {
    if (!APP) return null;
    const { BarcodeScanner, BarcodeFormat: F, Resolution } = await import('@capacitor-mlkit/barcode-scanning');
    const { camera } = await BarcodeScanner.requestPermissions();
    if (camera !== 'granted' && camera !== 'limited') throw new Error('camera');
    const root = document.documentElement;
    try {
        const heard = await BarcodeScanner.addListener('barcodesScanned', (e) => { const code = e.barcodes[0]?.rawValue; if (code) found(code); });
        root.classList.add('scanning');
        await BarcodeScanner.startScan({ formats: [F.Ean13, F.Ean8, F.UpcA, F.UpcE, F.Code128, F.Code39, F.Itf], resolution: Resolution['1280x720'] });
        return () => { root.classList.remove('scanning'); void heard.remove(); void BarcodeScanner.stopScan(); };
    } catch {
        root.classList.remove('scanning');
        void BarcodeScanner.removeAllListeners();
        return null;
    }
}

export async function buzz() {
    navigator.vibrate?.(60);
}

// ------------------------------------------------------------------ database

export async function openSqlite(shopId: number) {
    const [{ CapacitorSQLite, SQLiteConnection }, { sqliteStorage, TABLES }] = await Promise.all([import('@capacitor-community/sqlite'), import('./sqlite')]);
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    const name = `pos-${shopId}`;
    await sqlite.checkConnectionsConsistency().catch(() => {});       // after a reload of the page the phone still holds the old one
    const db = (await sqlite.isConnection(name, false)).result ? await sqlite.retrieveConnection(name, false) : await sqlite.createConnection(name, false, 'no-encryption', 1, false);
    await db.open();
    await db.execute(TABLES);
    return sqliteStorage({
        read: async (sql, values = []) => (await db.query(sql, values)).values ?? [],
        change: async (steps) => { await db.executeSet(steps, true); },
        drop: async () => { await db.delete(); },
    });
}

// ------------------------------------------------------------------ finger or face

export async function fingerReady(): Promise<boolean> {
    if (!APP) return false;
    const { BiometricAuth } = await import('@aparajita/capacitor-biometric-auth');
    return (await BiometricAuth.checkBiometry().catch(() => null))?.isAvailable ?? false;
}
export async function finger(): Promise<boolean> {
    if (!APP) return false;
    const { BiometricAuth } = await import('@aparajita/capacitor-biometric-auth');
    return BiometricAuth.authenticate({ reason: t('অ্যাপ খুলতে', 'To open the app'), androidTitle: t('অ্যাপ খুলুন', 'Open the app'), cancelTitle: t('PIN দেব', 'Use the PIN'), allowDeviceCredential: false }).then(() => true, () => false);
}

// ------------------------------------------------------------------ push

/** The app has push only when it was built with the Firebase file of the owner's project. */
export const APP_PUSH = APP && !!import.meta.env.VITE_PUSH && (import.meta.env.VITE_PUSH as string).includes((globalThis as { Capacitor?: { getPlatform(): string } }).Capacitor?.getPlatform() ?? 'none');

export async function appPushAddress(): Promise<string | null> {
    if (!APP_PUSH) return null;
    const { PushNotifications } = await import('@capacitor/push-notifications');
    if ((await PushNotifications.requestPermissions()).receive !== 'granted') return null;
    return new Promise((done, fail) => {
        const over = setTimeout(() => fail(new Error('no answer')), 20_000);
        void PushNotifications.addListener('registration', ({ value }) => { clearTimeout(over); done(value); });
        void PushNotifications.addListener('registrationError', ({ error }) => { clearTimeout(over); fail(new Error(error)); });
        void PushNotifications.register();
    });
}
export async function dropAppPush() {
    if (APP_PUSH) await (await import('@capacitor/push-notifications')).PushNotifications.unregister();
}

// ------------------------------------------------------------------ start

/** The back key, the colour of the letters in the bar of the phone, and what a tap on a push message opens. */
export async function startApp(dark: boolean) {
    if (!APP) return;
    const [{ App }, { SystemBars, SystemBarsStyle, SystemBarType }] = await Promise.all([import('@capacitor/app'), core()]);
    void App.addListener('backButton', () => {
        const box = [...document.querySelectorAll('dialog[open]')].at(-1);
        if (box) box.dispatchEvent(new Event('cancel', { cancelable: true }));
        else if (['', '#/', '#/pos', '#/today'].includes(location.hash)) void App.minimizeApp();
        else history.back();
    });
    if (APP_PUSH) void (await import('@capacitor/push-notifications')).PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => { const link = notification.data?.link; if (link) location.hash = `#/${link}`; });
    const top = dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
    // Newer phones draw the page under both bars and the lower one lies on our light menu. Older ones keep a strip in the colour of the app.
    const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'position:fixed;height:env(safe-area-inset-top)' }));
    const edge = probe.offsetHeight > 0;
    probe.remove();
    await SystemBars.setStyle({ style: top, bar: SystemBarType.StatusBar }).catch(() => {});
    await SystemBars.setStyle({ style: edge ? SystemBarsStyle.Light : SystemBarsStyle.Dark, bar: SystemBarType.NavigationBar }).catch(() => {});
}
