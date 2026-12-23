<?php

namespace App\Services;

use App\Models\SystemSetting;

/**
 * The texts of the automatic messages. The super administrator can change the wording, and WhatsApp needs the same wording
 * approved by Meta, so a shop does not write its own; only an offer carries the owner's words.
 */
class Texts
{
    /** What each kind of message can say, in the order of a WhatsApp template's {{1}}, {{2}} … */
    public const KINDS = [
        'receipt' => ['name', 'shop', 'total', 'due', 'link'],
        'due' => ['name', 'shop', 'due', 'link'],
        'statement' => ['name', 'shop', 'month', 'due', 'link'],
        'offer' => ['name', 'shop', 'text'],
        'summary' => ['shop', 'text'],
    ];

    private const START = [
        'receipt' => '{name}, {shop}-এ আপনার বিল {total}। খাতায় মোট বাকি {due}। রসিদ: {link} ধন্যবাদ।',
        'due' => 'আসসালামু আলাইকুম {name}, {shop}-এ আপনার বাকি আছে {due}। পুরো হিসাব: {link} সুবিধামতো দিয়ে দিলে উপকার হয়।',
        'statement' => '{name}, {shop}-এ আপনার {month} মাসের হিসাব। এখন বাকি {due}। মালের তালিকাসহ বিল: {link} ধন্যবাদ।',
        'offer' => '{name}, {shop} থেকে: {text} এ রকম মেসেজ না চাইলে দোকানে জানান।',
        'summary' => '{shop}, আজকের হিসাব। {text} বিস্তারিত অ্যাপে দেখুন।',
    ];

    private const SUBJECTS = ['receipt' => 'আপনার রসিদ', 'due' => 'বাকির হিসাব', 'statement' => 'মাসের বিল', 'offer' => 'অফার', 'summary' => 'আজকের হিসাব'];

    /** @return array<string, string> */
    public static function all(): array
    {
        return array_merge(self::START, SystemSetting::read('texts') ?? []);
    }

    /** @return array{kind: string, subject: string, text: string, vars: list<string>} */
    public static function make(string $kind, array $vars): array
    {
        $values = array_map(fn (string $v) => (string) ($vars[$v] ?? ''), self::KINDS[$kind]);

        return ['kind' => $kind, 'subject' => ($vars['shop'] ?? '').': '.self::SUBJECTS[$kind], 'vars' => $values,
            'text' => str_replace(array_map(fn (string $v) => '{'.$v.'}', self::KINDS[$kind]), $values, self::all()[$kind])];
    }

    /** How many SMS a text is charged as: 160 or 70 characters alone, 153 or 67 in each part of a longer one. Bangla has the shorter ones. */
    public static function smsParts(string $text): int
    {
        $basic = '@£$¥èéùìòÇ'."\n\r".'ØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
        $double = '^{}\\[~]|€';
        $length = 0;
        foreach (mb_str_split($text) as $char) {
            if (mb_strpos($double, $char) !== false) {
                $length += 2;
            } elseif (mb_strpos($basic, $char) !== false) {
                $length++;
            } else {
                $units = intdiv(strlen(mb_convert_encoding($text, 'UTF-16BE', 'UTF-8')), 2);

                return $units <= 70 ? 1 : (int) ceil($units / 67);
            }
        }

        return $length <= 160 ? 1 : (int) ceil($length / 153);
    }
}
