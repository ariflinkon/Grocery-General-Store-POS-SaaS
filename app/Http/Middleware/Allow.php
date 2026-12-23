<?php

namespace App\Http\Middleware;

use App\Domain\DomainError;
use App\Support\Tenant;
use Closure;
use Illuminate\Http\Request;

/** allow:products — the role must have the ability. allow:products,write — and the package must be running. allow:approve,write,offers — and must include offers. */
class Allow
{
    public function handle(Request $request, Closure $next, string $ability, ?string $write = null, ?string $feature = null)
    {
        if (! Tenant::user()->allows($ability)) {
            throw new DomainError('not_allowed', 'এই কাজের অনুমতি আপনার নেই।', 'You are not allowed to do this.', 403);
        }
        if ($write !== null && ! Tenant::shop()->writable()) {
            throw new DomainError('access_ended', 'প্যাকেজের মেয়াদ শেষ। পুরোনো হিসাব দেখা যাবে, নতুন কিছু লেখা যাবে না।', 'The package has ended. You can read everything, but not add to it.', 402);
        }

        if ($feature !== null && ! Tenant::shop()->plan?->has($feature)) {
            throw new DomainError('not_in_plan', 'এই সুবিধা আপনার প্যাকেজে নেই।', 'Your package does not include this.', 403);
        }

        return $next($request);
    }
}
