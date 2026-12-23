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
 * The plugin's data tables, with click-to-sort headers.
 *
 * The rows are built in PHP (they mix several tables and computed values), so core's flexible_table
 * draws the headers and keeps each user's sort order in their preferences, and the rows are sorted
 * here by the sort columns it gives. A table wider than a phone scrolls sideways in its own box.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
final class table_helper {
    /**
     * A table as HTML.
     *
     * Each row has 'cells' (column => HTML, already escaped) and 'sort' (column => the value it sorts by:
     * a number, or a string compared without case). Columns in $nosort (actions) are not sortable.
     *
     * @param string $uniqueid the table's id, which also keys the user's sort preference
     * @param \moodle_url $baseurl the page, for the sort links
     * @param array $columns column => header text (plain)
     * @param array $rows the rows, see above
     * @param string $defaultsort the column sorted by at first
     * @param int $defaultorder SORT_ASC or SORT_DESC
     * @param string[] $nosort the columns that are not sortable
     * @param string $prefix the prefix of the sort parameters, unique on the page (several tables of one kind share it)
     * @param string $caption a caption, or ''
     * @return string
     */
    public static function render(
        string $uniqueid,
        \moodle_url $baseurl,
        array $columns,
        array $rows,
        string $defaultsort,
        int $defaultorder = SORT_ASC,
        array $nosort = [],
        string $prefix = 't',
        string $caption = ''
    ): string {
        global $CFG, $OUTPUT;
        require_once($CFG->libdir . '/tablelib.php');
        $table = new \core_table\flexible_table($uniqueid);
        $table->define_baseurl($baseurl);
        $table->define_columns(array_keys($columns));
        $table->define_headers(array_map('s', array_values($columns)));
        $table->set_control_variables([
            TABLE_VAR_SORT => $prefix . 'sort',
            TABLE_VAR_DIR => $prefix . 'dir',
            TABLE_VAR_HIDE => $prefix . 'hide',
            TABLE_VAR_SHOW => $prefix . 'show',
            TABLE_VAR_IFIRST => $prefix . 'ifirst',
            TABLE_VAR_ILAST => $prefix . 'ilast',
            TABLE_VAR_PAGE => $prefix . 'page',
            TABLE_VAR_RESET => $prefix . 'reset',
        ]);
        $table->sortable(true, $defaultsort, $defaultorder);
        foreach ($nosort as $column) {
            $table->no_sorting($column);
        }
        $table->collapsible(false);
        $table->pageable(false);
        $table->set_attribute('class', 'generaltable table-sm');
        $table->set_attribute('id', $uniqueid);
        if ($caption !== '') {
            $table->set_caption($caption, []);
        }
        $table->setup();

        $rows = self::sort($rows, $table->get_sort_columns());

        ob_start();
        foreach ($rows as $row) {
            $table->add_data(array_map(fn($column) => $row['cells'][$column] ?? '', array_keys($columns)));
        }
        $table->finish_output();
        // On a phone a wide table scrolls inside its box instead of widening the page.
        return $OUTPUT->render_from_template('mod_vrmakerspace/table', ['table' => ob_get_clean()]);
    }

    /**
     * Rows in the order of the sort columns (stable: equal rows keep their order).
     *
     * @param array $rows the rows, see render()
     * @param array $sortcolumns column => SORT_ASC or SORT_DESC, the first column first
     * @return array
     */
    public static function sort(array $rows, array $sortcolumns): array {
        $rows = array_values($rows);
        $order = array_keys($rows);
        usort($order, function (int $a, int $b) use ($rows, $sortcolumns): int {
            foreach ($sortcolumns as $column => $direction) {
                $x = $rows[$a]['sort'][$column] ?? null;
                $y = $rows[$b]['sort'][$column] ?? null;
                $result = (is_string($x) || is_string($y))
                    ? \core_text::strtolower((string)$x) <=> \core_text::strtolower((string)$y)
                    : $x <=> $y;
                if ($result !== 0) {
                    return (int)$direction === SORT_DESC ? -$result : $result;
                }
            }
            return $a <=> $b;
        });
        return array_map(fn($index) => $rows[$index], $order);
    }
}
