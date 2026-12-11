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
 * Tests of the sortable tables.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\table_helper::class)]
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\view_helper::class)]
final class table_helper_test extends \advanced_testcase {
    /**
     * Rows sort by number, or by text without case, either way; equal rows keep their order.
     */
    public function test_sort(): void {
        $rows = [
            ['id' => 'a', 'sort' => ['name' => 'bob', 'n' => 2]],
            ['id' => 'b', 'sort' => ['name' => 'Alice', 'n' => 10]],
            ['id' => 'c', 'sort' => ['name' => 'carol', 'n' => 2]],
        ];
        $ids = fn(array $sorted) => array_column($sorted, 'id');
        $this->assertSame(['b', 'a', 'c'], $ids(table_helper::sort($rows, ['name' => SORT_ASC])));
        $this->assertSame(['c', 'a', 'b'], $ids(table_helper::sort($rows, ['name' => SORT_DESC])));
        $this->assertSame(['a', 'c', 'b'], $ids(table_helper::sort($rows, ['n' => SORT_ASC])));
        $this->assertSame(['b', 'c', 'a'], $ids(table_helper::sort($rows, ['n' => SORT_DESC, 'name' => SORT_DESC])));
    }

    /**
     * The activity page's tables have a sort link on every data column and none on the actions; the request's
     * sort order is applied and kept in the user's preferences.
     */
    public function test_pieces_table_sorts(): void {
        global $PAGE;
        $this->resetAfterTest();
        $this->setAdminUser();
        $PAGE->set_url('/mod/vrmakerspace/view.php', ['id' => 1]);
        $row = fn(string $owner, int $versions, int $time) => [
            'owner' => $owner, 'versions' => $versions, 'lastsaved' => userdate($time), 'lastsavedtime' => $time,
            'status' => 'Open', 'url' => '', 'viewurl' => '', 'contributions' => '', 'tutorial' => '', 'managelinks' => [],
        ];
        $rows = [$row('Zoe & Co', 3, 300), $row('Adam', 7, 100), $row('Mia', 1, 200)];
        $url = new \moodle_url('/mod/vrmakerspace/view.php', ['id' => 1]);

        $html = view_helper::pieces_table($rows, $url, false, false);
        foreach (['owner', 'versions', 'lastsaved', 'status'] as $column) {
            $this->assertStringContainsString('psort=' . $column, $html);
        }
        $this->assertStringNotContainsString('psort=actions', $html);
        // By owner at first, and names are escaped.
        $this->assertLessThan(strpos($html, 'Mia'), strpos($html, 'Adam'));
        $this->assertStringContainsString('Zoe &amp; Co', $html);

        $_GET['psort'] = 'versions';
        $_GET['pdir'] = SORT_DESC;
        $html = view_helper::pieces_table($rows, $url, false, false);
        unset($_GET['psort'], $_GET['pdir']);
        $this->assertLessThan(strpos($html, 'Zoe'), strpos($html, 'Adam'));
        $this->assertLessThan(strpos($html, 'Mia'), strpos($html, 'Zoe'));
        // The order is kept for the next visit.
        $html = view_helper::pieces_table($rows, $url, false, false);
        $this->assertLessThan(strpos($html, 'Zoe'), strpos($html, 'Adam'));
    }

    /**
     * The versions table starts with the newest version; the contributions table with the largest share.
     */
    public function test_default_orders(): void {
        global $PAGE;
        $this->resetAfterTest();
        $this->setAdminUser();
        $PAGE->set_url('/mod/vrmakerspace/grade.php', ['id' => 1]);
        $url = new \moodle_url('/mod/vrmakerspace/grade.php', ['id' => 1]);
        $version = fn(int $v) => [
            'version' => $v, 'savedby' => 'Sam', 'timesaved' => 'T' . $v, 'size' => '1 KB', 'timecreated' => $v,
            'filesize' => 1024, 'url' => 'https://example.com/' . $v, 'viewurl' => 'https://example.com/v' . $v,
        ];
        $html = view_helper::versions_table([$version(1), $version(3), $version(2)], $url);
        $this->assertLessThan(strpos($html, '>T2<'), strpos($html, '>T3<'));
        $this->assertLessThan(strpos($html, '>T1<'), strpos($html, '>T2<'));
        $this->assertStringContainsString('vsort=size', $html);

        $share = fn(string $name, float $value) => [
            'userid' => 1, 'name' => $name, 'ops' => 5, 'share' => $value . '%', 'added' => '1', 'removed' => '0',
            'sharevalue' => $value, 'addedvalue' => 1.0, 'removedvalue' => 0.0,
        ];
        $html = view_helper::contributions_table([$share('Low', 20.0), $share('High', 80.0)], $url);
        $this->assertLessThan(strpos($html, 'Low'), strpos($html, 'High'));
        $this->assertStringContainsString('csort=name', $html);
    }
}
