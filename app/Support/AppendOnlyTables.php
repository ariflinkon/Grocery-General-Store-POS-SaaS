<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Throwable;

/** The database itself refuses to change or delete a ledger row. Hosts that forbid triggers still have the check in the AppendOnly models. */
final class AppendOnlyTables
{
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
