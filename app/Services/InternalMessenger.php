<?php

namespace App\Services;

use App\Domain\DomainError;
use App\Mail\PlainMail;
use App\Models\InternalMessage;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * GeckoX's own messages to the people of a shop, through GeckoX's own WhatsApp number and SIM: a sign-in code, a word about the
 * subscription, support. A shop's message to its customer never goes this way, whatever the switches say: the receiver must be
 * a person with an account here and the purpose must be on the list.
 */
class InternalMessenger
{
    public const PURPOSES = ['login_otp', 'subscription', 'support'];

    public function __construct(private Geckox $geckox) {}

    /** @return string|null the way it went, or null when no way was open */
    public function send(object $receiver, string $purpose, string $subject, string $body): ?string
    {
        if (! $receiver instanceof User || ! in_array($purpose, self::PURPOSES, true)) {
            throw new DomainError('internal_channel_only', 'এই নম্বর শুধু সিস্টেমের নিজের মেসেজের জন্য। দোকানের মেসেজ এখান থেকে যাবে না।', 'This number is only for the service\'s own messages.', 403);
        }
        $shop = $receiver->shop;
        if ($receiver->phone !== null && $this->geckox->ready() && $shop->geckox_user_id !== null && $shop->geckox_license !== null) {
            foreach (['whatsapp', 'sms'] as $channel) {
                [$state, $reason] = $this->viaGeckox($receiver, $channel, $body, $purpose === 'login_otp');
                $this->note($receiver, $purpose, $channel, $state, $reason);
                if (in_array($state, ['queued', 'sent', 'delivered'], true)) {
                    return $channel;
                }
            }
        }
        if ($receiver->email === null) {
            return null;
        }
        try {
            Mail::to($receiver->email)->send(new PlainMail($subject, $body));
            $this->note($receiver, $purpose, 'email', 'sent');

            return 'email';
        } catch (Throwable $e) {
            Log::warning('A message of the service was not mailed: '.$e::class);
            $this->note($receiver, $purpose, 'email', 'failed', 'MAIL');

            return null;
        }
    }

    /** @return array{0: string, 1: ?string} */
    private function viaGeckox(User $receiver, string $channel, string $body, bool $code): array
    {
        try {
            $answer = $this->geckox->call('messages', ['user' => $receiver->shop->geckox_user_id, 'license' => $receiver->shop->geckox_license,
                'messages' => [['id' => (string) Str::uuid(), 'channel' => $channel, 'to' => $receiver->phone, 'body' => $body, 'code' => $code]]]);

            return [$answer['messages'][0]['state'] ?? 'failed', $answer['messages'][0]['reason'] ?? null];
        } catch (Throwable $e) {
            return ['failed', class_basename($e)];
        }
    }

    private function note(User $receiver, string $purpose, string $channel, string $state, ?string $reason = null): void
    {
        InternalMessage::create(['uuid' => (string) Str::uuid(), 'user_id' => $receiver->id, 'purpose' => $purpose, 'channel' => $channel, 'state' => $state, 'reason' => $reason]);
    }
}
