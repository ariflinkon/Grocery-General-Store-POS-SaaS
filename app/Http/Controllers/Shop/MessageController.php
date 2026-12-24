<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Http\Controllers\Controller;
use App\Models\ChannelMessage;
use App\Models\Customer;
use App\Models\MessageRule;
use App\Models\Sale;
use App\Services\AutoMessages;
use App\Services\Texts;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;

/** The automatic channels for the owner. For a shop that may use none of them these addresses do not exist. */
class MessageController extends Controller
{
    /** @var list<string> */
    private array $open = [];

    public function __construct(private AutoMessages $messages) {}

    private function enter(): void
    {
        $this->open = $this->messages->open(Tenant::shop());
        abort_if($this->open === [], 404);
    }

    public function index()
    {
        $this->enter();
        $rules = $this->messages->rules();
        $names = Customer::query()->pluck('name', 'id');

        return [
            'channels' => array_map(fn (string $c) => ['key' => $c, 'quota' => Tenant::shop()->plan->channels[$c]['quota'], 'used' => $this->messages->used(Tenant::id(), $c)], $this->open),
            'rules' => array_map(function (string $kind) use ($rules) {
                $r = $rules[$kind] ?? null;

                return ['kind' => $kind, 'channel' => in_array($r?->channel, $this->open, true) ? $r->channel : null, 'hour' => $r->hour ?? 10, 'day' => $r->day ?? 1, 'every' => $r->every ?? 7, 'text' => Texts::all()[$kind]];
            }, AutoMessages::RULES),
            'log' => ChannelMessage::query()->whereIn('channel', $this->open)->latest('id')->limit(200)->get()->map(fn (ChannelMessage $m) => ['id' => $m->id, 'kind' => $m->kind, 'channel' => $m->channel, 'to' => $m->to, 'name' => $names[$m->customer_id] ?? null, 'parts' => $m->parts, 'state' => $m->state === 'sending' ? 'queued' : $m->state, 'at' => ($m->sent_at ?? $m->created_at)->toIso8601String()]),
        ];
    }

    public function rules(Request $request)
    {
        $this->enter();
        $rows = $request->validate(['rules' => 'required|array|list|max:4', 'rules.*.kind' => 'required|distinct|in:'.implode(',', AutoMessages::RULES), 'rules.*.channel' => 'nullable|in:'.implode(',', $this->open),
            'rules.*.hour' => 'required|integer|between:9,20', 'rules.*.day' => 'required|integer|between:1,28', 'rules.*.every' => 'required|integer|between:1,60'])['rules'];
        foreach ($rows as $r) {
            MessageRule::query()->updateOrCreate(['kind' => $r['kind']], ['channel' => $r['channel'] ?? null, 'hour' => (int) $r['hour'], 'day' => (int) $r['day'], 'every' => (int) $r['every']]);
        }
        Audit::log('messages.rules');

        return $this->index();
    }

    public function send(Request $request)
    {
        $this->enter();
        $data = $request->validate(['uuid' => 'required|uuid', 'channel' => 'required|in:'.implode(',', $this->open), 'kind' => 'required|in:receipt,due,statement,offer', 'sale_id' => 'nullable|required_if:kind,receipt|integer', 'customer_id' => 'nullable|required_if:kind,due,statement|integer',
            'month' => 'nullable|required_if:kind,statement|date_format:Y-m', 'text' => 'nullable|required_if:kind,offer|string|min:5|max:300']);
        $by = Tenant::user();
        $once = $data['kind'].':'.$data['uuid'];
        if ($data['kind'] === 'offer') {
            $count = $this->messages->offer($data['uuid'], $data['text'], $data['channel'], $by);
            Audit::log('messages.offer', (string) $count);

            return ['queued' => $count];
        }
        $made = match ($data['kind']) {
            'receipt' => $this->messages->receipt(Sale::query()->with('customer')->findOrFail($data['sale_id']), $data['channel'], $by, $once),
            'due' => $this->messages->reminder(Customer::query()->findOrFail($data['customer_id']), $data['channel'], $by, $once),
            default => $this->messages->statement(Customer::query()->findOrFail($data['customer_id']), $data['month'], $data['channel'], $by, $once),
        };
        if ($made === null && ! ChannelMessage::query()->where('once', $once)->exists()) {
            throw new DomainError('message_impossible', 'মেসেজ পাঠানো গেল না: নম্বর নেই, বাকি নেই, বা কাস্টমার মেসেজ চান না।', 'Nothing to send: no number, nothing due, or the customer does not want messages.');
        }
        if ($made?->state === 'over') {
            throw new DomainError('quota_over', 'এই মাসের মেসেজের কোটা শেষ।', 'This month\'s messages are used up.');
        }

        return ['queued' => 1];
    }
}
