<?php

namespace App\Services\Providers;

use App\Services\Texts;

/**
 * Meta's WhatsApp Business Cloud API. A message that a business starts must use a template Meta has approved, so every kind of
 * message has its own template name, and the text goes as the template's {{1}}, {{2}} … in the order of Texts::KINDS.
 */
class WhatsappCloud implements Provider
{
    use CallsHttp;

    public function __construct(private array $config) {}

    public static function fields(): array
    {
        return ['version' => ['required', 'regex:/^v\d{2}\.\d$/'], 'phone_number_id' => ['required', 'regex:/^\d{5,30}$/'], 'token' => ['required', 'string', 'max:1000'], 'language' => ['required', 'regex:/^[a-z]{2}(_[A-Z]{2})?$/']]
            + collect(array_keys(Texts::KINDS))->mapWithKeys(fn (string $k) => ["template_$k" => ['nullable', 'regex:/^[a-z0-9_]{1,200}$/']])->all();
    }

    public static function secrets(): array
    {
        return ['token'];
    }

    public function send(string $to, array $message): ?string
    {
        $template = $this->config['template_'.$message['kind']] ?? null;
        if (blank($template)) {
            throw new SendFailed('No template for '.$message['kind'], false);
        }
        // Meta refuses line breaks and long gaps inside a value.
        $values = array_map(fn (string $v) => ['type' => 'text', 'text' => trim(preg_replace('/\s+/u', ' ', $v)) ?: '-'], $message['vars']);
        $answer = $this->call(fn ($http) => $http->withToken($this->config['token'])->post("https://graph.facebook.com/{$this->config['version']}/{$this->config['phone_number_id']}/messages", [
            'messaging_product' => 'whatsapp', 'to' => $to, 'type' => 'template',
            'template' => ['name' => $template, 'language' => ['code' => $this->config['language']], 'components' => [['type' => 'body', 'parameters' => $values]]],
        ]));
        if (! $answer->successful() || blank($answer->json('messages.0.id'))) {
            throw new SendFailed('Meta: '.($answer->json('error.message') ?? 'HTTP '.$answer->status()), false);
        }

        return $answer->json('messages.0.id');
    }
}
