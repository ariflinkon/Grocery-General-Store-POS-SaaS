<?php

namespace Tests\Unit;

use App\Domain\Calc;
use PHPUnit\Framework\TestCase;

/** The same file is run by client/src/domain/calc.test.ts, so both sides do the same sums. */
class CalcTest extends TestCase
{
    public function test_shared_vectors(): void
    {
        $v = json_decode(file_get_contents(__DIR__.'/../../resources/shared/calc-vectors.json'), true);
        foreach ($v['lineTotal'] as $c) {
            $this->assertSame($c['expect'], Calc::lineTotal($c['qty'], $c['price'], $c['factor']), $c['name']);
        }
        foreach ($v['qtyForAmount'] as $c) {
            $this->assertSame($c['expect'], Calc::qtyForAmount($c['amount'], $c['price'], $c['factor']), $c['name']);
        }
        foreach ($v['bill'] as $c) {
            $bill = Calc::bill($c['lines'], $c['discount'], $c['roundTo']);
            $this->assertSame($c['expect'], ['subtotal' => $bill['subtotal'], 'rounding' => $bill['rounding'], 'total' => $bill['total'], 'nets' => array_column($bill['lines'], 'net')], $c['name']);
            $this->assertSame($bill['total'], array_sum(array_column($bill['lines'], 'net')), $c['name']);
        }
        foreach ($v['refund'] as $c) {
            $before = 0;
            foreach ($c['steps'] as $i => $qty) {
                $this->assertSame($c['expect'][$i], Calc::refund($c['net'], $c['qty'], $before, $qty), $c['name']);
                $before += $qty;
            }
        }
    }
}
