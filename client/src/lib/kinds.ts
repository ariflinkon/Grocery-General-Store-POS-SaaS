import { getLang } from './i18n';

/** English names of the kinds that come with the ready list. A kind the shop made up itself is shown as written. */
const EN: Record<string, string> = {
    'আটা, ময়দা ও চিনি': 'Flour & sugar', 'কাঁচা মাল': 'Vegetables', 'ঘরের জিনিস': 'Household', 'চা, কফি ও পানীয়': 'Tea, coffee & drinks', 'চাল': 'Rice', 'ডাল ও ছোলা': 'Lentils',
    'ডিম ও দুধ': 'Eggs & milk', 'তেল ও ঘি': 'Oil & ghee', 'বিস্কুট ও স্ন্যাকস': 'Biscuits & snacks', 'ব্যক্তিগত যত্ন': 'Personal care', 'মসলা': 'Spices', 'সাবান ও পরিষ্কার': 'Soap & cleaning',
};
export const kindName = (kind: string | null): string => (kind && getLang() === 'en' ? (EN[kind] ?? kind) : (kind ?? ''));
