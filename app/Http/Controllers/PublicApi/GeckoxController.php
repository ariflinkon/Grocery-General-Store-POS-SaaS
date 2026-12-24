<?php

namespace App\Http\Controllers\PublicApi;

use App\Http\Controllers\Controller;
use App\Models\Shop;
use App\Models\User;
use App\Services\Brand;
use App\Services\Geckox;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/** Both halves of the contract with geckox.net: a customer coming in, and the signed calls it makes to us. */
class GeckoxController extends Controller
{
    public function __construct(private Geckox $geckox) {}

    // ------------------------------------------------------------------ a customer comes in

    public function login(Request $request)
    {
        abort_unless($this->geckox->ready(), 404);
        $state = Str::random(40);
        $request->session()->put('geckox_state', $state);

        return redirect()->away($this->geckox->signInUrl($state));
    }

    public function sso(Request $request)
    {
        abort_unless($this->geckox->ready(), 404);
        $state = (string) $request->session()->pull('geckox_state');
        if ($state === '' || ! hash_equals($state, (string) $request->query('state'))) {
            return redirect($this->app('login?problem=state'));
        }
        try {
            $answer = $this->geckox->call('session', ['code' => (string) $request->query('code')]);
        } catch (Throwable $e) {
            Log::warning('A GeckoX sign-in failed: '.$e::class);

            return redirect($this->app('login?problem=silent'));
        }
        $user = User::query()->where('geckox_user_id', $answer['user']['id'])->first();
        if ($user === null) {
            return redirect()->away($this->geckox->startUrl());   // no shop yet: the first setup is on geckox.net
        }
        if ($user->role === 'owner' && $user->shop->geckox_user_id === (int) $answer['user']['id']) {
            $this->geckox->apply($user->shop, $answer['access'] ?? null);
        }
        $code = Str::random(48);
        Cache::put('handoff:'.hash('sha256', $code), $user->id, 60);

        return redirect($this->app('enter/'.$code))->withHeaders(['Cache-Control' => 'no-store', 'Referrer-Policy' => 'no-referrer']);
    }

    private function app(string $page): string
    {
        return asset('app/index.html').'#/'.$page;
    }

    // ------------------------------------------------------------------ geckox.net calls us

    public function setup(Request $request)
    {
        abort_unless($this->geckox->verify($request), 401);
        $ready = User::query()->where('geckox_user_id', (int) $request->json('user.id'))->exists();

        return $ready ? ['ready' => true] : ['ready' => false, 'member' => false, 'fields' => []];   // the shop's name is all we need
    }

    public function saveSetup(Request $request)
    {
        abort_unless($this->geckox->verify($request), 401);
        $name = trim((string) $request->json('answers.company'));
        if ($name === '') {
            return response()->json(['errors' => ['answers.company' => [$request->json('locale') === 'en' ? 'Write the name of the shop.' : 'দোকানের নাম লিখুন।']]], 422);
        }
        $this->geckox->openShop((array) $request->json('user'), $request->json('access'), mb_substr($name, 0, 160));

        return ['ok' => true];
    }

    public function accessChanged(Request $request)
    {
        abort_unless($this->geckox->verify($request), 401);
        Shop::query()->where('geckox_user_id', (int) $request->json('user'))->update(['access_checked_at' => null]);

        return ['ok' => true];
    }

    /** "Sign out other devices" on geckox.net. Bills that wait on a phone stay there and go up after the next sign-in. */
    public function signOut(Request $request)
    {
        abort_unless($this->geckox->verify($request), 401);
        User::query()->where('geckox_user_id', (int) $request->json('user'))->first()?->tokens()->delete();

        return ['ok' => true];
    }

    /** Our name, logo and colours, for the sign-in, the first setup and the mails on geckox.net. */
    public function face(Request $request, Brand $brand)
    {
        abort_unless($this->geckox->verify($request), 401);

        return $brand->face();
    }
}
