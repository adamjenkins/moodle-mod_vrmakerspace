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
 * Tests of the grading page helper: who is graded, saving, group grading and the template data.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\grading_helper::class)]
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\view_helper::class)]
final class grading_helper_test extends \advanced_testcase {
    /**
     * The gradebook grade of a user.
     *
     * @param \stdClass $vrmakerspace the activity
     * @param int $userid the user
     * @return float|null
     */
    private function gradebook_grade(\stdClass $vrmakerspace, int $userid): ?float {
        global $CFG;
        require_once($CFG->libdir . '/gradelib.php');
        $grades = grade_get_grades($vrmakerspace->course, 'mod', 'vrmakerspace', $vrmakerspace->id, $userid);
        $grade = $grades->items[0]->grades[$userid]->grade ?? null;
        return $grade === null ? null : (float)$grade;
    }

    /**
     * Individual work: each piece grades its owner; saving changes only what changed.
     */
    public function test_individual_grading(): void {
        global $DB;
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id, 'grade' => 20]);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $context = \context_module::instance($cm->id);
        $one = $gen->create_and_enrol($course, 'student');
        $two = $gen->create_and_enrol($course, 'student');
        $teacher = $gen->create_and_enrol($course, 'editingteacher');
        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $s1 = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $one->id]);
        $s2 = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $two->id]);
        $maker->create_snapshot($s1, (int)$one->id);
        $this->setUser($teacher);

        $gradable = grading_helper::gradable($vrmakerspace, $cm, $context);
        $this->assertSame([(int)$one->id], $gradable[(int)$s1->id]['userids']);
        $this->assertSame([(int)$two->id], $gradable[(int)$s2->id]['userids']);

        $grades = [(int)$one->id => '15.5', (int)$two->id => ''];
        $result = grading_helper::save($vrmakerspace, $gradable, $grades, [], (int)$teacher->id);
        $this->assertSame(['saved' => 1, 'errors' => []], $result);
        $this->assertEquals(15.5, $this->gradebook_grade($vrmakerspace, (int)$one->id));
        $this->assertFalse($DB->record_exists('vrmakerspace_grades', ['userid' => $two->id]));

        // Unchanged: nothing saved. Out of range and not a number: errors, nothing saved.
        $result = grading_helper::save($vrmakerspace, $gradable, [(int)$one->id => '15.50'], [], (int)$teacher->id);
        $this->assertSame(0, $result['saved']);
        $result = grading_helper::save(
            $vrmakerspace,
            $gradable,
            [(int)$one->id => '25', (int)$two->id => 'abc'],
            [],
            (int)$teacher->id
        );
        $this->assertSame(0, $result['saved']);
        $this->assertSame([(int)$one->id, (int)$two->id], array_keys($result['errors']));
        $this->assertSame(get_string('gradeinvalid', 'vrmakerspace'), $result['errors'][(int)$two->id]);
        $this->assertEquals(15.5, $this->gradebook_grade($vrmakerspace, (int)$one->id));

        // A user not on the page is never graded.
        $outsider = $gen->create_and_enrol($course, 'student');
        grading_helper::save($vrmakerspace, $gradable, [(int)$outsider->id => '10'], [], (int)$teacher->id);
        $this->assertFalse($DB->record_exists('vrmakerspace_grades', ['userid' => $outsider->id]));

        // Emptying a field clears the grade.
        grading_helper::save($vrmakerspace, $gradable, [(int)$one->id => ''], [], (int)$teacher->id);
        $this->assertNull($this->gradebook_grade($vrmakerspace, (int)$one->id));

        // Typed values, as grade.php reads them with PARAM_LOCALISEDFLOAT: a float, false (not a number), null (empty).
        $this->assertSame(12.5, clean_param('12.5', PARAM_LOCALISEDFLOAT));
        $this->assertFalse(clean_param('abc', PARAM_LOCALISEDFLOAT));
        $this->assertNull(clean_param('', PARAM_LOCALISEDFLOAT));
        $typed = [(int)$one->id => 12.5, (int)$two->id => false];
        $result = grading_helper::save($vrmakerspace, $gradable, $typed, [], (int)$teacher->id);
        $this->assertSame(1, $result['saved']);
        $this->assertSame([(int)$two->id], array_keys($result['errors']));
        $this->assertEquals(12.5, $this->gradebook_grade($vrmakerspace, (int)$one->id));
        $result = grading_helper::save($vrmakerspace, $gradable, [(int)$one->id => 25.0], [], (int)$teacher->id);
        $this->assertSame(get_string('gradeoutofrange', 'vrmakerspace', format_float(20, 2)), $result['errors'][(int)$one->id]);
        $this->assertEquals(12.5, $this->gradebook_grade($vrmakerspace, (int)$one->id));
        // The rejected value is shown again by its error, in the teacher's locale.
        $shown = grading_helper::template_data($vrmakerspace, $context, $gradable, $result['errors'], [(int)$one->id => 25.0]);
        $values = array_column(array_merge(...array_column($shown['sculptures'], 'members')), 'value', 'userid');
        $this->assertSame(format_float(25.0, -1), $values[(int)$one->id]);
        grading_helper::save($vrmakerspace, $gradable, [(int)$one->id => null], [], (int)$teacher->id);
        $this->assertNull($this->gradebook_grade($vrmakerspace, (int)$one->id));

        $data = grading_helper::template_data($vrmakerspace, $context, $gradable);
        $this->assertCount(2, $data['sculptures']);
        $this->assertSame('20.00', $data['maxgrade']);
        $this->assertTrue($data['sculptures'][0]['hasversion']);
        $this->assertStringContainsString('studio.php', $data['sculptures'][0]['viewurl']);
        $this->assertStringContainsString('/mod_vrmakerspace/snapshots/', $data['sculptures'][0]['snapshoturl']);
        $this->assertSame(fullname($one) . ', version 1', $data['sculptures'][0]['quickviewtitle']);
        $this->assertSame('', $data['sculptures'][1]['snapshoturl']);
        $this->assertFalse($data['sculptures'][1]['hasversion']);
        $this->assertSame(get_string('gradefor', 'vrmakerspace', fullname($one)), $data['sculptures'][0]['members'][0]['label']);
    }

    /**
     * Group work: every member who may make is graded; the group field gives all of them the same
     * grade, overriding their own fields; contributions show when tracked.
     */
    public function test_group_grading(): void {
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id, 'workmode' => session_manager::MODE_GROUP,
            'trackcontributions' => 1, 'grade' => 100]);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $context = \context_module::instance($cm->id);
        $teacher = $gen->create_and_enrol($course, 'editingteacher');
        $group = $gen->create_group(['courseid' => $course->id, 'name' => 'Otters']);
        $members = [];
        foreach ([1, 2, 3] as $n) {
            $members[$n] = $gen->create_and_enrol($course, 'student');
            $gen->create_group_member(['groupid' => $group->id, 'userid' => $members[$n]->id]);
        }
        // The teacher is in the group too, but cannot make: not graded.
        $gen->create_group_member(['groupid' => $group->id, 'userid' => $teacher->id]);
        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $session = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $group->id]);
        $maker->create_contribution($session, (int)$members[1]->id, 30, 300.0, 0.0);
        $maker->create_contribution($session, (int)$members[2]->id, 10, 100.0, 0.0);
        $this->setUser($teacher);

        $gradable = grading_helper::gradable($vrmakerspace, $cm, $context);
        $ids = array_map(fn($u) => (int)$u->id, $members);
        sort($ids);
        $this->assertSame($ids, $gradable[(int)$session->id]['userids']);

        $grades = [(int)$members[1]->id => '50', (int)$members[2]->id => '60', (int)$members[3]->id => ''];
        $result = grading_helper::save($vrmakerspace, $gradable, $grades, [(int)$session->id => '80'], (int)$teacher->id);
        $this->assertSame(3, $result['saved']);
        foreach ($members as $member) {
            $this->assertEquals(80.0, $this->gradebook_grade($vrmakerspace, (int)$member->id));
        }

        // Without the group field, each member's own field.
        $grades = [(int)$members[2]->id => '61'];
        grading_helper::save($vrmakerspace, $gradable, $grades, [(int)$session->id => ''], (int)$teacher->id);
        $this->assertEquals(61.0, $this->gradebook_grade($vrmakerspace, (int)$members[2]->id));
        $this->assertEquals(80.0, $this->gradebook_grade($vrmakerspace, (int)$members[1]->id));

        $data = grading_helper::template_data($vrmakerspace, $context, $gradable);
        $sculpture = $data['sculptures'][0];
        $this->assertTrue($sculpture['isgroup']);
        $this->assertSame('Otters', $sculpture['owner']);
        $this->assertSame(get_string('gradeallmembers', 'vrmakerspace', 'Otters'), $sculpture['grouplabel']);
        $this->assertTrue($sculpture['hascontributions']);
        $this->assertSame(['75.0%', '25.0%'], array_column($sculpture['contributions'], 'share'));
        $this->assertTrue($sculpture['hasmanagelinks']);
        $this->assertSame(['close', 'reset'], array_column($sculpture['managelinks'], 'action'));
    }

    /**
     * Separate groups: a teacher without access to all groups sees only their groups' pieces.
     */
    public function test_separate_groups(): void {
        global $DB;
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module(
            'vrmakerspace',
            ['course' => $course->id, 'workmode' => session_manager::MODE_GROUP],
            ['groupmode' => SEPARATEGROUPS]
        );
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $context = \context_module::instance($cm->id);
        $teacher = $gen->create_and_enrol($course, 'teacher');
        $mine = $gen->create_group(['courseid' => $course->id]);
        $theirs = $gen->create_group(['courseid' => $course->id]);
        $gen->create_group_member(['groupid' => $mine->id, 'userid' => $teacher->id]);
        $role = $DB->get_field('role', 'id', ['shortname' => 'teacher']);
        assign_capability('moodle/site:accessallgroups', CAP_PROHIBIT, $role, $context->id, true);
        accesslib_clear_all_caches_for_unit_testing();
        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $visible = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $mine->id]);
        $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $theirs->id]);
        $this->setUser($teacher);
        $this->assertFalse(has_capability('moodle/site:accessallgroups', $context));

        $this->assertSame([(int)$visible->id], array_keys(grading_helper::gradable($vrmakerspace, $cm, $context)));
    }

    /**
     * The activity page's list of pieces and the grading page make the same number of queries for many pieces as for
     * few (no query per piece), in individual and in group work.
     */
    public function test_queries_do_not_grow_with_pieces(): void {
        global $DB;
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $individual = $gen->create_module('vrmakerspace', ['course' => $course->id, 'grade' => 20, 'tutorial' => 1]);
        $group = $gen->create_module('vrmakerspace', ['course' => $course->id, 'grade' => 20,
            'workmode' => session_manager::MODE_GROUP, 'trackcontributions' => 1]);
        $teacher = $gen->create_and_enrol($course, 'editingteacher');
        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $add = function (int $count) use ($gen, $course, $individual, $group, $maker): void {
            for ($n = 0; $n < $count; $n++) {
                $student = $gen->create_and_enrol($course, 'student');
                $own = $maker->create_session(['vrmakerspaceid' => $individual->id, 'userid' => $student->id]);
                $maker->create_snapshot($own, (int)$student->id);
                $team = $gen->create_group(['courseid' => $course->id]);
                $gen->create_group_member(['groupid' => $team->id, 'userid' => $student->id]);
                $piece = $maker->create_session(['vrmakerspaceid' => $group->id, 'groupid' => $team->id]);
                $maker->create_snapshot($piece, (int)$student->id);
                $maker->create_contribution($piece, (int)$student->id, 5, 100.0, 10.0);
            }
        };
        $reads = function () use ($DB, $course, $individual, $group): array {
            $counts = [];
            foreach ([$individual, $group] as $vrmakerspace) {
                $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
                $context = \context_module::instance($cm->id);
                $names = [];
                $before = $DB->perf_get_reads();
                view_helper::all_pieces($vrmakerspace, $cm, $context, true, $names);
                $counts[] = $DB->perf_get_reads() - $before;
                $before = $DB->perf_get_reads();
                grading_helper::template_data($vrmakerspace, $context, grading_helper::gradable($vrmakerspace, $cm, $context));
                $counts[] = $DB->perf_get_reads() - $before;
            }
            return $counts;
        };
        $this->setUser($teacher);
        $add(2);
        $reads();
        $few = $reads();
        $add(5);
        $reads();
        $this->assertSame($few, $reads());
    }
}
