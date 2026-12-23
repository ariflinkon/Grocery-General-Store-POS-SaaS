<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        // Many shops here share one address of their internet provider, so an address alone gets a high limit.
        RateLimiter::for('sign-in', fn (Request $r) => [
            Limit::perMinute(8)->by('login:'.mb_strtolower(trim((string) $r->input('login', $r->input('email')))).'|'.$r->ip()),
            Limit::perHour(60)->by('login-any-address:'.mb_strtolower(trim((string) $r->input('login', $r->input('email'))))),
            Limit::perMinute(120)->by('address:'.$r->ip()),
        ]);
        RateLimiter::for('shop', fn (Request $r) => Limit::perMinute(600)->by('token:'.hash('sha256', (string) $r->bearerToken())));
    }
}
