<?php

namespace Database\Seeders;

use App\Models\ChannelProduct;
use App\Models\ChannelSwitch;
use App\Models\Plan;
use App\Services\Channels;
use Illuminate\Database\Seeder;

/** What a new installation needs. Safe to run again: it adds what is missing and keeps every change made in the admin. */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $off = array_fill_keys(Channels::AUTO, ['allowed' => false, 'quota' => 0]);
        // The codes are those of the licence panel. Prices are empty on purpose: a package is on the price list once the owner has priced it.
        $plans = [
            ['starter', 'ছোট দোকান', 'Small shop', 10, 0, ['users' => 3, 'products' => 2000, 'branches' => 1], ['wholesale' => false, 'repacking' => false, 'stock_audit' => false, 'barcode_labels' => true, 'offers' => false, 'loyalty' => false, 'delivery' => false, 'staff_pay' => false, 'branches' => false]],
            ['business', 'জেনারেল স্টোর', 'General store', 20, 0, ['users' => 15, 'products' => null, 'branches' => 1], ['wholesale' => true, 'repacking' => true, 'stock_audit' => true, 'barcode_labels' => true, 'offers' => true, 'loyalty' => true, 'delivery' => true, 'staff_pay' => true, 'branches' => false]],
            ['enterprise', 'মিনি সুপারশপ', 'Mini super shop', 30, 14, ['users' => 50, 'products' => null, 'branches' => 5], ['wholesale' => true, 'repacking' => true, 'stock_audit' => true, 'barcode_labels' => true, 'offers' => true, 'loyalty' => true, 'delivery' => true, 'staff_pay' => true, 'branches' => true]],
        ];
        foreach ($plans as [$code, $bn, $en, $sort, $trial, $limits, $features]) {
            Plan::query()->firstOrCreate(['code' => $code], ['name_bn' => $bn, 'name_en' => $en, 'sort' => $sort, 'trial_days' => $trial, 'limits' => $limits, 'features' => $features, 'channels' => $off]);
        }
        ChannelProduct::query()->firstOrCreate(['code' => config('pos.product_code')], ['name_bn' => config('pos.brand.name_bn'), 'name_en' => config('pos.brand.name_en')]);
        foreach ([Channels::MASTER, config('pos.product_code')] as $product) {
            foreach (Channels::ALL as $channel) {
                ChannelSwitch::query()->firstOrCreate(['product_code' => $product, 'channel' => $channel], ['enabled' => $channel === Channels::SHARE]);
            }
        }
    }
}
