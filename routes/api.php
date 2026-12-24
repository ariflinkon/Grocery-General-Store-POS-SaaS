<?php

use App\Http\Controllers\Admin\AdminController;
use App\Http\Controllers\Admin\MessagingController;
use App\Http\Controllers\PublicApi\SiteController;
use App\Http\Controllers\Shop\AiController;
use App\Http\Controllers\Shop\AuthController;
use App\Http\Controllers\Shop\DueController;
use App\Http\Controllers\Shop\ExportController;
use App\Http\Controllers\Shop\GrowthController;
use App\Http\Controllers\Shop\MessageController;
use App\Http\Controllers\Shop\MoneyController;
use App\Http\Controllers\Shop\NoticeController;
use App\Http\Controllers\Shop\ProductController;
use App\Http\Controllers\Shop\ReportController;
use App\Http\Controllers\Shop\SaleController;
use App\Http\Controllers\Shop\SettingsController;
use App\Http\Controllers\Shop\StockController;
use App\Http\Controllers\Shop\SupplyController;
use App\Http\Controllers\Shop\TeamController;
use App\Http\Middleware\AdminOnly;
use App\Http\Middleware\EnterShop;
use App\Services\Channels;
use Illuminate\Support\Facades\Route;

Route::get('branding', [SiteController::class, 'branding']);

Route::prefix('auth')->group(function () {
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:sign-in');
    Route::post('register', [AuthController::class, 'register'])->middleware('throttle:20,1,register');
    Route::post('handoff', [AuthController::class, 'handoff'])->middleware('throttle:60,1,handoff');
    Route::post('forgot', [AuthController::class, 'forgot'])->middleware('throttle:sign-in');
    Route::post('reset', [AuthController::class, 'reset'])->middleware('throttle:sign-in');
});

