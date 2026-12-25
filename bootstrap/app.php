<?php

use App\Http\Controllers\PublicApi\GeckoxController;
use App\Http\Middleware\Allow;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        apiPrefix: 'api/v1',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function () {
            // Signed calls from geckox.net. The signature stands in for a session, so no cookies and no CSRF token.
            Route::middleware('throttle:300,1')->prefix('site')->group(function () {
                Route::post('setup', [GeckoxController::class, 'setup']);
                Route::post('setup/save', [GeckoxController::class, 'saveSetup']);
                Route::post('access-changed', [GeckoxController::class, 'accessChanged']);
                Route::post('sign-out', [GeckoxController::class, 'signOut']);
                Route::post('face', [GeckoxController::class, 'face']);
                Route::post('admin/branding', [GeckoxController::class, 'look']);
                Route::post('admin/branding/save', [GeckoxController::class, 'saveLook']);
                Route::post('admin/branding/back', [GeckoxController::class, 'lookBack']);
            });
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias(['allow' => Allow::class]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*', 'site/*') || $request->expectsJson(),
        );
    })->create();
