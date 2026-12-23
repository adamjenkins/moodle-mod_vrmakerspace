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
 * The mesh part of a saved version: the only place where the server unpacks and decodes it.
 *
 * A snapshot (session_manager::validate_snapshot() describes the file) ends with its mesh, a JSON document that is
 * usually compressed: {"v": points, "f": faces, "s": selections} and, with a molecule, "q". It comes from a browser, so
 * its size once unpacked and the number of things in it are limited before it is decoded: json_decode() needs many times
 * the memory of the text. The limits are above what the studio can make (js/engine/polymesh.js: MAX_VERTS, MAX_FACES,
 * MAX_DOC_AUTHORS).
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
final class mesh_section {
    /** @var int The most bytes unpacked. */
    public const MAX_BYTES = 12582912;

    /** @var int The most points, and the most faces (polymesh.js MAX_VERTS and MAX_FACES). */
    public const MAX_ELEMENTS = 20000;

    /** @var int The most people with a selection (polymesh.js MAX_DOC_AUTHORS). */
    public const MAX_AUTHORS = 4096;

    /** @var int[] The most of each character in the text: they bound the lists, objects, texts and values in it. */
    private const MAX_CHARACTERS = ['[' => 70000, '{' => 2, '"' => 20000, ',' => 600000];

    /** @var int The deepest nesting: {"q": {"a": [[…]]}} has four levels. */
    private const MAX_DEPTH = 6;

    /** @var string A mesh with nothing in it. */
    private const EMPTY_MESH = '{"v":[],"f":[],"s":[]}';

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
     * The mesh document of a snapshot.
     *
     * @param string $data the snapshot
     * @return \stdClass|null the document, or null when there is none or it is not one the studio can have written
     */
    public static function read(string $data): ?\stdClass {
        $place = self::locate($data);
        if (!$place) {
            return null;
        }
        [$start, $compressed] = $place;
        if (!$compressed && strlen($data) - $start > self::MAX_BYTES) {
            return null;
        }
        $text = substr($data, $start);
        if ($compressed) {
            $text = self::inflate($text);
        }
        if ($text === null) {
            return null;
        }
        foreach (self::MAX_CHARACTERS as $character => $most) {
            if (substr_count($text, $character) > $most) {
                return null;
            }
        }
        $doc = json_decode($text, false, self::MAX_DEPTH);
        if (!is_object($doc)) {
            return null;
        }
        foreach (['v' => self::MAX_ELEMENTS, 'f' => self::MAX_ELEMENTS, 's' => self::MAX_AUTHORS] as $key => $most) {
            if (!is_array($doc->$key ?? null) || count($doc->$key) > $most) {
                return null;
            }
        }
        return $doc;
    }

    /**
     * Whether a snapshot has a mesh part that cannot be read.
     *
     * @param string $data the snapshot
     * @return bool false for a file of clay alone and for one that is no snapshot
     */
    public static function is_unreadable(string $data): bool {
        return self::locate($data) !== null && self::read($data) === null;
    }

    /**
     * A snapshot with another mesh part, compressed as it was; the rest of it stays.
     *
     * @param string $data the snapshot
     * @param \stdClass|null $doc the mesh document, null for an empty one
     * @return string the new snapshot
     */
    public static function replace(string $data, ?\stdClass $doc): string {
        [$start, $compressed] = self::locate($data);
        $text = $doc === null ? self::EMPTY_MESH : json_encode($doc, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $new = substr($data, 0, $start) . ($compressed ? gzdeflate($text, 9) : $text);
        return substr_replace($new, pack('V', strlen($new) - session_manager::SNAPSHOT_HEADER_SIZE), 44, 4);
    }

    /**
     * Unpack compressed bytes, never more than MAX_BYTES of them: deflate-raw, which the studio writes
     * (js/engine/snapshot.js), then zlib, then any form zlib_decode() knows. A failed attempt's warning is not shown.
     *
     * @param string $bytes the compressed bytes
     * @return string|null the bytes, or null when no form reads them or there are too many
     */
    public static function inflate(string $bytes): ?string {
        set_error_handler(fn() => true);
        try {
            foreach (['gzinflate', 'gzuncompress', 'zlib_decode'] as $function) {
                $result = $function($bytes, self::MAX_BYTES);
                if (is_string($result)) {
                    return $result;
                }
            }
        } finally {
            restore_error_handler();
        }
        return null;
    }
}
