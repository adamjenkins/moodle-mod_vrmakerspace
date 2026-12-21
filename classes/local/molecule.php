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
 * Molecules on the server: the formula parser and Hill order, the molecule a saved version holds, and how the
 * grading page shows it.
 *
 * The chemistry follows the engine's js/engine/molecule.js (MOLECULES-CONTRACT §2): the same elements, normal
 * valences, Hill order and "complete" rule, so a formula the form accepts is one the studio accepts, and the grading
 * page judges a piece as the studio does.
 *
 * A snapshot keeps the molecule in its mesh section (session_manager::validate_snapshot() describes the file), as
 * the key "q" of the mesh document: {"a": [[id, el, x, y, z], ...], "b": [[lo, hi, order], ...]}; the key is there only
 * when the piece has atoms.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
final class molecule {
    /** @var string[] The elements of the atom tray, in the engine's order (ELEMENTS). */
    public const ELEMENTS = ['H', 'C', 'N', 'O', 'F', 'Cl', 'Br', 'I', 'S', 'P'];

    /**
     * @var array[] Per element: its normal valences (ascending) and the most bonds it takes (ELEMENT_DATA's valences
     *     and max).
     */
    public const VALENCES = [
        'H' => [[1], 1],
        'C' => [[4], 4],
        'N' => [[3], 3],
        'O' => [[2], 2],
        'F' => [[1], 1],
        'Cl' => [[1], 1],
        'Br' => [[1], 1],
        'I' => [[1], 1],
        'S' => [[2, 4, 6], 6],
        'P' => [[3, 5], 5],
    ];

    /** @var int Most atoms in one piece (the engine's MAX_ATOMS): a target with more could never be built. */
    public const MAX_ATOMS = 120;

    /** @var int Longest target formula stored, in characters (the moltarget column). */
    public const MAX_TARGET_LENGTH = 40;

    /**
     * A formula as element counts: 'C2H6O' gives ['C' => 2, 'H' => 6, 'O' => 1].
     *
     * Spaces are ignored; an element written twice adds up ('CH3CH2OH' is C2H6O). Element symbols are case-sensitive
     * ('Cl', never 'CL'). Malformed text, an element not in ELEMENTS, a count of 0 or more than MAX_ATOMS atoms in all
     * give null.
     *
     * @param string $text the formula
     * @return array|null element => count, in the order first written, or null
     */
    public static function parse_formula(string $text): ?array {
        $text = preg_replace('/\s+/u', '', $text);
        if ($text === null || $text === '' || !preg_match('/^(?:[A-Z][a-z]?\d*)+$/', $text)) {
            return null;
        }
        preg_match_all('/([A-Z][a-z]?)(\d*)/', $text, $matches, PREG_SET_ORDER);
        $counts = [];
        $total = 0;
        foreach ($matches as [, $element, $digits]) {
            if (!in_array($element, self::ELEMENTS, true) || strlen($digits) > 3) {
                return null;
            }
            $count = $digits === '' ? 1 : (int)$digits;
            if ($count < 1) {
                return null;
            }
            $counts[$element] = ($counts[$element] ?? 0) + $count;
            $total += $count;
        }
        return $total <= self::MAX_ATOMS ? $counts : null;
    }

    /**
     * Element counts in Hill order: with carbon, C first, H second, then the rest alphabetically; without carbon,
     * all alphabetically. A count of 1 is not written; a count of 0 leaves the element out.
     *
     * @param array $counts element => count
     * @return string e.g. 'C2H6O', '' when there are no atoms
     */
    public static function hill(array $counts): string {
        $counts = array_filter($counts, fn($count) => (int)$count > 0);
        $elements = array_keys($counts);
        usort($elements, 'strcmp');
        if (isset($counts['C'])) {
            $rest = array_values(array_diff($elements, ['C', 'H']));
            $elements = array_merge(['C'], isset($counts['H']) ? ['H'] : [], $rest);
        }
        $text = '';
        foreach ($elements as $element) {
            $count = (int)$counts[$element];
            $text .= $element . ($count === 1 ? '' : (string)$count);
        }
        return $text;
    }

