<?php

namespace App\Services;

use App\Models\PushTarget;
use App\Models\SystemSetting;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\VAPID;
use Minishlink\WebPush\WebPush;
use Throwable;

/**
 * Push messages. Browsers need no account anywhere: the server makes its own key pair once. The Android and iOS apps go
 * through Firebase, which needs the service account file of the owner's Firebase project (admin, "সিস্টেম").
 */
class Push
{
    public function webKey(): string
    {
        return $this->keys()['publicKey'];
    }

    public function appReady(): bool
    {
        return isset(SystemSetting::read('firebase')['private_key']);
    }

    /** @param iterable<PushTarget> $targets each with its user loaded */
    public function send(iterable $targets, callable $text, ?string $link): void
    {
        $targets = collect($targets);
        $gone = [...$this->web($targets->where('kind', 'web'), $text, $link), ...$this->app($targets->where('kind', 'app'), $text, $link)];
        $gone !== [] && PushTarget::query()->withoutGlobalScopes()->whereIn('id', $gone)->delete();
    }

    /** @return list<int> targets that do not exist any more */
    private function web(iterable $targets, callable $text, ?string $link): array
    {
        $byAddress = [];
        try {
            $push = new WebPush(['VAPID' => ['subject' => config('app.url')] + $this->keys()], ['TTL' => 43200], Http::connectTimeout(4)->timeout(8)->buildClient());
            foreach ($targets as $t) {
                $a = json_decode($t->address, true);
                $byAddress[$a['endpoint']] = $t->id;
                [$title, $body] = $text($t);
                $push->queueNotification(new Subscription($a['endpoint'], $a['keys']['p256dh'], $a['keys']['auth'], $a['contentEncoding'] ?? 'aes128gcm'), json_encode(['title' => $title, 'body' => $body, 'link' => $link], JSON_UNESCAPED_UNICODE));
            }
            $gone = [];
            foreach ($push->flush() as $report) {
                $report->isSubscriptionExpired() && $gone[] = $byAddress[$report->getEndpoint()] ?? 0;
            }

            return $gone;
        } catch (Throwable $e) {
            Log::warning('Web push failed: '.$e->getMessage());

            return [];
        }
    }

    /** @return list<int> */
    private function app(iterable $targets, callable $text, ?string $link): array
    {
        $gone = [];
        $account = SystemSetting::read('firebase');
        if ($account === null) {
            return $gone;
        }
        foreach ($targets as $t) {
            [$title, $body] = $text($t);
            try {
                $answer = Http::withToken($this->googleToken($account))->connectTimeout(4)->timeout(8)
                    ->post("https://fcm.googleapis.com/v1/projects/{$account['project_id']}/messages:send", ['message' => ['token' => $t->address, 'notification' => ['title' => $title, 'body' => $body], 'data' => ['link' => (string) $link], 'android' => ['priority' => 'HIGH']]]);
                $answer->status() === 404 && $gone[] = $t->id;
                $answer->successful() || $answer->status() === 404 || Log::warning('Firebase refused a push message: '.$answer->status());
            } catch (Throwable $e) {
                Log::warning('Firebase push failed: '.$e::class);
            }
        }

        return $gone;
    }

    private function googleToken(array $account): string
    {
        return Cache::remember('fcm:'.sha1($account['client_email']), 3000, function () use ($account) {
            $part = fn (array $x) => rtrim(strtr(base64_encode(json_encode($x)), '+/', '-_'), '=');
            $body = $part(['alg' => 'RS256', 'typ' => 'JWT']).'.'.$part(['iss' => $account['client_email'], 'scope' => 'https://www.googleapis.com/auth/firebase.messaging', 'aud' => 'https://oauth2.googleapis.com/token', 'iat' => time(), 'exp' => time() + 3600]);
            openssl_sign($body, $signature, $account['private_key'], OPENSSL_ALGO_SHA256);

            return Http::asForm()->connectTimeout(4)->timeout(8)->post('https://oauth2.googleapis.com/token', ['grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $body.'.'.rtrim(strtr(base64_encode($signature), '+/', '-_'), '=')])->throw()->json('access_token');
        });
    }

    /** @return array{publicKey: string, privateKey: string} */
    private function keys(): array
    {
        $keys = SystemSetting::read('vapid');
        if ($keys === null) {
            $keys = VAPID::createVapidKeys();
            SystemSetting::put('vapid', $keys);
        }

        return $keys;
    }
}
