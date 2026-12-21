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
 * Tests of the activity page's text helpers.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\view_helper::class)]
final class view_helper_test extends \advanced_testcase {
    /**
     * The "Starting model" line: none with molecules only, an atom or a shape when molecules are among the ways, and the
     * start model's own name otherwise.
     */
    public function test_start_model_text(): void {
        $this->assertSame('', view_helper::start_model_text((object)['methods' => 'molecule', 'startmodel' => 'empty']));
        $this->assertSame(get_string('startmodel_emptymolecules', 'vrmakerspace'),
            view_helper::start_model_text((object)['methods' => 'all', 'startmodel' => 'empty']));
        $this->assertSame(get_string('startmodel_empty', 'vrmakerspace'),
            view_helper::start_model_text((object)['methods' => 'model', 'startmodel' => 'empty']));
        $this->assertSame(get_string('startmodel_lump', 'vrmakerspace'),
            view_helper::start_model_text((object)['methods' => 'all', 'startmodel' => 'lump']));
    }
}
