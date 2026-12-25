<?php

namespace App\Http\Controllers\PublicApi;

use App\Domain\DomainError;
use App\Http\Controllers\Controller;
use App\Models\Shop;
use App\Models\User;
use App\Services\Brand;
use App\Services\Geckox;
use App\Services\Look;
use App\Services\Uploads;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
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

    // ------------------------------------------------------------------ the Branding page of its admin

    public function look(Request $request, Brand $brand)
    {
        abort_unless($this->geckox->verify($request), 401);

        return $brand->page();
    }

    /** Refusals are in English: that admin is. */
    public function saveLook(Request $request, Brand $brand, Uploads $uploads)
    {
        abort_unless($this->geckox->verify($request), 401);
        $colour = ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/D'];
        $data = $request->validate(['name' => 'required|string|max:60', 'name_en' => 'required|string|max:60', 'title' => 'nullable|string|max:80', 'title_en' => 'nullable|string|max:80', 'main' => $colour, 'accent' => $colour,
            'font' => ['nullable', Rule::in(array_keys(Look::FONTS['font']))], 'font_en' => ['nullable', Rule::in(array_keys(Look::FONTS['font_en']))], 'pictures' => 'array:light,dark,icon,favicon,mail,app', 'pictures.*' => 'nullable|string|max:2900000']);
        $new = array_filter(['name_bn' => trim($data['name']), 'name_en' => trim($data['name_en']), 'primary' => $data['main'] ?? null, 'accent' => $data['accent'] ?? null, 'font' => $data['font'] ?? null, 'font_en' => $data['font_en'] ?? null]);
        foreach (['title' => 'title_bn', 'title_en' => 'title_en'] as $sent => $key) {
            array_key_exists($sent, $data) && $new[$key] = trim((string) $data[$sent]) ?: null;
        }
        try {
            foreach ($data['pictures'] ?? [] as $which => $file) {
                $new[in_array($which, ['light', 'dark'], true) ? "logo_$which" : $which] = $file === null ? null : $uploads->keep((string) base64_decode($file, true), 'brand', ! in_array($which, ['mail', 'app'], true));
            }
            $brand->change($new, null);
        } catch (DomainError $e) {
            return response()->json(['message' => $e->en], 422);
        }
        Audit::log('branding.save', 'geckox.net');

        return $brand->page();
    }

    public function lookBack(Request $request, Brand $brand)
    {
        abort_unless($this->geckox->verify($request), 401);
        if (! $brand->back()) {
            return response()->json(['message' => 'There is no look before this one.'], 422);
        }
        Audit::log('branding.revert', 'geckox.net');

        return $brand->page();
    }
}
