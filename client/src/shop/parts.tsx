import { Barcode, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { amountOf, baseName, type Base } from '../domain/format';
import { findCode, search } from '../domain/scan';
import { t } from '../lib/i18n';
import { get, useApp } from '../lib/store';
import type { Product, Unit } from '../lib/types';
import { Btn, NumberBox, say, Text } from '../ui/kit';
import { Camera } from './dialogs';

export const nameOf = (p: { name_bn: string; name_en: string | null }) => t(p.name_bn, p.name_en || p.name_bn);

/** One product, by name, short code, barcode or camera. */
export function PickProduct({ value, onValue, label, autoFocus, unit }: { value: Product | null; onValue: (p: Product | null, unit?: Unit) => void; label: string; autoFocus?: boolean; unit?: boolean }) {
    const products = useApp((s) => s.products);
    const [q, setQ] = useState('');
    const [camera, setCamera] = useState(false);
    const found = useMemo(() => search(products, q, 8), [products, q]);
    const code = (c: string) => {
        const hit = findCode(c, get().products, get().me!.shop.settings);
        if (hit) { onValue(hit.product, hit.unit); setQ(''); setCamera(false); }
        return !!hit;
    };
    if (value) return <div className="field"><span>{label}</span><div className="chosen"><b className="grow">{nameOf(value)}</b>{!unit && <span className="soft small">{t('স্টক', 'Stock')} {amountOf(value.stock, value.base)}</span>}<button type="button" className="icon" aria-label={t('অন্যটি বাছুন', 'Choose another')} onClick={() => onValue(null)}><X size={18} /></button></div></div>;
    return <div className="field"><span>{label}</span>
        <div className="row"><Text autoFocus={autoFocus} type="search" aria-label={label} value={q} onValue={setQ} placeholder={t('নাম, শর্টকোড বা বারকোড', 'Name, short code or barcode')}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (!q.trim() || code(q.trim())) return; if (found[0]) { onValue(found[0]); setQ(''); } else say(t('এই নামে বা কোডে কিছু নেই।', 'Nothing by this name or code.'), true); }} />
            <button type="button" className="icon" aria-label={t('ক্যামেরায় স্ক্যান', 'Scan with the camera')} onClick={() => setCamera(true)}><Barcode size={26} /></button></div>
        {found.length > 0 && <div className="drop">{found.map((p) => <button type="button" key={p.id} onClick={() => { onValue(p); setQ(''); }}><span className="grow">{nameOf(p)}</span><span className="soft small">{amountOf(p.stock, p.base)}</span></button>)}</div>}
        {camera && <Camera onClose={() => setCamera(false)} onCode={code} />}
    </div>;
}

/** Kilograms, litres or pieces in, whole grams, millilitres or pieces out. */
export const QtyBox = ({ base, value, onValue, ...rest }: { base: Base; value: number | null; onValue: (v: number | null) => void; autoFocus?: boolean; className?: string; 'aria-label'?: string }) =>
    <NumberBox key={base} {...rest} places={base === 'pc' ? 0 : 3} unit={baseName(base, true)} value={value} onValue={onValue} />;

export function Tabs({ at, here, all }: { at: string; here: string; all: [string, string][] }) {
    const row = useRef<HTMLElement>(null);
    useEffect(() => {       // on a phone the chosen tab may stand outside the row
        const tab = row.current?.querySelector<HTMLElement>('[aria-current]');
        if (tab) row.current!.scrollLeft = tab.offsetLeft - row.current!.offsetLeft - (row.current!.clientWidth - tab.clientWidth) / 2;
    }, [here]);
    return <nav className="subnav" ref={row}>{all.map(([key, name]) => <a key={key} href={`#/${at}${key ? '/' + key : ''}`} aria-current={key === here ? 'page' : undefined}>{name}</a>)}</nav>;
}

/** A bar for the main action of a long form: always in reach. */
export const SaveBar = ({ busy, disabled, onSave, children }: { busy: boolean; disabled?: boolean; onSave: () => void; children: React.ReactNode }) =>
    <div className="savebar"><Btn look="main" big busy={busy} disabled={disabled} onClick={onSave}>{children}</Btn></div>;
