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
async function add(page: Page, name: string) {
    await page.locator('.find input').fill(name);
    await page.keyboard.press('Enter');
}

test('an offer is taken off by itself, and stops when it is stopped', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'offers');
    await page.getByRole('button', { name: 'নতুন অফার' }).click();
    await page.getByLabel('মাল বাছুন').fill('সাবান');
    await page.keyboard.press('Enter');
    await page.getByLabel('কত শতাংশ ছাড়').fill('10');
    await page.getByLabel('অফারের নাম').fill('সাবানের অফার');
    await page.getByRole('button', { name: 'অফার চালু করুন' }).click();
    await expect(page.locator('tr', { hasText: 'সাবানের অফার' })).toContainText('১০% কম');
    await open(page, 'pos');
    await add(page, 'গোসলের সাবান');
    await expect(page.locator('.total .all b')).toHaveText(/৳(৪৯|৫০)/);   // 55 less 10%, rounded as the shop rounds
    await page.keyboard.press('F9');
    await page.getByRole('button', { name: 'টাকা পেলাম' }).click();
    await page.getByRole('button', { name: 'নতুন বিল' }).click();
    await expect(page.locator('.bar button.state').first()).toContainText('সব জমা আছে');
    await open(page, 'offers');
    await expect(page.locator('tr', { hasText: 'সাবানের অফার' })).toContainText('১টি বিলে');
    await page.getByRole('button', { name: 'বন্ধ করুন' }).click();
    await expect(page.getByText('আগের অফার')).toBeVisible();
    await open(page, 'pos');
    await add(page, 'গোসলের সাবান');
    await expect(page.locator('.total .all b')).toHaveText('৳৫৫');
});

test('a bill goes to a home, and its money comes in with the rider', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'pos');
    await add(page, 'লবণ ১ কেজি');
    await page.keyboard.press('F9');
    await page.getByRole('button', { name: 'বাড়িতে পৌঁছে দেব' }).click();
    const box = page.locator('dialog').last();
    await box.getByLabel(/নাম/).first().fill('নাসিমা');
    await box.getByLabel(/ঠিকানা/).fill('রোড ৩, বাসা ৭');
    await box.getByLabel('ডেলিভারি চার্জ').fill('30');
    await box.getByRole('button', { name: 'ঠিক আছে' }).click();
    await page.getByRole('button', { name: 'ডেলিভারিতে দিন' }).click();
    await page.getByRole('button', { name: 'নতুন বিল' }).click();
    await open(page, 'bills/delivery');
    const card = page.locator('.dun', { hasText: 'নাসিমা' });
    await expect(card).toContainText('৳৭২');
    await card.getByRole('button', { name: 'পাঠালাম' }).click();
    await page.getByLabel('ডেলিভারিম্যানের নাম').fill('সোহেল');
    await page.locator('dialog').getByRole('button', { name: 'পাঠালাম' }).click();
    await card.getByRole('button', { name: 'টাকা পেলাম' }).click();
    await page.locator('dialog').getByRole('button', { name: '৳৭২ পেলাম' }).click();
    await expect(page.locator('tr', { hasText: 'নাসিমা' })).toContainText('৳৭২');
});

test('attendance is ticked and the salary is written and paid', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'team');
    await page.getByRole('button', { name: 'কর্মচারী যোগ করুন' }).click();
    await page.getByLabel('নাম', { exact: true }).fill('রাসেল');
    await page.getByLabel('মাসের বেতন').fill('9000');
    await page.getByRole('button', { name: 'রাখুন' }).click();
    const today = page.locator('.dun', { hasText: 'রাসেল' });
    await today.getByRole('button', { name: 'এসেছেন' }).click();
    await expect(today.getByRole('button', { name: 'এসেছেন' })).toHaveAttribute('aria-pressed', 'true');
    await page.locator('tr.tap', { hasText: 'রাসেল' }).click();
    await expect(page.locator('dialog')).toContainText('৳০');
});

