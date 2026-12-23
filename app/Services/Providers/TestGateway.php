<?php

namespace App\Services\Providers;

use Illuminate\Support\Facades\Cache;

/** Sends nothing and remembers what it was given. Only outside production. A number that ends in 0000 fails. */
class TestGateway implements Provider
{
    public function __construct(private array $config) {}

    public static function fields(): array
    {
        return [];
    }

    public static function secrets(): array
    {
        return [];
    }

    public function send(string $to, array $message): ?string
    {
        if (str_ends_with($to, '0000')) {
            throw new SendFailed('Test number that fails', true);
        }
        Cache::put('test-gateway', [...Cache::get('test-gateway', []), ['to' => $to, 'text' => $message['text']]], 3600);

        return 'test-'.count(Cache::get('test-gateway'));
    }
}
