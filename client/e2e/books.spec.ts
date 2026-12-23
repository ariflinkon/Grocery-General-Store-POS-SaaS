import { expect, type Page, test } from '@playwright/test';

const PASSWORD = 'e2e-password';
async function signIn(page: Page, who: string) {
    await page.goto('app/index.html');
    await page.getByLabel('মোবাইল নম্বর বা ইমেইল').fill(`${who}@demo.example`);
    await page.locator('input[type=password]').fill(PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.today, .pos');
}
const open = (page: Page, path: string) => page.evaluate((p) => { location.hash = '#/' + p; }, path);
const taka = async (at: ReturnType<Page['locator']>) => Number((await at.innerText()).replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/[^\d.]/g, ''));

test('whose day has come is reminded, pays, and the book shows it', async ({ page }) => {
    await signIn(page, 'owner');
    await page.evaluate(() => { window.open = ((u: string) => { document.title = decodeURIComponent(u); return null; }) as typeof window.open; });
    await open(page, 'due/remind');
    const row = page.locator('.dun', { hasText: 'হোটেল আল-আমিন' });
    await row.getByRole('button', { name: /WhatsApp|তাগাদা/ }).click();
    await expect(page).toHaveTitle(/^https:\/\/wa\.me\/.*হোটেল আল-আমিন/s);
    await open(page, 'due');
    await page.locator('.who', { hasText: 'হোটেল আল-আমিন' }).click();
    await expect(page.locator('h2, h1').filter({ hasText: 'হোটেল আল-আমিন' })).toBeVisible();
    const owed = page.locator('.sum-big b').first();
    const before = await taka(owed);
    await page.getByRole('button', { name: 'টাকা পেলাম' }).click();
    await page.locator('dialog').getByLabel(/টাকা/).first().fill('500');
    await page.locator('dialog').getByRole('button', { name: /^টাকা পেলাম/ }).click();
    await expect.poll(() => taka(owed)).toBe(before - 500);
});

test('the link of a customer opens without a login and can be taken back', async ({ page, browser }) => {
    await signIn(page, 'owner');
    await open(page, 'due');
    await page.locator('.who', { hasText: 'সালমা' }).click();
    await page.getByRole('button', { name: 'কাস্টমারের লিংক' }).click();
    const box = page.locator('dialog');
    await box.getByRole('button', { name: 'লিংক বানান' }).click();
    const url = await box.getByLabel('লিংক').inputValue();
    expect(url).toMatch(/\/k\/[\w-]{20,}$/);
    const guest = await (await browser.newContext()).newPage();
    expect((await guest.goto(url))!.status()).toBe(200);
    await expect(guest.locator('body')).toContainText('সালমা আপা');
    await box.getByRole('button', { name: 'লিংক বন্ধ করুন' }).click();
    await expect.poll(async () => (await guest.goto(url))!.status()).toBe(404);
});

test('an order becomes a purchase, and the supplier is owed for it', async ({ page }) => {
    await signIn(page, 'manager');
    await open(page, 'buy/orders');
    await page.getByRole('button', { name: 'অন্য মালের অর্ডার' }).click();
    await page.locator('dialog select').first().selectOption({ label: 'হক ট্রেডার্স' });
    await page.getByLabel('মাল যোগ করুন').fill('সাবান');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'অর্ডার রাখুন' }).click();
    await page.getByRole('link', { name: 'মাল এসেছে' }).click();
    const save = page.getByRole('button', { name: 'স্টকে তুলুন' });
    await expect(save).toBeDisabled();                       // the price is not written yet
    await page.locator('tr', { hasText: 'সাবান' }).first().click();
    await page.getByLabel(/^মোট কত টাকা/).fill('2304');
    await page.locator('dialog button.main').click();
    await save.click();
    await expect(page.getByText('আগে যা তুলেছেন')).toBeVisible();
    await expect(page.locator('tr', { hasText: 'হক ট্রেডার্স' }).first()).toContainText('৳২,৩০৪');
    await open(page, 'buy/orders');
    await expect(page.locator('.dun', { hasText: 'হক ট্রেডার্স' })).toContainText('এসেছে');
});

test('bKash moved to the drawer with its charge, and a cheque counts only once it has cleared', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'cash/accounts');
    const line = (name: string) => page.locator('tr', { hasText: name }).locator('.money');
    const bkash = await taka(line('বিকাশ'));
    const bank = await taka(line('ব্যাংক'));
    await page.getByRole('button', { name: 'টাকা সরান' }).click();
    await page.getByLabel(/^কত টাকা/).fill('1000');
    await page.getByLabel(/চার্জ কত/).fill('18.5');
    await page.getByRole('button', { name: /^সরালাম/ }).click();
    await expect.poll(() => taka(line('বিকাশ'))).toBe(bkash - 1018.5);

    await open(page, 'cash/cheques');
    await page.getByRole('button', { name: 'চেক লিখে রাখুন' }).click();
    const box = page.locator('dialog');
    await box.getByLabel('কাস্টমার', { exact: true }).fill('জামাল ভাই');
    await box.getByLabel('ব্যাংক').fill('জনতা');
    await box.getByLabel('চেক নম্বর').fill('0091234');
    await box.getByLabel('টাকা', { exact: true }).fill('700');
    await box.locator('input[type=date]').fill('2030-01-05');
    await box.getByRole('button', { name: 'লিখে রাখুন' }).click();
    await page.locator('tr.tap', { hasText: 'জামাল ভাই' }).click();
    await box.getByRole('button', { name: 'পাস হয়েছে' }).click();
    await expect(box).toHaveCount(0);
    await open(page, 'cash/accounts');
    await expect.poll(() => taka(line('ব্যাংক'))).toBe(bank + 700);
});

test('a cashier cannot go over the credit limit', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'due');
    await page.locator('.who', { hasText: 'কামরুল' }).click();
    await page.getByRole('button', { name: 'ঠিক করুন' }).click();
    await page.getByLabel(/^সর্বোচ্চ কত বাকি/).fill('10');
    await page.locator('dialog button.main').click();
    await expect(page.locator('dialog')).toHaveCount(0);

    const c = await page.context().browser()!.newContext({ viewport: { width: 1366, height: 768 } });
    const till = await c.newPage();
    await signIn(till, 'cashier');
    await till.locator('.good', { hasText: 'লবণ ১ কেজি' }).click();
    await till.keyboard.press('F9');
    await till.getByRole('button', { name: 'বাকি', exact: true }).click();
    await till.getByRole('button', { name: /কার বাকি/ }).click();
    await till.getByRole('row', { name: /কামরুল/ }).click();
    await expect(till.locator('dialog')).toContainText('বাকির সীমা ৳১০');
    await expect(till.getByRole('button', { name: 'বাকি রাখুন' })).toBeDisabled();
});
