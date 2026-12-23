<?php

use App\Http\Controllers\Admin\AdminController;
use App\Http\Controllers\PublicApi\SiteController;
use App\Http\Controllers\Shop\AuthController;
use App\Http\Controllers\Shop\MoneyController;
use App\Http\Controllers\Shop\ProductController;
use App\Http\Controllers\Shop\SaleController;
use App\Http\Controllers\Shop\SettingsController;
use App\Http\Controllers\Shop\StockController;
use App\Http\Middleware\AdminOnly;
use App\Http\Middleware\EnterShop;
use Illuminate\Support\Facades\Route;

Route::get('branding', [SiteController::class, 'branding']);

Route::prefix('auth')->group(function () {
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:8,1,login');
    Route::post('register', [AuthController::class, 'register'])->middleware('throttle:5,1,register');
    Route::post('handoff', [AuthController::class, 'handoff'])->middleware('throttle:10,1,handoff');
    Route::post('forgot', [AuthController::class, 'forgot'])->middleware('throttle:5,1,forgot');
    Route::post('reset', [AuthController::class, 'reset'])->middleware('throttle:8,1,reset');
});

Route::middleware([EnterShop::class, 'throttle:600,1'])->group(function () {
    Route::get('me', [AuthController::class, 'me']);
    Route::post('auth/logout', [AuthController::class, 'logout']);
    Route::get('dashboard', [MoneyController::class, 'dashboard']);
    Route::get('catalog', [ProductController::class, 'catalog']);

    // Bills. No "write" here: a bill made before the package ended may still arrive (Sales::checkAccess).
    Route::post('sales/sync', [SaleController::class, 'sync'])->middleware('allow:sell');
    Route::middleware('allow:sell')->group(function () {
        Route::get('sales', [SaleController::class, 'index']);
        Route::get('sales/{id}', [SaleController::class, 'show'])->whereNumber('id');
        Route::post('shared', [SaleController::class, 'shared']);
    });
    Route::post('sales/{id}/return', [SaleController::class, 'takeBack'])->whereNumber('id')->middleware('allow:return,write');
    Route::post('sales/{id}/void', [SaleController::class, 'void'])->whereNumber('id')->middleware('allow:void,write');
    Route::post('sales/{id}/link', [SaleController::class, 'link'])->whereNumber('id')->middleware('allow:approve,write');

    Route::get('customers/{id}', [MoneyController::class, 'customer'])->whereNumber('id')->middleware('allow:customers');
    Route::post('customers', [MoneyController::class, 'saveCustomer'])->middleware('allow:customers,write');
    Route::post('customers/{id}/receive', [MoneyController::class, 'receive'])->whereNumber('id')->middleware('allow:customers,write');

    Route::get('cash', [MoneyController::class, 'cash'])->middleware('allow:cash');
    Route::middleware('allow:cash,write')->group(function () {
        Route::post('cash/open', [MoneyController::class, 'openCash']);
        Route::post('cash/entries', [MoneyController::class, 'cashEntry']);
        Route::post('cash/close', [MoneyController::class, 'closeCash']);
    });

    Route::middleware('allow:products,write')->group(function () {
        Route::post('products', [ProductController::class, 'store']);
        Route::put('products/{id}', [ProductController::class, 'update'])->whereNumber('id');
        Route::post('products/prices', [ProductController::class, 'prices']);
        Route::post('products/ready', [ProductController::class, 'addReady']);
    });
    Route::get('products/ready', [ProductController::class, 'ready'])->middleware('allow:products');
    Route::get('products/{id}/batches', [ProductController::class, 'batches'])->whereNumber('id')->middleware('allow:cost');

    Route::get('stock/alerts', [StockController::class, 'alerts'])->middleware('allow:stock');
    Route::get('stock/documents', [StockController::class, 'documents'])->middleware('allow:stock');
    Route::middleware('allow:stock,write')->group(function () {
        Route::post('stock/repack', [StockController::class, 'repack']);
        Route::post('stock/audit', [StockController::class, 'audit']);
        Route::post('stock/{type}', [StockController::class, 'loss'])->whereIn('type', ['damage', 'shrink']);
    });
    Route::get('purchases', [StockController::class, 'purchases'])->middleware('allow:purchase');
    Route::get('suppliers', [StockController::class, 'suppliers'])->middleware('allow:purchase');
    Route::post('purchases', [StockController::class, 'purchase'])->middleware('allow:purchase,write');

    Route::get('reports/days', [MoneyController::class, 'report'])->middleware('allow:reports');

    Route::middleware('allow:settings')->group(function () {
        Route::put('settings', [SettingsController::class, 'save']);
        Route::post('settings/{kind}', [SettingsController::class, 'picture'])->whereIn('kind', ['logo', 'bangla_qr']);
        Route::delete('settings/{kind}', [SettingsController::class, 'removePicture'])->whereIn('kind', ['logo', 'bangla_qr']);
        Route::get('subscription', [SettingsController::class, 'subscription']);
        Route::get('staff', [SettingsController::class, 'staff']);
        Route::post('staff', [SettingsController::class, 'saveStaff'])->middleware('allow:staff,write');
        Route::put('staff/{id}', [SettingsController::class, 'saveStaff'])->whereNumber('id')->middleware('allow:staff,write');
        Route::put('devices/{id}', [SettingsController::class, 'device'])->whereNumber('id');
    });
});

Route::prefix('admin')->group(function () {
    Route::post('login', [AdminController::class, 'login'])->middleware('throttle:5,1,admin-login');
    Route::middleware(AdminOnly::class)->group(function () {
        Route::post('logout', [AdminController::class, 'logout']);
        Route::get('branding', [AdminController::class, 'branding']);
        Route::post('branding', [AdminController::class, 'saveBranding']);
        Route::post('branding/revert', [AdminController::class, 'revertBranding']);
        Route::get('channels', [AdminController::class, 'channels']);
        Route::post('channels', [AdminController::class, 'setChannel']);
        Route::get('plans', [AdminController::class, 'plans']);
        Route::post('plans', [AdminController::class, 'savePlan']);
        Route::put('plans/{id}', [AdminController::class, 'savePlan'])->whereNumber('id');
        Route::get('shops', [AdminController::class, 'shops']);
        Route::put('shops/{id}', [AdminController::class, 'saveShop'])->whereNumber('id');
        Route::get('system', [AdminController::class, 'system']);
    });
});
