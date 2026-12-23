<?php

namespace App\Services\Providers;

use App\Mail\PlainMail;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;

class Smtp implements Provider
{
    public function __construct(private array $config) {}

    public static function fields(): array
    {
        return ['host' => ['required', 'string', 'max:190', 'regex:/^[A-Za-z0-9.-]+$/'], 'port' => ['required', 'integer', 'in:465,587,2525'], 'username' => ['required', 'string', 'max:190'], 'password' => ['required', 'string', 'max:300'], 'from' => ['required', 'email', 'max:190']];
    }

    public static function secrets(): array
    {
        return ['password'];
    }

    public function send(string $to, array $message): ?string
    {
        $mailer = Mail::build(['transport' => 'smtp', 'scheme' => (int) $this->config['port'] === 465 ? 'smtps' : 'smtp', 'host' => $this->config['host'], 'port' => (int) $this->config['port'], 'username' => $this->config['username'], 'password' => $this->config['password'], 'timeout' => 15]);
        try {
            $sent = $mailer->to($to)->send((new PlainMail($message['subject'], $message['text']))->from($this->config['from']));
        } catch (TransportExceptionInterface $e) {
            throw new SendFailed('SMTP: '.$e->getMessage(), str_contains($e->getMessage(), 'Connection could not be established'));
        }

        return mb_substr((string) $sent?->getMessageId(), 0, 120) ?: null;
    }
}