Route::middleware(['throttle:shop', EnterShop::class])->group(function () {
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

    Route::middleware('allow:customers')->group(function () {
        Route::get('customers/ages', [DueController::class, 'ages']);
        Route::get('customers/{id}', [DueController::class, 'customer'])->whereNumber('id');
        Route::get('customers/{id}/statement', [DueController::class, 'statement'])->whereNumber('id');
        Route::get('halkhatas', [DueController::class, 'halkhatas']);
        Route::get('halkhatas/{id}', [DueController::class, 'halkhata'])->whereNumber('id');
        Route::get('deposits', [DueController::class, 'deposits']);
    });
    Route::middleware('allow:customers,write')->group(function () {
        Route::post('customers', [DueController::class, 'save']);
        Route::post('customers/{id}/receive', [DueController::class, 'receive'])->whereNumber('id');
        Route::post('customers/{id}/lists', [DueController::class, 'saveList'])->whereNumber('id');
        Route::delete('customers/{id}/lists/{list}', [DueController::class, 'dropList'])->whereNumber(['id', 'list']);
        Route::post('customers/{id}/link', [DueController::class, 'link'])->whereNumber('id');
        Route::post('halkhatas/{id}/invited/{customer}', [DueController::class, 'invited'])->whereNumber(['id', 'customer']);
        Route::post('deposits', [DueController::class, 'deposit']);
    });
    Route::get('cheques', [DueController::class, 'cheques'])->middleware('allow:approve');
    Route::middleware('allow:approve,write')->group(function () {
        Route::post('customers/import', [DueController::class, 'import']);
        Route::post('halkhatas', [DueController::class, 'openHalkhata']);
        Route::post('deposits/items', [DueController::class, 'depositItem']);
        Route::post('cheques', [DueController::class, 'saveCheque']);
        Route::post('cheques/{id}', [DueController::class, 'settleCheque'])->whereNumber('id');
        Route::post('cash/transfer', [MoneyController::class, 'transfer']);
        Route::post('cash/adjust', [MoneyController::class, 'adjust']);
    });
    Route::get('cash/accounts/{account}', [MoneyController::class, 'account'])->whereIn('account', ['bkash', 'nagad', 'rocket', 'card', 'bank'])->middleware('allow:approve');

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
        Route::post('stock/transfer', [StockController::class, 'transfer']);
        Route::post('stock/audit', [StockController::class, 'audit']);
        Route::post('stock/{type}', [StockController::class, 'loss'])->whereIn('type', ['damage', 'shrink']);
    });
    Route::middleware('allow:purchase')->group(function () {
        Route::get('purchases', [SupplyController::class, 'purchases']);
        Route::get('purchases/{id}/photos/{photo}', [SupplyController::class, 'photo'])->whereNumber(['id', 'photo']);
        Route::get('suppliers', [SupplyController::class, 'suppliers']);
        Route::get('suppliers/{id}', [SupplyController::class, 'supplier'])->whereNumber('id');
        Route::get('claims', [SupplyController::class, 'claims']);
        Route::get('orders', [SupplyController::class, 'orders']);
    });
    Route::middleware('allow:purchase,write')->group(function () {
        Route::post('purchases', [SupplyController::class, 'purchase']);
        Route::post('purchases/{id}/photos', [SupplyController::class, 'addPhoto'])->whereNumber('id');
        Route::post('suppliers', [SupplyController::class, 'saveSupplier']);
        Route::post('suppliers/{id}/pay', [SupplyController::class, 'pay'])->whereNumber('id');
        Route::post('claims', [SupplyController::class, 'claim']);
        Route::post('claims/{id}', [SupplyController::class, 'settleClaim'])->whereNumber('id');
        Route::post('orders', [SupplyController::class, 'saveOrder']);
        Route::delete('orders/{id}', [SupplyController::class, 'cancelOrder'])->whereNumber('id');
    });

    Route::prefix('reports')->middleware('allow:reports')->group(function () {
        foreach (['days', 'months', 'products', 'sellers', 'vat'] as $kind) {
            Route::get($kind, [ReportController::class, $kind]);
        }
    });

    Route::get('offers', [GrowthController::class, 'offers'])->middleware('allow:approve');
    Route::middleware('allow:approve,write,offers')->group(function () {
        Route::post('offers', [GrowthController::class, 'saveOffer']);
        Route::post('offers/{id}/end', [GrowthController::class, 'endOffer'])->whereNumber('id');
    });
    Route::get('customers/{id}/points', [GrowthController::class, 'points'])->whereNumber('id')->middleware('allow:customers');
    Route::post('customers/{id}/member', [GrowthController::class, 'member'])->whereNumber('id')->middleware('allow:customers,write,loyalty');
    Route::post('customers/{id}/points', [GrowthController::class, 'adjustPoints'])->whereNumber('id')->middleware('allow:approve,write,loyalty');
    Route::get('deliveries', [GrowthController::class, 'deliveries'])->middleware('allow:sell');
    Route::post('deliveries/{id}', [GrowthController::class, 'moveDelivery'])->whereNumber('id')->middleware('allow:sell,write');

    Route::match(['get', 'post'], 'team/clock', [TeamController::class, 'clock']);
    Route::get('team', [TeamController::class, 'index'])->middleware('allow:approve');
    Route::post('team/days', [TeamController::class, 'mark'])->middleware('allow:approve,write,staff_pay');
    Route::get('team/{id}', [TeamController::class, 'worker'])->whereNumber('id')->middleware('allow:staff');
    Route::middleware('allow:staff,write,staff_pay')->group(function () {
        Route::post('team', [TeamController::class, 'save']);
        Route::post('team/{id}/pay', [TeamController::class, 'pay'])->whereNumber('id');
    });

    // Both answer 404 for as long as the administrator has not opened them (MessageController, AiController).
    Route::middleware('allow:approve')->group(function () {
        Route::get('messages', [MessageController::class, 'index']);
        Route::post('messages', [MessageController::class, 'send']);
        Route::put('messages/rules', [MessageController::class, 'rules'])->middleware('allow:settings');
    });
    Route::post('ai/ask', [AiController::class, 'ask'])->middleware(['allow:reports', 'throttle:10,1,ai']);
    Route::post('ai/paper', [AiController::class, 'paper'])->middleware(['allow:purchase', 'throttle:10,1,ai']);
    Route::get('export/{kind}', ExportController::class)->whereIn('kind', ExportController::KINDS)->middleware('allow:settings');

    Route::middleware('allow:settings')->group(function () {
        Route::get('notices', [NoticeController::class, 'index']);
        Route::post('notices/seen', [NoticeController::class, 'seen']);
        Route::post('notices/push', [NoticeController::class, 'push']);
        Route::get('audit', [NoticeController::class, 'audit']);
    });

    Route::middleware('allow:settings')->group(function () {
        Route::put('settings', [SettingsController::class, 'save']);
        Route::put('settings/lock', [SettingsController::class, 'lock']);
        Route::post('settings/{kind}', [SettingsController::class, 'picture'])->whereIn('kind', ['logo', 'bangla_qr']);
        Route::delete('settings/{kind}', [SettingsController::class, 'removePicture'])->whereIn('kind', ['logo', 'bangla_qr']);
        Route::get('subscription', [SettingsController::class, 'subscription']);
        Route::get('staff', [SettingsController::class, 'staff']);
        Route::post('staff', [SettingsController::class, 'saveStaff'])->middleware('allow:staff,write');
        Route::put('staff/{id}', [SettingsController::class, 'saveStaff'])->whereNumber('id')->middleware('allow:staff,write');
        Route::post('branches', [SettingsController::class, 'saveBranch'])->middleware('allow:settings,write');
        Route::put('devices/{id}', [SettingsController::class, 'device'])->whereNumber('id');
    });
});

Route::prefix('admin')->group(function () {
    Route::post('login', [AdminController::class, 'login'])->middleware('throttle:sign-in');
    Route::middleware(AdminOnly::class)->group(function () {
        Route::post('logout', [AdminController::class, 'logout']);
        Route::put('password', [AdminController::class, 'password'])->middleware('throttle:10,1');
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
        Route::get('messaging', [MessagingController::class, 'index']);
        Route::put('messaging/text', [MessagingController::class, 'text']);
        Route::put('messaging/limit', [MessagingController::class, 'limit']);
        Route::get('messaging/usage', [MessagingController::class, 'usage']);
        Route::whereIn('channel', Channels::AUTO)->group(function () {
            Route::put('messaging/{channel}', [MessagingController::class, 'save']);
            Route::post('messaging/{channel}/test', [MessagingController::class, 'test'])->middleware('throttle:10,1,provider-test');
            Route::delete('messaging/{channel}', [MessagingController::class, 'drop']);
        });
        Route::get('services', [MessagingController::class, 'services']);
        Route::put('services/ai', [MessagingController::class, 'saveAi']);
        Route::put('services/firebase', [MessagingController::class, 'saveFirebase']);
        Route::get('system', [AdminController::class, 'system']);
    });
});
