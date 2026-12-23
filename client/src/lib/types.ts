import type { Base } from '../domain/format';
import type { OfferKind, OfferRule } from '../domain/offers';

export interface Unit { id: number; name_bn: string; name_en: string; factor: number; retail: number | null; wholesale: number | null; mrp: number | null; gov_price: number | null; is_default: boolean; barcodes: string[] }
export interface Product { id: number; name_bn: string; name_en: string | null; shortcode: string | null; plu: number | null; base: Base; category: string | null; low_stock: number; track_expiry: boolean; on_price_list: boolean; active: boolean; vat_bp: number | null; stock: number; units: Unit[] }
export interface Customer { id: number; uuid: string; name: string; phone: string | null; address: string | null; tier: Tier; credit_limit: number | null; due_date: string | null; reminded_at: string | null; due: number; member_no: string | null; member_until: string | null; points: number; email?: string | null; no_messages?: boolean }
export interface Offer { id: number; name: string; kind: OfferKind; rule: OfferRule; members_only: boolean; starts_on: string; ends_on: string | null; ended: boolean }
export type Tier = 'retail' | 'wholesale';
export type Method = 'cash' | 'bkash' | 'nagad' | 'rocket' | 'card' | 'due' | 'exchange' | 'points' | 'cod';
export interface Payment { method: Method; amount: number; tendered?: number | null; ref?: string | null }

export interface ShopInfo {
    id: number; name: string; phone: string | null; address: string | null; logo: string | null; bangla_qr: string | null; status: string; access_until: string | null; writable: boolean; locked_until: string | null;
    settings: { round_to: number; receipt_width: number; receipt_lang: 'bn' | 'en'; receipt_footer: string | null; scale_prefix: string; scale_value: 'weight' | 'price'; expiry_days: number;
        vat: boolean; vat_bp: number; vat_bin: string | null; points: boolean; point_per: number; point_value: number; alert_discount_bp: number; mute: string[]; summary_hour: number };
    plan: { code: string; name_bn: string; name_en: string; limits: Record<string, number | null>; features: Record<string, boolean> } | null;
}
export interface Person { id: number; name: string; email: string | null; phone: string | null; role: 'owner' | 'manager' | 'cashier'; discount_limit_bp: number; active: boolean }
export interface Me { user: Person & { abilities: string[] }; shop: ShopInfo; share: boolean; device: { code: string; last_no: number }; branch: { id: number; name: string; all: { id: number; name: string }[] }; notices: number; messages?: string[]; ai?: boolean }
export interface Address { name: string; phone: string | null; address: string; charge: number; note: string | null }

export interface ReceiptItem { name_bn: string; name_en: string | null; unit_bn: string; unit_en: string; base: Base; factor: number; qty: number; unit_price: number; discount: number; total: number; net?: number; offer?: number; vat_bp?: number | null; vat?: number }
/** Everything a receipt shows, so it can be printed again without internet. */
export interface Receipt {
    memo_no: string; sold_at: string; seller: string | null; customer: { name: string; phone: string | null } | null; items: ReceiptItem[]; subtotal: number; discount: number; rounding: number; total: number;
    payments: Payment[]; token: string | null; shop: { name: string; phone: string | null; address: string | null; logo: string | null };
    vat?: number | null; bin?: string | null; buyer_bin?: string | null; delivery?: Address | null;
}
/** A bill on this device, from the moment it is made until the server has it. */
export interface LocalSale {
    uuid: string; memo_no: string; at: number; status: 'waiting' | 'rejected' | 'stored'; error?: { code: string; message: string; message_bn: string }; approve?: boolean;
    payload: Record<string, unknown> & { items: { product_id: number; qty: number }[]; payments: Payment[]; customer: { uuid: string } | null }; receipt: Receipt;
}
export interface CartLine { key: string; product_id: number; unit_id: number; name_bn: string; name_en: string | null; unit_bn: string; unit_en: string; base: Base; factor: number; qty: number; price: number; list: number | null; amount: number | null; discount: number }
export interface Cart { lines: CartLine[]; discount: number; tier: Tier; customer: { uuid: string; name: string; phone: string | null } | null; exchange: { uuid: string; amount: number } | null; delivery?: Address | null; buyer_bin?: string | null }
export interface HeldBill { id: string; at: number; cart: Cart; total: number }
export interface StatementEntry { type: string; at: string; amount: number; note: string | null; memo_no: string | null; total: number | null; items: Omit<ReceiptItem, 'discount'>[] }
export interface Statement { month: string; opening: number; taken: number; paid: number; closing: number; entries: StatementEntry[] }
export interface ListItem { product_id: number; unit_id: number; qty: number }
export interface StandingList { id: number; name: string; items: ListItem[] }
