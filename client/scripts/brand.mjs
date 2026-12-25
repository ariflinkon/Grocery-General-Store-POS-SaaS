// The name, colours and icon of the phone apps as Branding has them now: node scripts/brand.mjs https://…/grocery
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!base) throw new Error('Say which site: node scripts/brand.mjs https://…/grocery');
const answer = await fetch(`${base}/api/v1/branding`, { headers: { Accept: 'application/json' } });
if (!answer.ok) throw new Error(`The brand did not come: HTTP ${answer.status}`);
const brand = await answer.json();
const at = (path) => new URL(`../${path}`, import.meta.url);
const change = (path, swaps) => { let text = readFileSync(at(path), 'utf8'); for (const [find, put] of swaps) text = text.replace(find, () => put); writeFileSync(at(path), text); };
const name = brand.name_bn.replace(/[<>&"'\\]/g, '').trim();
if (!name || [brand.primary, brand.accent].some((c) => !/^#[0-9a-f]{6}$/i.test(c))) throw new Error('The brand is not whole');
const res = 'android/app/src/main/res/';
change(`${res}values/strings.xml`, ['app_name', 'title_activity_main'].map((k) => [new RegExp(`<string name="${k}">.*?</string>`), `<string name="${k}">${name}</string>`]));
change(`${res}values/colors.xml`, Object.entries({ ic_launcher_background: brand.primary, colorPrimary: brand.primary, colorPrimaryDark: brand.primary, colorAccent: brand.accent }).map(([k, c]) => [new RegExp(`<color name="${k}">.*?</color>`), `<color name="${k}">${c}</color>`]));
change('capacitor.config.ts', [[/appName: '.*?'/, `appName: '${name}'`]]);
const plist = 'ios/App/App/Info.plist';
if (existsSync(at(plist))) change(plist, [[/(?<=<key>CFBundleDisplayName<\/key>\s*<string>).*?(?=<\/string>)/, name]]);
// The admin draws every icon as a PNG of 512 pixels. Without one the bag stays, on the main colour.
if (brand.app) {
    const file = await fetch(brand.app);
    if (!file.ok) throw new Error(`The icon did not come: HTTP ${file.status}`);
    mkdirSync(at(`${res}drawable-nodpi`), { recursive: true });
    writeFileSync(at(`${res}drawable-nodpi/brand_icon.png`), Buffer.from(await file.arrayBuffer()));
    for (const icon of ['ic_launcher', 'ic_launcher_round']) {
        writeFileSync(at(`${res}mipmap-anydpi-v26/${icon}.xml`), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/white" />
    <foreground><inset android:drawable="@drawable/brand_icon" android:inset="22%" /></foreground>
</adaptive-icon>
`);
    }
}
console.log(`${name}, ${brand.primary}${brand.app ? ', own icon' : ''}`);
