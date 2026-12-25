<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

namespace mod_vrmakerspace\local;

/**
 * The mesh part of a saved version: the only place where the server reads it.
 *
 * A snapshot (session_manager::validate_snapshot() describes the file) ends with its mesh, a JSON document that is
 * usually compressed: {"v": points, "f": faces, "s": selections} and, with a molecule, "q". It can be long, and it comes
 * from a browser, so it is never decoded as a whole: it is unpacked in small pieces and gone through row by row, in
 * exactly the form the studio writes (js/engine/polymesh.js, serializeDoc(), the same in every release). The memory this
 * takes does not grow with the file. The limits are the studio's own; anything else in the file makes it unreadable, in
 * the studio as well.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
final class mesh_section {
    /** @var int The most bytes unpacked (polymesh.js MAX_DOC_BYTES). */
    public const MAX_BYTES = 67108864;

    /** @var int The most points, and the most faces (polymesh.js MAX_VERTS and MAX_FACES). */
    public const MAX_ELEMENTS = 20000;

    /** @var int The most people with a selection (polymesh.js MAX_DOC_AUTHORS). */
    public const MAX_AUTHORS = 4096;

    /**
     * @var int The most selected ids of all people together in a version that is saved (polymesh.js MAX_DOC_SELECTED): every
     * edge of the largest mesh of quads, selected by 50 people.
     */
    public const MAX_SELECTED = 4000000;

    /** @var int The most bytes of a molecule: 120 atoms and their bonds take far less. */
    private const MAX_MOLECULE_BYTES = 100000;

    /** @var int The most bytes of selected ids collected for an export; more are counted only. */
    private const MAX_COLLECTED_BYTES = 2097152;

    /** @var int Bytes unpacked at a time; a piece grows to about a thousand times this at most. */
    private const PIECE = 4096;

    /** @var int Room for the longest row but a selection: a face of 64 corners. */
    private const ROW_BYTES = 2048;

    /** @var string A row of a point: its id and x, y, z. */
    private const POINT = '\[\d{1,16}(?:,-?\d{1,20}(?:\.\d{1,20})?(?:[eE][+-]?\d{1,3})?){3}\]';

    /** @var string A row of a face: its id and its 3 to 64 corners. */
    private const FACE = '\[\d{1,16},\[\d{1,16}(?:,\d{1,16}){2,63}\]\]';

    /** @var string A mesh with nothing in it. */
    private const EMPTY_MESH = '{"v":[],"f":[],"s":[]}';

    /** @var \Generator The pieces still to come. */
    private \Generator $source;

    /** @var string The text at hand. */
    private string $text = '';

    /** @var int Where in it the reading stands. */
    private int $at = 0;

    /** @var \DeflateContext|null Compresses what is written, null when it is not to be compressed. */
    private ?\DeflateContext $deflate = null;

    /** @var bool Whether a new text is written. */
    private bool $writing = false;

    /** @var string What has been written, not yet compressed. */
    private string $pending = '';

    /** @var string What has been written. */
    private string $written = '';

    /** @var string[] The authors of the selections found. */
    private array $authors = [];

    /** @var int How many ids the selections found have together. */
    private int $selected = 0;

    /** @var bool Whether the map changed an author. */
    private bool $changed = false;

    /** @var array The selections of the authors asked for. */
    private array $selections = [];

    /** @var array|null The molecule. */
    private ?array $molecule = null;

    /**
     * Only parse() makes one.
     *
     * @param \Generator $source the pieces of the text
     */
    private function __construct(\Generator $source) {
        $this->source = $source;
    }

    /**
     * The molecule of a snapshot, as from_document() of molecule takes it.
     *
     * @param string $data the snapshot
     * @return array|null [] without a molecule, else ['q' => the decoded molecule]; null when there is no mesh part or it
     *     cannot be read
     */
    public static function molecule_document(string $data): ?array {
        $result = self::parse($data);
        if (!$result) {
            return null;
        }
        return $result->molecule === null ? [] : ['q' => $result->molecule];
    }

    /**
     * The authors of the selections in a snapshot.
     *
     * @param string $data the snapshot
     * @param int|null $most the most ids the selections may have together, null for no limit
     * @return string[]|null null when there is no mesh part, it cannot be read or its selections have more ids
     */
    public static function authors(string $data, ?int $most = null): ?array {
        $result = self::parse($data);
        return $result && ($most === null || $result->selected <= $most) ? $result->authors : null;
    }

    /**
     * The selections of some authors in a snapshot.
     *
     * @param string $data the snapshot
     * @param string[] $authors author ids
     * @return array rows [mode, ids], or [mode, [], how many ids] for a selection too long to be listed
     */
    public static function selections(string $data, array $authors): array {
        $result = self::parse($data, null, false, $authors);
        return $result ? $result->selections : [];
    }

    /**
     * A snapshot whose selections are kept under other author ids.
     *
     * @param string $data the snapshot, with a mesh part that can be read
     * @param callable $map an author id => the id to keep the selection under, or null to drop it
     * @return string|null the new snapshot, or null when nothing changed
     */
    public static function with_authors(string $data, callable $map): ?string {
        $result = self::parse($data, $map);
        if (!$result || !$result->changed) {
            return null;
        }
        return self::with_mesh($data, self::parse($data, $map, true)->written);
    }

    /**
     * A snapshot with nothing in its mesh part; the clay stays.
     *
     * @param string $data the snapshot, with a mesh part
     * @return string the new snapshot
     */
    public static function emptied(string $data): string {
        [, $compressed] = self::locate($data);
        return self::with_mesh($data, $compressed ? gzdeflate(self::EMPTY_MESH) : self::EMPTY_MESH);
    }

    /**
     * Whether a snapshot has a mesh part that cannot be read.
     *
     * @param string $data the snapshot
     * @return bool false for a file of clay alone and for one that is no snapshot
     */
    public static function is_unreadable(string $data): bool {
        return self::locate($data) !== null && self::parse($data) === null;
    }

    /**
     * Whether the clay part of a snapshot unpacks to exactly one byte per voxel.
     *
     * @param string $data the snapshot
     * @param array $header what session_manager::validate_snapshot() returned
     * @return bool
     */
    public static function is_grid_whole(string $data, array $header): bool {
        $voxels = $header['nx'] * $header['ny'] * $header['nz'];
        if (!($header['flags'] & session_manager::SNAPSHOT_FLAG_DEFLATE)) {
            return $header['gridlength'] === $voxels;
        }
        $start = session_manager::SNAPSHOT_HEADER_SIZE;
        if ($header['version'] === session_manager::SNAPSHOT_VERSION) {
            $start += session_manager::SNAPSHOT_GRID_LENGTH_SIZE;
        }
        $size = 0;
        try {
            foreach (self::unpacked($data, $start, $header['gridlength'], $voxels) as $piece) {
                $size += strlen($piece);
            }
        } catch (\UnexpectedValueException $e) {
            return false;
        }
        return $size === $voxels;
    }

    /**
     * Where the mesh part of a snapshot is.
     *
     * @param string $data the snapshot
     * @return array|null [its first byte, whether it is compressed], or null when the file is no snapshot or an older one
     *     of clay alone
     */
    private static function locate(string $data): ?array {
        try {
            $header = session_manager::validate_snapshot($data);
        } catch (\moodle_exception $e) {
            return null;
        }
        if ($header['version'] !== session_manager::SNAPSHOT_VERSION) {
            return null;
        }
        return [
            session_manager::SNAPSHOT_HEADER_SIZE + session_manager::SNAPSHOT_GRID_LENGTH_SIZE + $header['gridlength'],
            (bool)($header['flags'] & session_manager::SNAPSHOT_FLAG_DEFLATE),
        ];
    }

    /**
     * A snapshot with another mesh part; the rest of it stays.
     *
     * @param string $data the snapshot
     * @param string $mesh the bytes of the new mesh part
     * @return string
     */
    private static function with_mesh(string $data, string $mesh): string {
        [$start] = self::locate($data);
        $length = pack('V', $start + strlen($mesh) - session_manager::SNAPSHOT_HEADER_SIZE);
        return substr($data, 0, 44) . $length . substr($data, 48, $start - 48) . $mesh;
    }

    /**
     * A part of a file in pieces, as it is.
     *
     * @param string $data the file
     * @param int $start its first byte
     * @param int $limit the most bytes
     * @return \Generator strings
     * @throws \UnexpectedValueException when there are more
     */
    private static function plain(string $data, int $start, int $limit): \Generator {
        if (strlen($data) - $start > $limit) {
            throw new \UnexpectedValueException('size');
        }
        for ($at = $start; $at < strlen($data); $at += 65536) {
            yield substr($data, $at, 65536);
        }
    }

    /**
     * A compressed part of a file, unpacked in pieces: deflate-raw, which the studio writes and reads
     * (js/engine/snapshot.js). It has to end where the part ends.
     *
     * @param string $data the file
     * @param int $start its first byte
     * @param int $length its length
     * @param int $limit the most bytes once unpacked
     * @return \Generator strings
     * @throws \UnexpectedValueException when it is damaged, goes on after its end or unpacks to more
     */
    private static function unpacked(string $data, int $start, int $length, int $limit): \Generator {
        $context = inflate_init(ZLIB_ENCODING_RAW);
        $size = 0;
        for ($at = 0; $at < $length; $at += self::PIECE) {
            $bytes = substr($data, $start + $at, min(self::PIECE, $length - $at));
            // A damaged part gives a warning besides false: it is not shown.
            set_error_handler(fn() => true);
            try {
                $piece = inflate_add($context, $bytes, ZLIB_SYNC_FLUSH);
            } finally {
                restore_error_handler();
            }
            if ($piece === false) {
                throw new \UnexpectedValueException('damaged');
            }
            $size += strlen($piece);
            if ($size > $limit) {
                throw new \UnexpectedValueException('size');
            }
            if (inflate_get_status($context) === ZLIB_STREAM_END) {
                if (inflate_get_read_len($context) !== $length) {
                    throw new \UnexpectedValueException('goes on');
                }
                yield $piece;
                return;
            }
            yield $piece;
        }
        throw new \UnexpectedValueException('no end');
    }

    /**
     * Go through the mesh part of a snapshot.
     *
     * @param string $data the snapshot
     * @param callable|null $map an author id => the id to keep the selection under, or null to drop it
     * @param bool $write whether to write the text with the new ids
     * @param string[] $wanted the authors whose selections are collected
     * @return self|null null when there is no mesh part or it cannot be read
     */
    private static function parse(string $data, ?callable $map = null, bool $write = false, array $wanted = []): ?self {
        $place = self::locate($data);
        if (!$place) {
            return null;
        }
        [$start, $compressed] = $place;
        $reader = new self($compressed
            ? self::unpacked($data, $start, strlen($data) - $start, self::MAX_BYTES)
            : self::plain($data, $start, self::MAX_BYTES));
        $reader->writing = $write;
        $reader->deflate = $write && $compressed ? deflate_init(ZLIB_ENCODING_RAW) : null;
        try {
            $reader->take('\{"v":\[');
            $reader->rows(self::POINT);
            $reader->take('\],"f":\[');
            $reader->rows(self::FACE);
            $reader->take('\],"s":\[');
            $reader->selection_rows($map, $wanted);
            $reader->take('\]');
            $reader->tail();
        } catch (\UnexpectedValueException $e) {
            return null;
        }
        $reader->flush(true);
        return $reader;
    }

    /**
     * Have at least some bytes of text at hand, or all that is left.
     *
     * @param int $bytes how many
     */
    private function need(int $bytes): void {
        while (strlen($this->text) - $this->at < $bytes && $this->source->valid()) {
            $this->text = substr($this->text, $this->at) . $this->source->current();
            $this->at = 0;
            $this->source->next();
        }
    }

    /**
     * The next character, not taken.
     *
     * @return string '' at the end
     */
    private function peek(): string {
        $this->need(1);
        return $this->text[$this->at] ?? '';
    }

    /**
     * Take what has to come next, and write it.
     *
     * @param string $pattern a regular expression
     * @param bool $write whether it is written
     * @return string[] the match and its groups
     * @throws \UnexpectedValueException when something else comes
     */
    private function take(string $pattern, bool $write = true): array {
        $this->need(self::ROW_BYTES);
        if (!preg_match('~' . $pattern . '~A', $this->text, $match, 0, $this->at)) {
            throw new \UnexpectedValueException('form');
        }
        $this->at += strlen($match[0]);
        if ($write) {
            $this->write($match[0]);
        }
        return $match;
    }

    /**
     * Take a list of points or faces.
     *
     * @param string $row the form of one
     * @throws \UnexpectedValueException when something else comes, or too many
     */
    private function rows(string $row): void {
        if ($this->peek() === ']') {
            return;
        }
        $this->take($row);
        for ($count = 1; $this->peek() === ','; $count++) {
            if ($count >= self::MAX_ELEMENTS) {
                throw new \UnexpectedValueException('count');
            }
            $this->take(',' . $row);
        }
    }

    /**
     * Take the list of selections.
     *
     * @param callable|null $map see parse()
     * @param string[] $wanted see parse()
     * @throws \UnexpectedValueException when something else comes, or too many
     */
    private function selection_rows(?callable $map, array $wanted): void {
        $first = true;
        $room = self::MAX_COLLECTED_BYTES;
        for ($count = 0; $this->peek() !== ']'; $count++) {
            if ($count >= self::MAX_AUTHORS) {
                throw new \UnexpectedValueException('count');
            }
            $match = $this->take(($count ? ',' : '') . '\["([A-Za-z0-9_-]{1,40})","([vef])",\[', false);
            [, $author, $mode] = $match;
            $this->authors[] = $author;
            $to = $map ? $map($author) : $author;
            $this->changed = $this->changed || $to !== $author;
            if ($to !== null) {
                $this->write(($first ? '' : ',') . '["' . $to . '","' . $mode . '",[');
                $first = false;
            }
            $collect = in_array($author, $wanted, true);
            [$ids, $number] = $this->ids($to !== null, $collect ? $room : 0);
            $this->selected += $number;
            $this->take('\]\]', $to !== null);
            if ($collect) {
                $room -= strlen($ids);
                $listed = $ids === '' ? [] : array_map('intval', explode(',', $ids));
                $this->selections[] = count($listed) === $number ? [$mode, $listed] : [$mode, [], $number];
            }
        }
    }

    /**
     * Take the ids of a selection, however many.
     *
     * @param bool $write whether they are written
     * @param int $room the most bytes of them to return
     * @return array [the ids as text, '' when there are none or too many, and how many there are]
     * @throws \UnexpectedValueException when something else comes
     */
    private function ids(bool $write, int $room): array {
        $ids = '';
        $fits = true;
        $number = 0;
        $before = ',';
        while (true) {
            $this->need(1);
            $length = strspn($this->text, '0123456789,', $this->at);
            if ($length === 0) {
                break;
            }
            $part = substr($this->text, $this->at, $length);
            $this->at += $length;
            if (($before === ',' && $part[0] === ',') || str_contains($part, ',,')) {
                throw new \UnexpectedValueException('ids');
            }
            $before = $part[$length - 1];
            $number += substr_count($part, ',');
            $fits = $fits && strlen($ids) + $length <= $room;
            $ids = $fits ? $ids . $part : '';
            if ($write) {
                $this->write($part);
            }
        }
        if ($before === ',') {
            if ($number) {
                throw new \UnexpectedValueException('ids');
            }
            return ['', 0];
        }
        return [$ids, $number + 1];
    }

    /**
     * Take the end: the molecule, when there is one, and the closing bracket.
     *
     * @throws \UnexpectedValueException when something else comes
     */
    private function tail(): void {
        $this->need(self::MAX_MOLECULE_BYTES + 1);
        $text = substr($this->text, $this->at);
        if (strlen($text) > self::MAX_MOLECULE_BYTES) {
            throw new \UnexpectedValueException('size');
        }
        if ($text !== '}') {
            if (!str_starts_with($text, ',"q":{') || !str_ends_with($text, '}}')) {
                throw new \UnexpectedValueException('form');
            }
            $this->molecule = json_decode(substr($text, 5, -1), true, 4);
            if (!is_array($this->molecule)) {
                throw new \UnexpectedValueException('molecule');
            }
        }
        $this->write($text);
    }

    /**
     * Write text.
     *
     * @param string $text the text
     */
    private function write(string $text): void {
        if ($this->writing) {
            $this->pending .= $text;
            if (strlen($this->pending) > 65536) {
                $this->flush(false);
            }
        }
    }

    /**
     * Compress what is pending, or keep it as it is.
     *
     * @param bool $end whether it is the end
     */
    private function flush(bool $end): void {
        if ($this->writing) {
            $this->written .= $this->deflate
                ? deflate_add($this->deflate, $this->pending, $end ? ZLIB_FINISH : ZLIB_NO_FLUSH)
                : $this->pending;
            $this->pending = '';
        }
    }
}
