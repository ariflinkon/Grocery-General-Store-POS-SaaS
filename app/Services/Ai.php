<?php

namespace App\Services;

use Anthropic\Client;
use Anthropic\Core\Exceptions\AnthropicException;
use App\Domain\DomainError;
use App\Domain\Reports;
use App\Models\AiUse;
use App\Models\Product;
use App\Models\SystemSetting;
use App\Support\Tenant;
use GuzzleHttp\Client as Http;
use Illuminate\Support\Facades\Log;

/**
 * An extra that nothing else depends on: questions about the shop's own numbers, and reading a supplier's paper. Off at the
 * start, and while it is off no shop sees a sign of it. It only reads; what it finds on a paper is a draft a person checks.
 */
class Ai
{
    private const MODEL = 'claude-opus-5-6';

    /** @return array{on: bool, key?: ?string, daily: int} */
    private function settings(): array
    {
        return (SystemSetting::read('ai') ?? []) + ['on' => false, 'key' => null, 'daily' => 30];
    }

    public function on(): bool
    {
        $s = $this->settings();

        return $s['on'] && filled($s['key']);
    }

    public function describe(): array
    {
        $s = $this->settings();
        $uses = AiUse::query()->withoutGlobalScope('shop')->where('created_at', '>=', now()->subDays(30));

        return ['on' => $s['on'], 'key' => filled($s['key']), 'daily' => $s['daily'], 'uses' => (clone $uses)->count(), 'tokens_in' => (int) (clone $uses)->sum('tokens_in'), 'tokens_out' => (int) $uses->sum('tokens_out')];
    }

    public function save(bool $on, ?string $key, int $daily): void
    {
        $key = filled($key) ? trim($key) : $this->settings()['key'];
        if ($on && blank($key)) {
            throw new DomainError('ai_not_ready', 'সেটআপ প্রয়োজন: আগে API key দিন।', 'Setup needed: enter the API key first.');
        }
        SystemSetting::put('ai', ['on' => $on, 'key' => $key, 'daily' => $daily]);
    }

    public function ask(string $question, Reports $reports): string
    {
        $today = now('Asia/Dhaka');
        $names = fn (array $rows) => array_map(fn (array $r) => ['name' => $r['name_bn'], 'sold_taka' => $r['net'] / 100, 'profit_taka' => $r['profit'] / 100, 'left' => $r['stock'], 'unit' => $r['base'], 'days_since_sale' => $r['idle']], $rows);
        $products = collect($reports->products($today->copy()->subDays(29), $today));
        $money = fn (array $rows) => array_map(fn (array $r) => array_map(fn ($v, $k) => is_int($v) && $k !== 'bills' ? $v / 100 : $v, $r, array_keys($r)), $rows);
        $facts = [
            'today' => $today->toDateString(), 'columns' => array_keys($reports->profit($today, $today)[0]),
            'days' => $money($reports->profit($today->copy()->subDays(34), $today)),
            'months' => $money($reports->profit($today->copy()->startOfMonth()->subMonths(11), $today, 'month')),
            'due_total_taka' => $reports->summary($today)['due_total'] / 100,
            'products_30_days' => ['best_sold' => $names($products->sortByDesc('net')->take(40)->values()->all()), 'most_profit' => $names($products->sortByDesc('profit')->take(20)->values()->all()), 'not_sold' => $names($products->where('qty', 0)->sortByDesc('stock_cost')->take(20)->values()->all())],
        ];

        return $this->call('question', [['type' => 'text', 'text' => "<facts>\n".json_encode($facts, JSON_UNESCAPED_UNICODE)."\n</facts>\n<question>\n$question\n</question>"]],
            'You answer the owner of a small grocery shop in Bangladesh about their own numbers. Use only the facts given; money is in taka. Answer in the language of the question, in one to three short plain sentences, with Bangla digits when the answer is Bangla. No lists, no markdown. When the facts do not hold the answer, say so and name the page of the app to look at.');
    }

