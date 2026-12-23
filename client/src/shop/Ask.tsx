import { Microphone, PaperPlaneRight } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { getLang, t } from '../lib/i18n';
import { api } from '../lib/store';
import { Btn, say, Text, useBusy } from '../ui/kit';

interface Listener { lang: string; interimResults: boolean; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; onerror: (e: { error: string }) => void; start(): void; stop(): void }
const Speech = (window as unknown as Record<string, (new () => Listener) | undefined>).SpeechRecognition ?? (window as unknown as Record<string, (new () => Listener) | undefined>).webkitSpeechRecognition;

/** A question about the shop's numbers, typed or spoken. Only drawn when the administrator has switched the module on. */
export function Ask() {
    const [q, setQ] = useState('');
    const [log, setLog] = useState<{ q: string; a: string }[]>([]);
    const [hearing, setHearing] = useState(false);
    const [busy, run] = useBusy();
    const ear = useRef<Listener | null>(null);
    const ask = (text: string) => { if (text.trim().length >= 3) void run(async () => { const { answer } = await api<{ answer: string }>('POST', 'ai/ask', { question: text.trim() }, 90); setLog((l) => [{ q: text.trim(), a: answer }, ...l]); setQ(''); }); };
    const listen = () => {
        if (hearing) return ear.current?.stop();
        const s = ear.current = new Speech!();
        s.lang = getLang() === 'bn' ? 'bn-BD' : 'en-US';
        s.interimResults = false;
        s.onresult = (e) => { const text = e.results[0][0].transcript; setQ(text); ask(text); };
        s.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') say(t('মাইক্রোফোন চালু হয়নি। অনুমতি দিয়ে আবার চেষ্টা করুন।', 'The microphone did not start. Allow it and try again.'), true); };
        s.onend = () => setHearing(false);
        s.start();
        setHearing(true);
    };
    const ideas = [t('আজ কত লাভ হলো?', 'What is the profit today?'), t('এই মাসে কোন মাল সবচেয়ে বেশি চলেছে?', 'What sold best this month?'), t('গত সপ্তাহের চেয়ে বিক্রি বাড়ল না কমল?', 'Are sales up or down from last week?')];
    return <div className="stack" style={{ maxWidth: 720 }}>
        <form className="row" onSubmit={(e) => { e.preventDefault(); ask(q); }}><Text value={q} onValue={setQ} maxLength={500} placeholder={t('দোকানের হিসাব নিয়ে প্রশ্ন', 'A question about your shop')} aria-label={t('প্রশ্ন', 'Question')} />
            {Speech && <Btn onClick={listen} look={hearing ? 'go' : 'plain'} aria-label={t('বলে প্রশ্ন করুন', 'Ask by voice')}><Microphone size={22} weight={hearing ? 'fill' : 'regular'} />{hearing && t('শুনছি', 'Listening')}</Btn>}<Btn look="main" type="submit" busy={busy} disabled={q.trim().length < 3} aria-label={t('জিজ্ঞেস করুন', 'Ask')}><PaperPlaneRight size={22} /></Btn></form>
        {!log.length && <div className="chips">{ideas.map((i) => <button type="button" key={i} disabled={busy} onClick={() => { setQ(i); ask(i); }}>{i}</button>)}</div>}
        {log.map((x, i) => <div className="panel pad" key={log.length - i}><p className="soft">{x.q}</p><p style={{ whiteSpace: 'pre-line', fontSize: 18 }}>{x.a}</p></div>)}
        <p className="soft small">{t('উত্তর যন্ত্রের বানানো, ভুল হতে পারে। টাকার সিদ্ধান্তের আগে হিসাবের পাতায় মিলিয়ে নিন।', 'Answers are made by a machine and can be wrong. Check the reports before you decide about money.')}</p></div>;
}
