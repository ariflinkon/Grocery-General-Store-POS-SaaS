<!doctype html>
<html lang="bn">
<body style="margin:0;background:{{ $tokens['color']['bg'] }};color:{{ $tokens['color']['ink'] }};font-family:'Anek Bangla','Noto Sans Bengali',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:{{ $tokens['color']['surface'] }};border:1px solid {{ $tokens['color']['line'] }}" cellpadding="0" cellspacing="0">
@if($brand['mail'])<tr><td style="padding:16px 24px"><img src="{{ $brand['mail'] }}" alt="{{ $brand['name_bn'] }}" height="40" style="display:block;height:40px;max-width:240px"></td></tr>@endif
<tr><td style="padding:16px 24px;background:{{ $brand['primary'] }};border-bottom:4px solid {{ $brand['accent'] }};color:{{ App\Services\Brand::lettersOn($brand['primary']) }};font-size:18px;font-weight:600">{{ $brand['name_bn'] }}</td></tr>
<tr><td style="padding:24px;font-size:16px;line-height:1.6"><p style="margin:0 0 12px;font-size:20px;font-weight:600">{{ $heading }}</p>{!! nl2br(e($body)) !!}</td></tr>
</table></td></tr></table>
</body>
</html>
