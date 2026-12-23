<?php

namespace App\Http\Controllers\Shop;

use App\Domain\Reports;
use App\Http\Controllers\Controller;
use App\Services\Ai;
use App\Services\Uploads;
use Illuminate\Http\Request;

/** While the module is off these addresses do not exist. */
class AiController extends Controller
{
    public function __construct(private Ai $ai) {}

    public function ask(Request $request, Reports $reports)
    {
        abort_unless($this->ai->on(), 404);

        return ['answer' => $this->ai->ask($request->validate(['question' => 'required|string|min:3|max:500'])['question'], $reports)];
    }

    public function paper(Request $request, Uploads $uploads)
    {
        abort_unless($this->ai->on(), 404);
        $request->validate(['photo' => 'required|file|max:12288']);

        return ['paper' => $this->ai->readPaper($uploads->jpeg($request->file('photo')))];
    }
}
