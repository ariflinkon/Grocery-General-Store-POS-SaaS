<?php

namespace App\Services;

use App\Domain\DomainError;
use enshrined\svgSanitize\Sanitizer;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/** Pictures people upload. Nothing is stored as it came: SVG is cleaned and re-checked, everything else is drawn again as PNG. */
class Uploads
{
    private const MAX_SIDE = 1200;

    public function store(UploadedFile $file, string $folder, bool $allowSvg = false): string
    {
        $raw = (string) file_get_contents($file->getRealPath());
        [$body, $ext] = $allowSvg && preg_match('/<svg[\s>]/i', substr($raw, 0, 4000)) === 1 ? [$this->svg($raw), 'svg'] : [$this->png($raw), 'png'];
        $path = trim($folder, '/').'/'.Str::lower(Str::random(32)).'.'.$ext;
        Storage::disk('uploads')->put($path, $body);

        return $path;
    }

    public function svg(string $raw): string
    {
        $cleaner = new Sanitizer;
        $cleaner->removeRemoteReferences(true);
        $cleaner->removeXMLTag(true);
        $clean = $cleaner->sanitize($raw);
        if (! is_string($clean) || trim($clean) === '' || preg_match('/<script|\son\w+\s*=|javascript:|<foreignObject/i', $clean) === 1) {
            throw new DomainError('svg_unsafe', 'এই SVG ফাইলটি নেওয়া গেল না। PNG দিয়ে চেষ্টা করুন।', 'This SVG file was not accepted. Try a PNG.');
        }

        return $clean;
    }

    private function png(string $raw): string
    {
        $size = @getimagesizefromstring($raw);
        $image = $size !== false && $size[0] * $size[1] <= 40_000_000 ? @imagecreatefromstring($raw) : false;
        if ($image === false) {
            throw new DomainError('image_unreadable', 'ছবিটি পড়া গেল না। PNG বা JPG দিন।', 'The picture could not be read. Use PNG or JPG.');
        }
        $scale = min(1, self::MAX_SIDE / max($size[0], $size[1]));
        [$w, $h] = [max(1, (int) round($size[0] * $scale)), max(1, (int) round($size[1] * $scale))];
        $out = imagecreatetruecolor($w, $h);
        imagealphablending($out, false);
        imagesavealpha($out, true);
        imagecopyresampled($out, $image, 0, 0, 0, 0, $w, $h, $size[0], $size[1]);
        ob_start();
        imagepng($out);

        return (string) ob_get_clean();
    }
}
