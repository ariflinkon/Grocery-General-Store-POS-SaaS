@php($c = $tokens['color'])
<!doctype html>
<html lang="{{ $show->t('bn', 'en') }}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>@yield('title')</title>
@yield('meta')
<link rel="icon" href="{{ $brand['favicon'] }}">
<style>
@font-face{font-family:'Anek Bangla';src:url({{ asset('fonts/anek-bangla-bengali-wght-normal.woff2') }}) format('woff2');font-weight:100 800;font-display:swap;unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1}
@font-face{font-family:'Anek Bangla';src:url({{ asset('fonts/anek-bangla-latin-wght-normal.woff2') }}) format('woff2');font-weight:100 800;font-display:swap;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-200B,U+200E-206F,U+20AC,U+2122,U+2212}
@foreach($brand['letters'] as $f)@font-face{font-family:'{{ $f['family'] }}';src:url({{ $f['url'] }}) format('woff2');font-weight:100 900;font-display:swap;unicode-range:{{ $f['range'] }}}
@endforeach
:root{@foreach($c as $name => $value)--{{ $name }}:{{ $value }};@endforeach --primary:{{ $brand['primary'] }};--accent:{{ $brand['accent'] }};--on-primary:{{ $on($brand['primary']) }};--on-accent:{{ $on($brand['accent']) }};--r:{{ $tokens['radius']['control'] }}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:400 18px/1.55 @foreach($brand['letters'] as $f)'{{ $f['family'] }}',@endforeach'Anek Bangla','Noto Sans Bengali',sans-serif;font-variant-numeric:tabular-nums}
h1,h2,h3,p{margin:0}a{color:var(--primary)}:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.soft{color:var(--ink-soft)}.n{text-align:right;white-space:nowrap}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:8px 22px;border-radius:var(--r);border:1px solid var(--line-strong);background:var(--surface);color:var(--ink);font-weight:650;text-decoration:none}
.btn.main{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
</style>
@yield('style')
</head>
<body>@yield('body')</body>
</html>
