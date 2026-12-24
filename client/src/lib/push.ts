import { getLang, t } from './i18n';
import { APP, appPushAddress, dropAppPush } from './native';
import { api } from './store';

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The app gets its messages through Firebase, the browser through its own service.
 * Only the owner's own device gets them, and only after it said yes. */
export async function startPush(key: string) {
    if (APP) {
        const address = await appPushAddress();
        if (!address) throw new Error(t('ফোনের সেটিংসে এই অ্যাপের নোটিফিকেশনের অনুমতি দিন।', 'Allow notifications of this app in the settings of the phone.'));
        await api('POST', 'notices/push', { kind: 'app', address, lang: getLang() });
        return;
    }
    if ((await Notification.requestPermission()) !== 'granted') throw new Error(t('ব্রাউজারে নোটিফিকেশনের অনুমতি দেওয়া হয়নি।', 'The browser did not get permission to show notifications.'));
    const worker = await navigator.serviceWorker.ready;
    await (await worker.pushManager.getSubscription())?.unsubscribe();
    const made = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    await api('POST', 'notices/push', { kind: 'web', address: JSON.stringify(made), lang: getLang() });
}

export async function stopPush() {
    await api('POST', 'notices/push', {});
    if (APP) return dropAppPush();
    await (await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription())?.unsubscribe();
}
