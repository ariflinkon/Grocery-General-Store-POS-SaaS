<?php

namespace App\Services\Providers;

/** Any SMS gateway of Bangladesh that takes a web call: the address, the names of its fields and what a good answer looks like. */
class HttpSms implements Provider
{
    use CallsHttp;

    public function __construct(private array $config) {}

    public static function fields(): array
    {
        return ['url' => ['required', 'url:https', 'max:300'], 'method' => ['required', 'in:GET,POST,JSON'], 'to_field' => ['required', 'string', 'max:40'], 'text_field' => ['required', 'string', 'max:40'],
            'extra' => ['nullable', 'string', 'max:2000'], 'success' => ['required', 'string', 'max:120']];
    }

    public static function secrets(): array
    {
        return ['extra'];   // API key and sender name, one name=value on each line
    }

    public function send(string $to, array $message): ?string
    {
        $data = [];
        foreach (preg_split('/\R/', (string) ($this->config['extra'] ?? ''), -1, PREG_SPLIT_NO_EMPTY) as $line) {
            [$name, $value] = array_pad(explode('=', $line, 2), 2, '');
            $data[trim($name)] = trim($value);
        }
        $data = [$this->config['to_field'] => $to, $this->config['text_field'] => $message['text']] + $data;
        $answer = $this->call(fn ($http) => match ($this->config['method']) {
            'GET' => $http->get($this->config['url'], $data),
            'POST' => $http->asForm()->post($this->config['url'], $data),
            default => $http->post($this->config['url'], $data),
        });
        // Gateways often answer 200 to a refused message, so their own word for success decides.
        if (! $answer->successful() || ! str_contains($answer->body(), $this->config['success'])) {
            throw new SendFailed('Gateway: '.trim(strip_tags($answer->body())), false);
        }

        return null;
    }
}
