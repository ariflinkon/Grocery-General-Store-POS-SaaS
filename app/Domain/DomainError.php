<?php

namespace App\Domain;

use Exception;
use Illuminate\Http\JsonResponse;

/** A rule of the shop was broken. The code is for the app, the two texts are for the person. */
class DomainError extends Exception
{
    public function __construct(public readonly string $reason, public readonly string $bn, public readonly string $en, public readonly int $status = 422, public readonly array $details = [])
    {
        parent::__construct($en);
    }

    public function render(): JsonResponse
    {
        return response()->json($this->body(), $this->status);
    }

    public function body(): array
    {
        return ['error' => ['code' => $this->reason, 'message_bn' => $this->bn, 'message' => $this->en] + $this->details];
    }

    public function report(): bool
    {
        return true; // expected, not worth a log line
    }
}
