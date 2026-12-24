import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/**
 * The build of the phone apps, with a phone played by this file: Capacitor's own bridge script runs in the page, and what it asks of
 * the phone arrives here. The database is a real SQLite. What a real phone does with its camera, radio and paper is not tested here.
 */
const PASSWORD = 'e2e-password';
const OUT = '/tmp/pos-app-build';
const BRIDGE = readFileSync('node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js', 'utf8');
const METHODS: Record<string, string> = {
    CapacitorSQLite: 'createConnection open execute query executeSet checkConnectionsConsistency closeConnection', SerialPrinter: 'paired write close', Filesystem: 'writeFile rmdir', Share: 'share', AppLauncher: 'openUrl',
    BarcodeScanner: 'requestPermissions startScan stopScan removeAllListeners', BiometricAuthNative: 'checkBiometry internalAuthenticate', App: 'minimizeApp', SystemBars: 'setStyle', Printer: 'printHtml',
};
interface Call { pluginId: string; methodName: string; callbackId: string; options: Record<string, never> }

class Phone {
    asked: { what: string; options: Record<string, unknown> }[] = [];
    listeners = new Map<string, string>();
    finger = false;
    private db = new DatabaseSync(':memory:');
    constructor(private context: BrowserContext) {}

    async start(): Promise<Page> {
        await this.context.exposeFunction('phoneAsks', (text: string) => this.answer(JSON.parse(text)));
        const headers = Object.entries(METHODS).map(([name, m]) => ({ name, methods: [...m.split(' ').map((n) => ({ name: n, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] }));
        await this.context.addInitScript({ content: `window.androidBridge = { postMessage: (t) => window.phoneAsks(t).then((r) => r && window.Capacitor.fromNative(r)) }; window.Capacitor = { PluginHeaders: ${JSON.stringify(headers)} };\n${BRIDGE}` });
        await this.context.route('https://localhost/**', async (route) => {
            const file = OUT + new URL(route.request().url()).pathname.replace(/^\/$/, '/index.html');
            const type = { js: 'text/javascript', css: 'text/css', html: 'text/html', woff2: 'font/woff2' }[file.split('.').pop()!];
            await (existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: type }) : route.fulfill({ status: 404 }));
        });
        const page = await this.context.newPage();
        page.on('console', (m) => process.env.LOUD && console.log(m.text().slice(0, 300)));
        page.on('pageerror', (e) => console.log(e.message));
        page.on('requestfailed', (r) => process.env.LOUD && console.log(r.url(), r.failure()?.errorText));
        await page.goto('https://localhost/');
        return page;
    }

    last = (what: string) => this.asked.filter((a) => a.what === what).at(-1)?.options;
    tell = (page: Page, event: string, data: unknown) => page.evaluate(([id, e, d]) => (window as never as { Capacitor: { fromNative(r: unknown): void } }).Capacitor.fromNative({ callbackId: id, pluginId: 'x', methodName: 'addListener', success: true, save: true, data: d, event: e }), [this.listeners.get(event), event, data] as const);

    private answer(c: Call) {
        const what = `${c.pluginId}.${c.methodName}`;
        this.asked.push({ what, options: c.options });
        if (c.methodName === 'addListener') { this.listeners.set((c.options as { eventName: string }).eventName, c.callbackId); return null; }
        const say = (data: unknown) => ({ ...c, options: undefined, success: true, data });
        const no = (message: string) => ({ ...c, options: undefined, success: false, error: { message } });
        const o = c.options as never as { statement: string; statements: string; values: string[]; set: { statement: string; values: string[] }[] };
        try {
            switch (what) {
                case 'CapacitorSQLite.execute': this.db.exec(o.statements); return say({ changes: { changes: 0 } });
                case 'CapacitorSQLite.query': return say({ values: this.db.prepare(o.statement).all(...o.values) });
                case 'CapacitorSQLite.executeSet':
                    this.db.exec('begin');
                    try { for (const s of o.set) this.db.prepare(s.statement).run(...s.values); this.db.exec('commit'); } catch (e) { this.db.exec('rollback'); throw e; }
                    return say({ changes: { changes: 1 } });
                case 'CapacitorSQLite.checkConnectionsConsistency': return say({ result: false });
                case 'SerialPrinter.paired': return say({ devices: [{ address: '00:11:22:33:44:55', name: 'MTP-II' }] });
                case 'Filesystem.writeFile': return say({ uri: 'file:///cache/receipt.png' });
                case 'BarcodeScanner.requestPermissions': return say({ camera: 'granted' });
                case 'BiometricAuthNative.checkBiometry': return say({ isAvailable: true, strongBiometryIsAvailable: true, biometryType: 3, biometryTypes: [3], deviceIsSecure: true, reason: '', code: '' });
                case 'BiometricAuthNative.internalAuthenticate': return this.finger ? say({}) : no('cancelled');
                default: return say({});
            }
        } catch (e) { return no((e as Error).message); }
    }
}

// The last switch: a browser asks before a page of another address may reach this computer. A phone reaches a real server.
test.use({ launchOptions: { ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), args: ['--disable-features=LocalNetworkAccessChecks'] }, viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
test.beforeAll(({}, info) => { execSync('npx vite build', { env: { ...process.env, VITE_API_URL: `${info.project.use.baseURL}api/v1/`, POS_OUT: OUT }, stdio: 'ignore' }); });

async function signIn(page: Page, who: string) {
    await page.getByLabel('মোবাইল নম্বর বা ইমেইল').fill(`${who}@demo.example`);
    await page.locator('input[type=password]').fill(PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.today, .pos');
}
async function salt(page: Page) {
    await page.locator('.good', { hasText: 'লবণ ১ কেজি' }).click();
    await page.locator('.sumbar').click();
    await page.getByRole('button', { name: /টাকা নিন/ }).last().click();
    await page.getByRole('button', { name: 'টাকা পেলাম' }).click();
}

test('the app sells without internet, keeps the bill in SQLite and prints it on a Bluetooth printer', async ({ context, baseURL }) => {
    const phone = new Phone(context);
    const page = await phone.start();
    await expect(page.locator('body')).not.toContainText(/GeckoX|নতুন দোকান খুলুন/);          // no buying and no new shop in the app
    await signIn(page, 'cashier');
    await expect(page.locator('.bar .state').first()).toContainText('সব জমা আছে');

    await page.evaluate(() => { location.hash = '#/settings/machines'; });
    await page.getByText('Bluetooth', { exact: true }).click();
    await page.getByRole('button', { name: 'MTP-II' }).click();
    await expect(page.locator('main')).toContainText('MTP-II');

    await context.route(`${baseURL}api/**`, (r) => r.abort());
    await page.evaluate(() => { location.hash = '#/pos'; });
    await salt(page);
    await expect(page.locator('.paper canvas')).toBeVisible();
    await page.getByRole('button', { name: 'প্রিন্ট', exact: true }).click();
    await expect.poll(() => phone.asked.filter((a) => a.what === 'SerialPrinter.write').length).toBeGreaterThanOrEqual(3);
    const picture = phone.asked.filter((a) => a.what === 'SerialPrinter.write').map((a) => Buffer.from(a.options.data as string, 'base64')).sort((a, b) => b.length - a.length)[0];
    expect(picture.includes(Buffer.from([0x1d, 0x76, 0x30]))).toBe(true);                    // GS v 0: a picture and no letters
    expect(picture.length).toBeGreaterThan(5000);

    await page.reload();
    await expect(page.locator('.bar .state').first()).toContainText('১টি বিল');
    await context.unroute(`${baseURL}api/**`);
    await page.locator('.bar .state').first().click();
    await expect(page.locator('.bar .state').first()).toContainText('সব জমা আছে');
});

test('the camera of the phone adds goods, and the receipt goes out as a picture or by WhatsApp', async ({ context }) => {
    const phone = new Phone(context);
    const page = await phone.start();
    await signIn(page, 'owner');
    await page.evaluate(() => { location.hash = '#/pos'; });
    await page.getByRole('button', { name: 'ক্যামেরায় স্ক্যান' }).click();
    await expect.poll(() => phone.last('BarcodeScanner.startScan')).toBeTruthy();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await phone.tell(page, 'barcodesScanned', { barcodes: [{ rawValue: '0000000000000' }] });
    await expect(page.locator('dialog')).toContainText('পাওয়া যায়নি');
    await phone.tell(page, 'backButton', { canGoBack: true });                                 // the back key closes the box and nothing else
    await expect(page.locator('dialog')).toHaveCount(0);
    expect(phone.last('BarcodeScanner.stopScan')).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.className)).not.toContain('scanning');

    await salt(page);
    await page.getByRole('button', { name: 'ছবি পাঠান' }).click();
    await expect.poll(() => phone.last('Share.share')?.files).toEqual(['file:///cache/receipt.png']);
    expect(Buffer.from(phone.last('Filesystem.writeFile')!.data as string, 'base64').subarray(1, 4).toString()).toBe('PNG');
    await page.getByRole('button', { name: 'WhatsApp-এ শেয়ার' }).click();
    await expect.poll(() => phone.last('AppLauncher.openUrl')?.url).toMatch(/^https:\/\/wa\.me\/\?text=/);
});

test('a PIN covers the app, a finger opens it', async ({ context }) => {
    const phone = new Phone(context);
    const page = await phone.start();
    await signIn(page, 'owner');
    await page.evaluate(() => { location.hash = '#/settings/me'; });
    await page.getByRole('button', { name: 'চালু করুন' }).click();
    const type = async (pin: string) => { for (const d of pin) await page.locator('.keys').getByRole('button', { name: d, exact: true }).click(); };
    await type('২৫৮০');
    await expect(page.getByText('আবার একই PIN দিন')).toBeVisible();
    await type('২৫৮০');
    await page.getByLabel(/আঙুলের ছাপ/).check();
    await page.reload();
    await expect(page.getByText('PIN দিন')).toBeVisible();
    await expect(page.locator('.today, .sheet-page')).toHaveCount(0);
    await type('১১১১');
    await expect(page.getByText('PIN মেলেনি।')).toBeVisible();
    phone.finger = true;
    await page.getByRole('button', { name: 'আঙুলের ছাপ' }).click();
    await expect(page.locator('.sheet-page')).toBeVisible();
});
