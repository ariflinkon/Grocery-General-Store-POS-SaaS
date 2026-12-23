<?php

namespace App\Services\Providers;

use Exception;

/** again: true only when it is certain that nothing went out, so that nobody gets the same message twice. */
class SendFailed extends Exception
{
    public function __construct(string $reason, public readonly bool $again)
    {
        parent::__construct(mb_substr($reason, 0, 180));
    }
}
