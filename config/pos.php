<?php

return [
    // This product in the channel table and on GeckoX. The code must match products.license_product_code there.
    'product_code' => env('GECKOX_PRODUCT_CODE', 'geckox-grocery'),

    // geckox.net as described in its docs/online-tools.md. Without the secret this connection is off.
    'geckox' => [
        'url' => rtrim((string) env('GECKOX_URL', 'https://geckox.net'), '/'),
        'secret' => env('GECKOX_TOOL_SECRET'),
    ],

    // Trial for a shop that registers here and not on geckox.net.
    'open_registration' => (bool) env('POS_OPEN_REGISTRATION', true),

    // Written on the privacy page, where people ask for their data or its removal.
    'support_email' => env('POS_SUPPORT_EMAIL'),

    // Starting look, until Branding in the admin says otherwise. Colours come from resources/shared/design-tokens.json.
    'brand' => ['name_bn' => 'মুদি ও জেনারেল স্টোর POS', 'name_en' => 'Grocery & General Store POS'],
];
