<?php

namespace App\Mail;

use App\Services\Brand;
use Illuminate\Mail\Mailable;

/** One layout for every e-mail, with the name, icon and colour of Branding. */
class PlainMail extends Mailable
{
    public function __construct(public string $heading, public string $body) {}

    public function build(): self
    {
        $brand = app(Brand::class)->current();

        return $this->from(config('mail.from.address'), $brand['name_bn'])->subject($this->heading)
            ->view('mail.plain', ['brand' => $brand, 'tokens' => Brand::tokens()]);
    }
}