    /**
     * A target formula as it is stored: in Hill order, or '' when it is empty, malformed or too long.
     *
     * @param string $text the formula as written
     * @return string
     */
    public static function clean_target(string $text): string {
        $counts = self::parse_formula($text);
        if ($counts === null) {
            return '';
        }
        $hill = self::hill($counts);
        return strlen($hill) <= self::MAX_TARGET_LENGTH ? $hill : '';
    }

    /**
     * Whether a target formula, as a teacher writes it, is one the activity can store: empty (free building) or a
     * formula clean_target() keeps.
     *
     * @param string $text the formula as written
     * @return bool
     */
    public static function valid_target(string $text): bool {
        return trim($text) === '' || self::clean_target($text) !== '';
    }

    /**
     * The molecule of a mesh document (decoded JSON, arrays), checked: atom ids are unique integers, elements are known,
     * bonds join two different existing atoms once, with an order of 1 to 3.
     *
     * @param array $doc the mesh document
     * @return array|null ['atoms' => id => element, 'bonds' => [[lo, hi, order], ...]], with no atoms when the document has
     *     no "q"; null when "q" is malformed
     */
    public static function from_document(array $doc): ?array {
        if (!array_key_exists('q', $doc)) {
            return ['atoms' => [], 'bonds' => []];
        }
        $q = $doc['q'];
        if (!is_array($q) || !is_array($q['a'] ?? null) || !is_array($q['b'] ?? [])) {
            return null;
        }
        $atoms = [];
        foreach ($q['a'] as $row) {
            if (!is_array($row) || count($row) !== 5 || !is_int($row[0] ?? null) || isset($atoms[$row[0]])) {
                return null;
            }
            if (!is_string($row[1]) || !in_array($row[1], self::ELEMENTS, true)) {
                return null;
            }
            $atoms[$row[0]] = $row[1];
        }
        if (count($atoms) > self::MAX_ATOMS) {
            return null;
        }
        $bonds = [];
        $seen = [];
        foreach ($q['b'] ?? [] as $row) {
            if (!is_array($row) || count($row) !== 3 || !is_int($row[0] ?? null) || !is_int($row[1] ?? null)) {
                return null;
            }
            [$lo, $hi, $order] = $row;
            if ($lo >= $hi || !isset($atoms[$lo]) || !isset($atoms[$hi]) || !is_int($order) || $order < 1 || $order > 3) {
                return null;
            }
            if (isset($seen[$lo . ':' . $hi])) {
                return null;
            }
            $seen[$lo . ':' . $hi] = true;
            $bonds[] = [$lo, $hi, $order];
        }
        return ['atoms' => $atoms, 'bonds' => $bonds];
    }

    /**
     * The summary of a molecule, as the engine's moleculeData() gives it, without the layout: the formula of every atom
     * (explicit hydrogens only), whether every atom has one of its normal valences filled, how many separate molecules
     * there are and how many atoms still have free bonds.
     *
     * @param array $molecule what from_document() returned
     * @return array{formula: string, complete: bool, components: int, free: int, atoms: int}
     */
    public static function summary(array $molecule): array {
        $atoms = $molecule['atoms'];
        $used = array_fill_keys(array_keys($atoms), 0);
        $parent = [];
        foreach (array_keys($atoms) as $id) {
            $parent[$id] = $id;
        }
        $find = function ($id) use (&$parent) {
            while ($parent[$id] !== $id) {
                $parent[$id] = $parent[$parent[$id]];
                $id = $parent[$id];
            }
            return $id;
        };
        foreach ($molecule['bonds'] as [$lo, $hi, $order]) {
            $used[$lo] += $order;
            $used[$hi] += $order;
            $a = $find($lo);
            $b = $find($hi);
            if ($a !== $b) {
                $parent[max($a, $b)] = min($a, $b);
            }
        }
        $counts = [];
        $roots = [];
        $complete = count($atoms) > 0;
        $free = 0;
        foreach ($atoms as $id => $element) {
            $counts[$element] = ($counts[$element] ?? 0) + 1;
            $roots[$find($id)] = true;
            $valences = self::VALENCES[$element][0];
            if (!in_array($used[$id], $valences, true)) {
                $complete = false;
            }
            if (self::free_valence($element, $used[$id]) > 0) {
                $free++;
            }
        }
        return [
            'formula' => self::hill($counts),
            'complete' => $complete,
            'components' => count($roots),
            'free' => $free,
            'atoms' => count($atoms),
        ];
    }

