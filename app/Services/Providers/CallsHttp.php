<?php

namespace App\Services\Providers;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

trait CallsHttp
{
    private function call(callable $send): Response
    {
        try {
            /** @var Response $answer */
            $answer = $send($this->http());
        } catch (ConnectionException $e) {
            // Not reached at all (cURL 5, 6, 7, 35): try again. No answer after it was sent: it may have gone out.
            throw new SendFailed('No connection', preg_match('/cURL error (5|6|7|35):/', $e->getMessage()) === 1);
        }
        if ($answer->serverError() || $answer->status() === 429) {
            throw new SendFailed('HTTP '.$answer->status(), true);
        }

        return $answer;
    }

    private function http(): PendingRequest
    {
        return Http::timeout(15)->connectTimeout(5)->withoutRedirecting()->acceptJson();
    }
}
