<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Shop extends Model
{
    protected $guarded = ['id'];

    protected $casts = ['settings' => 'array', 'access_until' => 'datetime', 'access_checked_at' => 'datetime', 'locked_until' => 'date:Y-m-d'];

    public const SETTINGS = [
        'round_to' => 100,            // paisa: 0, 100 or 500
        'receipt_width' => 80,        // mm: 58 or 80
        'receipt_lang' => 'bn',
        'receipt_footer' => '',
        'scale_prefix' => '21',       // first two digits of a label scale's barcode
        'scale_value' => 'weight',    // what the label holds: weight (gram) or price (taka)
        'expiry_days' => 30,
        'vat' => false,               // prices in the shop always include it
        'vat_bp' => 500,              // 5%; the owner sets what applies
        'vat_bin' => null,
        'points' => false,
        'point_per' => 10000,         // paisa of a bill for one point
        'point_value' => 100,         // paisa one point is worth
        'alert_discount_bp' => 1000,  // the owner hears of a bill with a larger discount
        'mute' => [],                 // kinds of notices the owner does not want
        'summary_hour' => 22,
    ];

    public function plan()
    {
        return $this->belongsTo(Plan::class);
    }

    public function users()
    {
        return $this->hasMany(User::class);
    }

    public function setting(string $key): mixed
    {
        return $this->settings[$key] ?? self::SETTINGS[$key] ?? null;
    }

    /** Full use until access_until, then only reading. Nothing is ever deleted or hidden. */
    public function writable(?\DateTimeInterface $at = null): bool
    {
        return $this->status !== 'suspended' && $this->access_until !== null && $this->access_until >= ($at ?? now());
    }
}
