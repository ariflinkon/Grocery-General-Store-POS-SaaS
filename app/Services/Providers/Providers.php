<?php

namespace App\Services\Providers;

use App\Domain\DomainError;
use App\Models\ChannelProvider;
use App\Models\ChannelSwitch;
use App\Services\Texts;
use App\Support\Audit;
use Illuminate\Support\Facades\Validator;

/** Which company carries which channel. Keys are kept encrypted and never shown again. */
class Providers
{
    /** @var array<string, array<string, class-string<Provider>>> */
    private const DRIVERS = [
        'whatsapp_auto' => ['whatsapp_cloud' => WhatsappCloud::class],
        'sms' => ['http_sms' => HttpSms::class],
        'email' => ['smtp' => Smtp::class],
    ];

    /** @return array<string, class-string<Provider>> */
    public static function drivers(string $channel): array
    {
        return (self::DRIVERS[$channel] ?? []) + (app()->isProduction() ? [] : ['test' => TestGateway::class]);
    }

    public function for(string $channel): Provider
    {
        $row = ChannelProvider::query()->where('channel', $channel)->firstOrFail();
        $class = self::drivers($channel)[$row->driver] ?? throw new SendFailed('No such provider here', false);

        return new $class($row->config);
    }

    public function describe(string $channel): array
    {
        $row = ChannelProvider::query()->where('channel', $channel)->first();
        $config = $row->config ?? [];

        return ['channel' => $channel, 'driver' => $row?->driver, 'price_k' => $row->price_k ?? 0, 'tested_at' => $row?->tested_at?->toIso8601String(), 'last_error' => $row?->last_error,
            'drivers' => collect(self::drivers($channel))->map(fn (string $class, string $key) => ['key' => $key, 'fields' => collect($class::fields())->map(fn (array $rules, string $name) => [
                'name' => $name, 'secret' => in_array($name, $class::secrets(), true), 'required' => in_array('required', $rules, true),
                'value' => $row?->driver === $key && ! in_array($name, $class::secrets(), true) ? ($config[$name] ?? null) : null, 'saved' => $row?->driver === $key && filled($config[$name] ?? null),
            ])->values()])->values()];
    }

    /** New settings count as untested, and until a test message went out the channel stands still. */
    public function save(string $channel, string $driver, array $config, int $priceK): void
    {
        $class = self::drivers($channel)[$driver] ?? throw new DomainError('provider_unknown', 'এই সার্ভিস এখানে নেই।', 'There is no such provider.', 404);
        $old = ChannelProvider::query()->where('channel', $channel)->first();
        foreach ($class::secrets() as $secret) {
            if (blank($config[$secret] ?? null) && $old?->driver === $driver) {
                $config[$secret] = $old->config[$secret] ?? null;   // left empty: keep the saved one
            }
        }
        $config = Validator::make($config, $class::fields())->validate();
        $this->notGeckox($config);
        ChannelProvider::query()->updateOrCreate(['channel' => $channel], ['driver' => $driver, 'config' => $config, 'price_k' => $priceK]
            + ($old !== null && $old->driver === $driver && $old->config == $config ? [] : ['tested_at' => null, 'last_error' => null]));
        Audit::log('provider.save', $channel, ['driver' => $driver]);
    }

    public function test(string $channel, string $to): void
    {
        $row = ChannelProvider::query()->where('channel', $channel)->firstOrFail();
        $message = Texts::make('due', ['name' => 'টেস্ট', 'shop' => config('pos.brand.name_bn'), 'due' => '৳০', 'link' => url('/')]);
        try {
            $this->for($channel)->send($to, $message);
            $row->update(['tested_at' => now(), 'last_error' => null]);
            Audit::log('provider.test', $channel);
        } catch (SendFailed $e) {
            $row->update(['tested_at' => null, 'last_error' => $e->getMessage()]);
            throw new DomainError('test_failed', 'টেস্ট মেসেজ যায়নি: '.$e->getMessage(), 'The test message did not go out: '.$e->getMessage());
        }
    }

    public function drop(string $channel): void
    {
        ChannelSwitch::query()->where('channel', $channel)->update(['enabled' => false]);
        ChannelProvider::query()->where('channel', $channel)->delete();
        Audit::log('provider.drop', $channel);
    }

    /** GeckoX's own number and SIM are for its own messages. No shop's message goes there, so it cannot be a provider either. */
    private function notGeckox(array $config): void
    {
        $own = preg_replace('/^www\./', '', (string) parse_url((string) config('pos.geckox.url'), PHP_URL_HOST));
        $host = strtolower((string) (parse_url((string) ($config['url'] ?? ''), PHP_URL_HOST) ?: ($config['host'] ?? '')));
        if ($own !== '' && isset($config['url']) && ($host === $own || str_ends_with($host, ".$own"))) {
            throw new DomainError('internal_channel_only', 'GeckoX-এর নিজের সার্ভার দিয়ে দোকানের মেসেজ পাঠানো যাবে না।', 'GeckoX\'s own server cannot carry the messages of shops.', 403);
        }
    }
}