    /**
     * An atom's free bonds: its lowest normal valence not below what it uses, less what it uses (the engine's
     * freeValence()); 0 when no normal valence is that high.
     *
     * @param string $element the element
     * @param int $used the sum of the orders of its bonds
     * @return int
     */
    public static function free_valence(string $element, int $used): int {
        foreach (self::VALENCES[$element][0] as $valence) {
            if ($valence >= $used) {
                return $valence - $used;
            }
        }
        return 0;
    }

    /**
     * Whether a molecule matches a target formula: exactly one molecule, the same Hill formula, and complete.
     *
     * @param array $summary what summary() returned
     * @param string $target the target formula ('' for none)
     * @return array{target: ?string, match: bool} the target in Hill order (null when there is none or it is malformed)
     */
    public static function matches(array $summary, string $target): array {
        $hill = self::clean_target($target);
        if ($hill === '') {
            return ['target' => null, 'match' => false];
        }
        $match = $summary['components'] === 1 && $summary['formula'] === $hill && $summary['complete'];
        return ['target' => $hill, 'match' => $match];
    }

    /**
     * The mesh document of a snapshot, decoded: the header is checked (session_manager::validate_snapshot()), and a
     * compressed mesh section inflated. The studio writes deflate-raw (js/engine/snapshot.js, CompressionStream
     * 'deflate-raw'); zlib and gzip data are read as well.
     *
     * @param string $data the snapshot bytes
     * @return array|null the document (JSON objects as arrays), or null when the snapshot has no readable mesh section
     */
    public static function snapshot_document(string $data): ?array {
        try {
            $header = session_manager::validate_snapshot($data);
        } catch (\moodle_exception $e) {
            return null;
        }
        if ($header['version'] !== session_manager::SNAPSHOT_VERSION) {
            return null;
        }
        $start = session_manager::SNAPSHOT_HEADER_SIZE + session_manager::SNAPSHOT_GRID_LENGTH_SIZE + $header['gridlength'];
        $mesh = (string)substr($data, $start);
        if ($mesh === '') {
            return null;
        }
        if ($header['flags'] & session_manager::SNAPSHOT_FLAG_DEFLATE) {
            $mesh = self::inflate($mesh);
            if ($mesh === null) {
                return null;
            }
        }
        $doc = json_decode($mesh, true);
        return is_array($doc) ? $doc : null;
    }

    /**
     * Inflate compressed bytes, at most session_manager::MAX_MESH_JSON of them: deflate-raw, then zlib, then any form
     * zlib_decode() knows. A failed attempt's warning is not shown.
     *
     * @param string $bytes the compressed bytes
     * @return string|null the bytes, or null when no form reads them
     */
    public static function inflate(string $bytes): ?string {
        $limit = session_manager::MAX_MESH_JSON;
        set_error_handler(fn() => true);
        try {
            foreach (['gzinflate', 'gzuncompress', 'zlib_decode'] as $function) {
                $result = $function($bytes, $limit);
                if (is_string($result)) {
                    return $result;
                }
            }
        } finally {
            restore_error_handler();
        }
        return null;
    }

