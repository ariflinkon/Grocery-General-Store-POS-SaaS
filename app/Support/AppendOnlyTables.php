<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Throwable;

/** The database itself refuses to change or delete a ledger row. Hosts that forbid triggers still have the check in the AppendOnly models. */
final class AppendOnlyTables
{
    /** Only for putting a backup back: lifts the guard, does the work and guards the same tables again. */
    public static function lifted(callable $do): mixed
    {
        $names = DB::getDriverName() === 'sqlite' ? array_column(DB::select("select name from sqlite_master where type = 'trigger'"), 'name') : array_column(DB::select('show triggers'), 'Trigger');
        $ours = array_values(array_filter($names, fn (string $n) => preg_match('/^\w+_no_(update|delete)$/', $n) === 1));
        foreach ($ours as $name) {
            DB::unprepared("DROP TRIGGER $name");
        }
        try {
            return $do();
        } finally {
            self::guard(array_values(array_unique(array_map(fn (string $n) => preg_replace('/_no_(update|delete)$/', '', $n), $ours))));
        }
    }

    /** @param  list<string>  $tables */
    public static function guard(array $tables): void
    {
        $driver = DB::getDriverName();
        foreach ($tables as $table) {
            foreach (['UPDATE', 'DELETE'] as $event) {
                $name = "{$table}_no_".strtolower($event);
                $sql = match ($driver) {
                    'sqlite' => "CREATE TRIGGER $name BEFORE $event ON $table BEGIN SELECT RAISE(ABORT, '$table is append-only'); END",
                    'mysql', 'mariadb' => "CREATE TRIGGER $name BEFORE $event ON $table FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '$table is append-only'",
                    default => null,
                };
                try {
                    $sql && DB::unprepared($sql);
                } catch (Throwable $e) {
                    logger()->warning("No trigger on $table: ".$e->getMessage());
                }
            }
        }
    }
}