    /** @return array{supplier: ?string, invoice_no: ?string, items: list<array<string, mixed>>} */
    public function readPaper(string $jpeg): array
    {
        $products = Product::query()->where('active', true)->with('units')->orderBy('id')->limit(3000)->get();
        $list = $products->map(fn (Product $p) => "$p->id|$p->name_bn|$p->name_en|".$p->units->map(fn ($u) => "$u->id=$u->name_bn")->implode(','))->implode("\n");
        $number = ['anyOf' => [['type' => 'integer'], ['type' => 'null']]];
        $text = ['anyOf' => [['type' => 'string'], ['type' => 'null']]];
        $item = ['written' => ['type' => 'string'], 'product_id' => $number, 'unit_id' => $number, 'quantity_thousandths' => $number, 'line_total_paisa' => $number];
        $answer = $this->call('paper', [
            ['type' => 'image', 'source' => ['type' => 'base64', 'mediaType' => 'image/jpeg', 'data' => base64_encode($jpeg)]],
            ['type' => 'text', 'text' => "<products>\n$list\n</products>"],
        ], 'You read a supplier\'s delivery paper (chalan) of a Bangladeshi grocery shop, printed or written by hand, in Bangla or English. Give every line of goods. "written" is the name as on the paper. product_id and unit_id come from the list (id|Bangla name|English name|unit id=unit name) and only when you are sure, otherwise null. quantity_thousandths is the quantity in that unit times 1000. line_total_paisa is the total of the line in taka times 100. Use null for anything you cannot read; never guess a number.',
            ['type' => 'object', 'properties' => ['supplier' => $text, 'invoice_no' => $text, 'items' => ['type' => 'array', 'items' => ['type' => 'object', 'properties' => $item, 'required' => array_keys($item), 'additionalProperties' => false]]], 'required' => ['supplier', 'invoice_no', 'items'], 'additionalProperties' => false]);
        $data = json_decode($answer, true);
        if (! is_array($data['items'] ?? null)) {
            throw $this->failed();
        }
        $units = $products->flatMap->units->keyBy('id');

        return ['supplier' => $data['supplier'] ?? null, 'invoice_no' => $data['invoice_no'] ?? null, 'items' => array_map(function (array $i) use ($units) {
            $unit = $units[$i['unit_id'] ?? 0] ?? null;
            $fits = $unit !== null && $unit->product_id === $i['product_id'];
            $positive = fn ($n) => is_int($n) && $n > 0 && $n < 100_000_000_000 ? $n : null;

            return ['written' => mb_substr((string) $i['written'], 0, 160), 'product_id' => $fits ? $unit->product_id : null, 'unit_id' => $fits ? $unit->id : null, 'qty_k' => $positive($i['quantity_thousandths']), 'cost' => $positive($i['line_total_paisa'])];
        }, array_slice($data['items'], 0, 200))];
    }

    private function call(string $kind, array $content, string $system, ?array $schema = null): string
    {
        $s = $this->settings();
        if (AiUse::query()->where('created_at', '>=', now('Asia/Dhaka')->startOfDay()->utc())->count() >= $s['daily']) {
            throw new DomainError('ai_daily', 'আজকের মতো শেষ। কাল আবার জিজ্ঞেস করুন।', 'That was all for today. Ask again tomorrow.', 429);
        }
        $use = AiUse::create(['user_id' => Tenant::user()->id, 'kind' => $kind]);
        try {
            $answer = $this->client($s['key'])->beta->messages->create(
                model: self::MODEL, maxTokens: 16000, system: $system, messages: [['role' => 'user', 'content' => $content]],
                outputConfig: ['effort' => $schema === null ? 'low' : 'medium'] + ($schema === null ? [] : ['format' => ['type' => 'json_schema', 'schema' => $schema]]),
                fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'],
            );
        } catch (AnthropicException $e) {
            Log::warning('The AI service did not answer: '.$e::class);
            throw $this->failed();
        }
        $use->update(['tokens_in' => $answer->usage->inputTokens, 'tokens_out' => $answer->usage->outputTokens]);
        $text = '';
        foreach ($answer->content as $block) {
            $block->type === 'text' && $text .= $block->text;
        }
        if ($answer->stopReason !== 'end_turn' || $text === '') {
            throw $this->failed();
        }

        return $text;
    }

    protected function client(string $key): Client
    {
        return new Client(apiKey: $key, requestOptions: ['transporter' => app()->bound('ai.http') ? app('ai.http') : new Http(['timeout' => 90, 'connect_timeout' => 5]), 'maxRetries' => 1]);
    }

    private function failed(): DomainError
    {
        return new DomainError('ai_failed', 'এখন উত্তর পাওয়া গেল না। একটু পরে আবার চেষ্টা করুন।', 'No answer right now. Try again in a while.', 503);
    }
}
