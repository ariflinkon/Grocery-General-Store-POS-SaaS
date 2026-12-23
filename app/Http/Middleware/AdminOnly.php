<?php

namespace App\Http\Middleware;

use App\Models\Admin;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class AdminOnly
{
    public function handle(Request $request, Closure $next)
    {
        $admin = $request->user('sanctum');
        if (! $admin instanceof Admin || ! $admin->active) {
            return response()->json(['error' => ['code' => 'signed_out', 'message' => 'Please sign in again.', 'message_bn' => 'আবার লগইন করুন।']], 401);
        }
        Auth::setUser($admin);

        return $next($request);
    }
}