test('VAT is off until the owner turns it on, then the bill offers Mushak 6.3', async ({ page }) => {
    await signIn(page, 'owner');
    await open(page, 'report');
    await expect(page.getByRole('link', { name: 'VAT' })).toHaveCount(0);
    await open(page, 'settings/tax');
    await page.getByLabel(/VAT নিবন্ধিত/).check();
    await page.getByLabel('দোকানের BIN').fill('000123456-0101');
    await page.getByLabel('সাধারণ হার').fill('5');
    await page.getByRole('button', { name: 'রাখুন' }).first().click();
    await open(page, 'pos');
    await add(page, 'লবণ ১ কেজি');
    await page.keyboard.press('F9');
    await page.getByRole('button', { name: 'টাকা পেলাম' }).click();
    await expect(page.getByRole('button', { name: /৬\.৩/ })).toBeVisible();
    await page.getByRole('button', { name: 'নতুন বিল' }).click();
    await expect(page.locator('.bar button.state').first()).toContainText('সব জমা আছে');
    await open(page, 'report/vat');
    await expect(page.locator('main')).toContainText('৳২');
    await open(page, 'settings/tax');
    await page.getByLabel(/VAT নিবন্ধিত/).uncheck();
    await page.getByRole('button', { name: 'রাখুন' }).first().click();
});

test('SMS shows up only after the admin sets it up, and only in the package that has it', async ({ page, browser }) => {
    const hidden = async (p: Page) => {
        for (const path of ['more', 'settings', 'due', 'bills']) { await open(p, path); await p.waitForTimeout(300); expect(await p.locator('body').innerText()).not.toMatch(/SMS|এসএমএস|শীঘ্রই|AI/); }
        await open(p, 'messages');
        await expect(p.getByText('মেসেজের কোটা')).toHaveCount(0);
    };
    await signIn(page, 'owner');
    await hidden(page);
    const admin = await (await browser.newContext()).newPage();
    await admin.goto('app/admin.html');
    await admin.getByLabel('ইমেইল').fill('admin@demo.example');
    await admin.locator('input[type=password]').fill(PASSWORD);
    await admin.keyboard.press('Enter');
    await admin.getByRole('link', { name: 'মেসেজের সার্ভিস' }).click();
    await admin.locator('tr', { hasText: 'SMS' }).first().click();
    const box = admin.locator('dialog');
    await box.getByText('পরীক্ষার গেটওয়ে').click();
    await box.getByLabel(/প্রতি SMS/).fill('0.35');
    await box.getByRole('button', { name: 'রাখুন' }).click();
    await box.getByLabel(/টেস্ট যাবে/).fill('01711000999');
    await box.getByRole('button', { name: 'টেস্ট পাঠান' }).click();
    await expect(admin.getByText(/টেস্ট সফল/)).toBeVisible();
    await admin.keyboard.press('Escape');
    await admin.getByRole('link', { name: 'চ্যানেল কন্ট্রোল' }).click();
    const column = 3;                                       // product, share, WhatsApp, SMS
    for (const row of [0, 1]) await admin.locator('.grid-table tbody tr').nth(row).locator('td').nth(column).getByRole('switch').click();
    await page.reload();
    await page.waitForSelector('.bar');
    await hidden(page);                                     // no package has it yet
    await admin.getByRole('link', { name: 'প্যাকেজ' }).click();
    await admin.locator('tr', { hasText: 'মিনি সুপারশপ' }).click();
    await admin.getByLabel('SMS').first().check();
    await admin.locator('dialog').getByRole('textbox', { name: 'SMS' }).fill('100');
    await admin.locator('dialog').getByRole('button', { name: 'রাখুন' }).click();
    await expect(admin.locator('dialog')).toHaveCount(0);
    await page.reload();
    await page.waitForSelector('.bar');
    await open(page, 'more');
    await expect(page.getByRole('link', { name: 'মেসেজ' })).toBeVisible();
    await admin.getByRole('link', { name: 'চ্যানেল কন্ট্রোল' }).click();
    await admin.locator('.grid-table tbody tr').first().locator('td').nth(column).getByRole('switch').click();
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForSelector('.bar');
    await hidden(page);
});
