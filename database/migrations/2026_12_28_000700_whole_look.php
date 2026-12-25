<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Titles, typefaces and the pictures that came later: see App\Services\Brand::MORE. */
    public function up(): void
    {
        Schema::table('brandings', fn (Blueprint $t) => $t->json('more')->nullable());
    }

    public function down(): void
    {
        Schema::table('brandings', fn (Blueprint $t) => $t->dropColumn('more'));
    }
};
