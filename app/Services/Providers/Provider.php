<?php

namespace App\Services\Providers;

/** One company that carries messages. A new one is a new class and a line in Providers::DRIVERS. */
interface Provider
{
    /** @return array<string, string> the settings it needs, with Laravel's validation rules */
    public static function fields(): array;

    /** @return list<string> settings that are never shown again once saved */
    public static function secrets(): array;

    /**
     * @param  array{kind: string, subject: string, text: string, vars: list<string>}  $message
     * @return string|null the provider's own number for the message
     *
     * @throws SendFailed
     */
    public function send(string $to, array $message): ?string;
}
