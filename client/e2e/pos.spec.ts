import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';

const PASSWORD = 'e2e-password';
const app = 'app/index.html';

async function signIn(page: Page, who: string) {
    await page.goto(app);
    await page.getByLabel('মোবাইল নম্বর বা ইমেইল').fill(`${who}@demo.example`);
    await page.locator('input[type=password]').fill(PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.today, .pos');
}
const open = (page: Page, path: string) => page.evaluate((p) => { location.hash = '#/' + p; }, path);

/** One packet of salt, paid in cash. */
async function sellOne(page: Page) {
    await page.locator('.find input').fill('লবণ ১ কেজি');
    await page.keyboard.press('Enter');
    await expect(page.locator('.lines .line')).toHaveCount(1);
    await page.keyboard.press('F9');
    await page.getByRole('button', { name: 'টাকা পেলাম' }).click();
    await page.getByRole('button', { name: 'নতুন বিল' }).click();
    await expect(page.locator('.lines .line')).toHaveCount(0);
}

let known = '';       // one login for all tests: the server allows only a few a minute
async function token(request: APIRequestContext) {
    if (known) return known;
    const r = await request.post('api/v1/auth/login', { data: { login: 'owner@demo.example', password: PASSWORD, device: { uuid: crypto.randomUUID(), platform: 'web' } } });
    return known = (await r.json()).token as string;
}
async function salt(request: APIRequestContext) {
    const headers = { Authorization: `Bearer ${await token(request)}` };
    const products = (await (await request.get('api/v1/catalog', { headers })).json()).products as { name_bn: string; stock: number }[];
    const days = (await (await request.get(`api/v1/reports/days?from=${day()}&to=${day()}`, { headers })).json()).days as { bills: number }[];
    return { stock: products.find((p) => p.name_bn === 'লবণ ১ কেজি')!.stock, bills: days[0].bills };
}
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(Date.now());

test('rice for 100 taka is 1.471 kg and the bill is exactly 100 taka', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'pos');
    await page.locator('.find input').fill('miniket');
    await page.keyboard.press('Enter');
    await page.getByLabel('কত টাকার').fill('১০০');
    await expect(page.getByLabel(/^ওজন/)).toHaveValue('১.৪৭১');
    await page.keyboard.press('Enter');
    await expect(page.locator('.line .sub')).toContainText('১.৪৭১ কেজি');
    await expect(page.locator('.total .all b')).toHaveText('৳১০০');
    await page.keyboard.press('F9');
    await page.getByLabel('নগদ টাকা', { exact: true }).fill('500');
    await expect(page.locator('dialog .sum-big').last()).toContainText('৳৪০০');
    await page.keyboard.press('Enter');
    await expect(page.locator('.paper canvas')).toBeVisible();
    await expect(page.getByRole('button', { name: 'WhatsApp-এ শেয়ার' })).toBeVisible();
});

test('cash and due in one bill stay as written while the customer is chosen', async ({ page, request }) => {
    await signIn(page, 'cashier');
    await open(page, 'pos');
    await page.locator('.good', { hasText: 'লবণ ১ কেজি' }).click();
    await page.keyboard.press('F9');
    await page.getByLabel('নগদ টাকা', { exact: true }).fill('30');
    await page.getByRole('button', { name: 'বাকি', exact: true }).click();
    await page.getByRole('button', { name: /কার বাকি/ }).click();
    await page.getByRole('row', { name: /জামাল ভাই/ }).click();
    await expect(page.getByLabel('নগদ টাকা', { exact: true })).toHaveValue('30');
    await expect(page.getByLabel('বাকি', { exact: true })).toHaveValue('১২');
    await page.getByRole('button', { name: 'টাকা পেলাম' }).click();
    await expect(page.locator('.bar .state').first()).toContainText('সব জমা আছে');
    const sales = (await (await request.get('api/v1/sales', { headers: { Authorization: `Bearer ${await token(request)}` } })).json()).sales;
    expect(sales[0].payments.map((p: { method: string; amount: number }) => [p.method, p.amount])).toEqual([['cash', 3000], ['due', 1200]]);
    expect(sales[0].customer.name).toBe('জামাল ভাই');
});

test('two devices offline, twenty bills each: forty bills, none twice, stock right', async ({ browser, request }) => {
    test.setTimeout(300_000);
    const before = await salt(request);
    const device = async (b: Browser, who: string) => {
        const c = await b.newContext({ viewport: { width: 1366, height: 768 } });
        const page = await c.newPage();
        await signIn(page, who);
        await open(page, 'pos');
        await page.waitForSelector('.shelf .good');
        await page.evaluate(() => navigator.serviceWorker.ready);
        await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBeGreaterThan(0);
        await c.setOffline(true);
        await page.reload();                 // the app must also open without internet
        await page.waitForSelector('.shelf .good');
        for (let i = 0; i < 20; i++) await sellOne(page);
        await expect(page.locator('.bar .state').first()).toContainText('২০');
        return { c, page };
    };
    const both = await Promise.all([device(browser, 'cashier'), device(browser, 'manager')]);
    expect((await salt(request)).bills).toBe(before.bills);
    await Promise.all(both.map(async ({ c, page }) => {
        await c.setOffline(false);
        await page.locator('.bar .state').first().click();
        await expect(page.locator('.bar .state').first()).toContainText('সব জমা আছে', { timeout: 30_000 });
        await page.reload();                 // a second sync sends nothing again
        await expect(page.locator('.bar .state').first()).toContainText('সব জমা আছে', { timeout: 30_000 });
        await c.close();
    }));
    const after = await salt(request);
    expect(after.bills - before.bills).toBe(40);
    expect(before.stock - after.stock).toBe(40);
});