    /**
     * The summary of the molecule a snapshot holds.
     *
     * @param string $data the snapshot bytes
     * @return array|null what summary() returns, or null when the snapshot cannot be read or its molecule is malformed
     */
    public static function from_snapshot(string $data): ?array {
        $doc = self::snapshot_document($data);
        if ($doc === null) {
            return null;
        }
        $molecule = self::from_document($doc);
        return $molecule === null ? null : self::summary($molecule);
    }

    /**
     * Whether ChemJax draws formulas in a context: filter_chemjax is installed and on there.
     *
     * @param \context $context the context
     * @return bool
     */
    public static function chemjax_active(\context $context): bool {
        global $CFG;
        if (!class_exists('\filter_chemjax\text_filter')) {
            return false;
        }
        require_once($CFG->libdir . '/filterlib.php');
        return array_key_exists('chemjax', filter_get_active_in_context($context));
    }

    /**
     * A Hill formula as ChemJax writes it: counts as subscripts, 'C2H6O' as 'C_2H_6O'.
     *
     * @param string $formula a Hill formula
     * @return string
     */
    public static function chemjax_label(string $formula): string {
        return preg_replace('/(\d+)/', '_$1', $formula);
    }

    /**
     * A Hill formula as HTML: through ChemJax where its filter is on, otherwise as text with the counts in <sub>.
     *
     * @param string $formula a Hill formula (only element symbols and digits)
     * @param \context $context the activity context
     * @param bool $chemjax whether ChemJax is on (chemjax_active())
     * @return string HTML
     */
    public static function formula_html(string $formula, \context $context, bool $chemjax): string {
        if ($chemjax) {
            // Inside \( \): a bare \cjx{} is display maths, a centred block of its own (filter_chemjax).
            return format_text('\(\cjx{' . self::chemjax_label($formula) . '}\)', FORMAT_HTML, ['context' => $context]);
        }
        $html = '';
        preg_match_all('/([A-Z][a-z]?)(\d*)/', $formula, $matches, PREG_SET_ORDER);
        foreach ($matches as [, $element, $count]) {
            $html .= s($element) . ($count === '' ? '' : \html_writer::tag('sub', s($count)));
        }
        return $html;
    }

    /**
     * What the grading page shows for a piece's latest version: the formula and, with a target, whether it matches.
     *
     * @param \stdClass|null $snapshot the latest version, or null
     * @param \context_module $context the activity context (the snapshot's file is read from it)
     * @param string $target the activity's target formula, '' for none
     * @param bool $chemjax whether ChemJax is on (chemjax_active())
     * @return array{hasmolecule: bool, formula: string, hastarget: bool, matches: bool, matchtext: string, nonetext: string}
     *     formula is HTML; the texts are plain
     */
    public static function grading_cell(?\stdClass $snapshot, \context_module $context, string $target, bool $chemjax): array {
        $summary = null;
        if ($snapshot) {
            $file = session_manager::get_snapshot_file($snapshot, $context);
            $summary = $file ? self::from_snapshot($file->get_content()) : null;
        }
        if (!$summary || $summary['atoms'] === 0) {
            return ['hasmolecule' => false, 'formula' => '', 'hastarget' => false, 'matches' => false, 'matchtext' => '',
                'nonetext' => get_string('molnone', 'vrmakerspace')];
        }
        $result = self::matches($summary, $target);
        $matchtext = '';
        if ($result['target'] !== null) {
            $matchtext = get_string($result['match'] ? 'molmatches' : 'molnomatch', 'vrmakerspace', $result['target']);
        }
        return [
            'hasmolecule' => true,
            'formula' => self::formula_html($summary['formula'], $context, $chemjax),
            'hastarget' => $result['target'] !== null,
            'matches' => $result['match'],
            'matchtext' => $matchtext,
            'nonetext' => '',
        ];
    }
}
