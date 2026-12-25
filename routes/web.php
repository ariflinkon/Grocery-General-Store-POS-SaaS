<?php

use App\Http\Controllers\PublicApi\GeckoxController;
use App\Http\Controllers\PublicApi\SiteController;
use Illuminate\Support\Facades\Route;

Route::get('/', [SiteController::class, 'home']);
Route::get('privacy', [SiteController::class, 'privacy'])->name('privacy');
Route::get('r/{token}', [SiteController::class, 'receipt'])->where('token', '[A-Za-z0-9_-]{22,64}')->middleware('throttle:60,1');
Route::get('k/{token}', [SiteController::class, 'dueBook'])->where('token', '[A-Za-z0-9]{32}')->middleware('throttle:60,1');
Route::post('{page}/{token}/messages', [SiteController::class, 'messages'])->where(['page' => '[rk]', 'token' => '[A-Za-z0-9_-]{22,64}'])->middleware('throttle:20,1');
Route::get('manifest.webmanifest', [SiteController::class, 'manifest']);
// The product's own signs in the colours of Branding, while no picture was uploaded. public/brand holds the first ones, and is a link on the server, so these need a path of their own.
foreach (['', '-{name}'] as $name) {
    Route::get('brand-mark/{kind}-{main}-{accent}'.$name.'.svg', [SiteController::class, 'mark'])->where(['kind' => 'icon|light|dark', 'main' => '[a-fA-F0-9]{6}', 'accent' => '[a-fA-F0-9]{6}', 'name' => '[a-f0-9]{8}']);
}
Route::get('admin', fn () => redirect(asset('app/admin.html')));

// geckox.net sends customers here (docs/online-tools.md there).
Route::get('login', [GeckoxController::class, 'login'])->middleware('throttle:30,1')->name('login');
Route::get('sso', [GeckoxController::class, 'sso'])->middleware('throttle:30,1');