test('a cashier sees no cost or profit, on no screen and in no answer of the server', async ({ page }) => {
    const answers: string[] = [];
    page.on('response', async (r) => { if (r.url().includes('/api/v1/')) answers.push(r.url() + ' ' + (await r.text().catch(() => ''))); });
    await signIn(page, 'cashier');
    for (const path of ['pos', 'bills', 'due', 'goods', 'goods/prices', 'cash', 'settings', 'stock', 'buy', 'report', 'today', 'goods/1', 'more']) {
        await open(page, path);
        await page.waitForTimeout(500);
        await expect(page.locator('main.page .wait')).toHaveCount(0);
        await expect(page.locator('main.page')).not.toContainText(/লাভ|কেনা দাম|ক্ষতি/);
    }
    for (const part of ['/catalog', '/me', '/sales?', '/cash']) expect(answers.some((a) => a.includes(part + '') && a.length > 200), part).toBe(true);
    for (const a of answers) expect(a).not.toMatch(/"(cost|profit|cost_on_hand|net_profit|margin)[a-z_]*"\s*:/);
});

test('no screen shows GeckoX or a channel that is off', async ({ page }) => {
    await signIn(page, 'owner');
    for (const path of ['today', 'pos', 'bills', 'due', 'goods', 'goods/new', 'stock', 'buy', 'cash', 'report', 'settings/me', 'settings/shop', 'settings/receipt', 'settings/people', 'settings/package', 'more']) {
        await open(page, path);
        await page.waitForTimeout(200);
        await expect(page.locator('body')).not.toContainText(/gecko|sms|এসএমএস|অটো মেসেজ|শীঘ্রই|coming soon/i);
    }
    await page.goto('');
    await expect(page.locator('body')).not.toContainText(/gecko|sms|এসএমএস|অটো/i);
});

test('a new look in the admin shows on the site and in the app, and the shop keeps its own logo', async ({ page, browser }) => {
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC', 'base64');
    await signIn(page, 'owner');
    await open(page, 'settings/shop');
    await page.locator('input[type=file]').first().setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PNG });
    const shopLogo = page.locator('.panel img').first();
    await expect(shopLogo).toBeVisible();
    const own = await shopLogo.getAttribute('src');

    const admin = await (await browser.newContext()).newPage();
    await admin.goto('app/admin.html');
    await admin.getByLabel('ইমেইল').fill('admin@demo.example');
    await admin.getByLabel('পাসওয়ার্ড').fill(PASSWORD);
    await admin.keyboard.press('Enter');
    await admin.getByRole('link', { name: 'ব্র্যান্ডিং' }).click();
    await admin.locator('input[maxlength="7"]').first().fill('#7A1F3D');
    await admin.locator('.upload input[type=file]').nth(1).setInputFiles({ name: 'new.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 30"><script>alert(1)</script><rect width="120" height="30" fill="#ffffff"/></svg>') });
    await admin.getByRole('button', { name: 'চালু করুন' }).click();
    await expect(admin.getByText('এখন চলছে')).toBeVisible();

    await page.reload();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.bar') ?? document.body).backgroundColor)).toBe('rgb(122, 31, 61)');
    await expect(page.locator('.bar .logo img')).toHaveAttribute('src', /uploads\/brand\/.+\.svg$/);
    await expect(page.locator('.panel img').first()).toHaveAttribute('src', own!);
    await page.goto('');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.hero') ?? document.body).backgroundColor)).toBe('rgb(122, 31, 61)');

    await admin.getByRole('button', { name: 'আগেরটায় ফেরত' }).click();
    await expect(admin.getByText('ফেরত আনা')).toBeVisible();
    await page.reload();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.hero') ?? document.body).backgroundColor)).toBe('rgb(20, 87, 60)');
});

test('cash closing says how much is short', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'cash');
    const text = await page.locator('.settle .end b').first().innerText();
    const expected = Number(text.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/[^\d.]/g, ''));
    await page.getByRole('button', { name: 'ক্যাশ গুনে বন্ধ করুন' }).click();
    await page.getByLabel('অথবা মোট টাকা সরাসরি লিখুন').fill(String(expected - 200));
    await page.getByRole('button', { name: /গুনে ক্যাশ বন্ধ করুন/ }).last().click();
    await expect(page.locator('.settle .end b').first()).toHaveText('৳২০০ কম');
});
