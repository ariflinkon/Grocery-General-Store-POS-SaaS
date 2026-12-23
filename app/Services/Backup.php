<?php

namespace App\Services;

use App\Support\AppendOnlyTables;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * The whole database as one packed file a day. Written in PHP because shared hosting often forbids mysqldump. Each line is one
 * JSON value: first the head, then for each table its name and its rows.
 */
class Backup
{
    private const SKIP = ['cache', 'cache_locks', 'sessions', 'jobs', 'job_batches', 'failed_jobs'];

    private const KEEP = 14;

    public function __construct(private ?string $folder = null)
    {
        $this->folder ??= storage_path('app/backups');
    }

    /** @return array{file: string, rows: int} */
    public function make(): array
    {
        is_dir($this->folder) || mkdir($this->folder, 0700, true);
        $file = $this->folder.'/'.now('Asia/Dhaka')->format('Y-m-d-His').'.jsonl.gz';
        $out = gzopen($file.'.part', 'wb6') ?: throw new RuntimeException('The backup file cannot be written.');
        $write = function (mixed $line) use ($out) {
            $text = json_encode($line, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n";
            gzwrite($out, $text) === strlen($text) || throw new RuntimeException('The disk is full.');
        };
        $rows = 0;
        // MySQL's normal isolation shows one moment for all tables: what is sold meanwhile is in the next backup.
        DB::transaction(function () use ($write, &$rows) {
            $write(['backup' => 1, 'at' => now()->toIso8601String(), 'migrations' => DB::table('migrations')->orderBy('id')->pluck('migration')]);
            foreach ($this->tables() as $table) {
                $write(['table' => $table, 'columns' => $columns = Schema::getColumnListing($table)]);
                foreach (DB::table($table)->select($columns)->orderBy($columns[0])->cursor() as $row) {
                    $write(array_values((array) $row));
                    $rows++;
                }
            }
            $write(['end' => $rows]);
        });
        gzclose($out);
        rename($file.'.part', $file);
        foreach (array_slice(array_reverse(glob($this->folder.'/*.jsonl.gz')), self::KEEP) as $old) {
            unlink($old);
        }

        return ['file' => $file, 'rows' => $rows];
    }

    /** @return array{at: string, rows: int}|null the newest one */
    public function last(): ?array
    {
        $files = glob($this->folder.'/*.jsonl.gz') ?: [];

        return $files === [] ? null : ['at' => date('c', filemtime(end($files))), 'size' => filesize(end($files)), 'count' => count($files)];
    }

    /** Puts everything back as it was. The file is read to its end first, so a cut-off one changes nothing. */
    public function restore(string $file): int
    {
        $expected = null;
        foreach ($this->lines($file) as $n => $line) {
            $n === 0 && ($line['backup'] ?? null) !== 1 && throw new RuntimeException('This is not a backup of this app.');
            $n === 0 && $line['migrations'] !== DB::table('migrations')->orderBy('id')->pluck('migration')->all() && throw new RuntimeException('The backup is from another version. Install that version first, restore, then update.');
            $expected = $line['end'] ?? null;
        }
        $expected ?? throw new RuntimeException('The file is not complete.');
        $rows = 0;
        $work = function () use ($file, $expected, &$rows) {
            DB::transaction(function () use ($file, $expected, &$rows) {
                foreach ($this->tables() as $table) {
                    DB::table($table)->delete();
                }
                [$table, $columns, $hold] = [null, [], []];
                $flush = function () use (&$table, &$hold, &$rows) {
                    $hold !== [] && DB::table($table)->insert($hold);
                    $rows += count($hold);
                    $hold = [];
                };
                foreach ($this->lines($file) as $line) {
                    if (isset($line['table'])) {
                        $flush();
                        [$table, $columns] = [$line['table'], $line['columns']];
                    } elseif (array_is_list($line)) {
                        $hold[] = array_combine($columns, $line);
                        count($hold) * count($columns) > 800 && $flush();
                    }
                }
                $flush();
                $rows === $expected || throw new RuntimeException("Restored $rows rows, but the backup has $expected.");   // and all is as before
            });
        };
        AppendOnlyTables::lifted(fn () => Schema::withoutForeignKeyConstraints($work));

        return $rows;
    }

    /** @return iterable<int, array> */
    private function lines(string $file): iterable
    {
        $in = @gzopen($file, 'rb') ?: throw new RuntimeException('The file cannot be read.');
        while (($line = gzgets($in)) !== false) {
            yield json_decode($line, true, flags: JSON_THROW_ON_ERROR);
        }
        gzclose($in);
    }

    /** @return list<string> */
    private function tables(): array
    {
        return array_values(array_diff(array_column(Schema::getTables(Schema::getCurrentSchemaName()), 'name'), self::SKIP, ['migrations', 'sqlite_sequence']));
    }
}
