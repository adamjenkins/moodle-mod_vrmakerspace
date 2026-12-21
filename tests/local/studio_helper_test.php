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
 * Tests of the studio page helper: which piece opens, in which mode, with which configuration.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\studio_helper::class)]
final class studio_helper_test extends \advanced_testcase {
    /**
     * An activity with a student and a teacher.
     *
     * @param array $settings activity settings
     * @return array [\stdClass $vrmakerspace, \cm_info $cm, \context_module $context, \stdClass $student, \stdClass $teacher,
     *     \stdClass $course]
     */
    private function make_activity(array $settings = []): array {
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id] + $settings);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $student = $gen->create_and_enrol($course, 'student');
        $teacher = $gen->create_and_enrol($course, 'editingteacher');
        return [$vrmakerspace, $cm, \context_module::instance($cm->id), $student, $teacher, $course];
    }

    /**
     * Individual work: the student's own piece is created and opens in solo mode with the full config.
     */
    public function test_solo_config(): void {
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student] = $this->make_activity(['startmodel' => 'cube']);
        $this->setUser($student);

        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, 0, 0);
        $this->assertFalse($resolved['readonly']);
        $this->assertSame((int)$student->id, (int)$resolved['session']->userid);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);

        $this->assertSame('solo', $config['mode']);
        $this->assertSame((int)$cm->id, $config['cmid']);
        $this->assertSame((int)$resolved['session']->id, $config['sessionid']);
        $this->assertSame('cube', $config['model']);
        $this->assertSame('both', $config['methods']);
        $this->assertSame('', $config['snapshoturl']);
        $this->assertSame(0, $config['version']);
        $this->assertSame(1, $config['maxusers']);
        $this->assertFalse($config['trackcontributions']);
        $this->assertSame(60000, $config['autosavems']);
        $this->assertSame(30000, $config['contributionms']);
        $this->assertSame(['id' => (int)$student->id, 'name' => fullname($student)], $config['user']);
        $expected = '/mod/vrmakerspace/engine.php/' . get_config('mod_vrmakerspace', 'version') . '/worker.js';
        $this->assertStringContainsString($expected, $config['workerurl']);
        $this->assertStringContainsString('/mod/vrmakerspace/view.php?id=' . $cm->id, $config['backurl']);
        $this->assertSame(get_string('yoursculpture', 'vrmakerspace'), studio_helper::title(
            $resolved['session'],
            $context,
            (int)$student->id,
            null
        ));
    }

    /**
     * The studio is told the ways of making. A piece created before the teacher changed them gives way
     * to a starting model that suits them, and an uploaded model that has gone does the same.
     */
    public function test_methods_in_config(): void {
        global $DB;
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student] = $this->make_activity(['methods' => 'model', 'startmodel' => 'meshcube']);
        $this->setUser($student);
        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, 0, 0);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('model', $config['methods']);
        $this->assertSame('meshcube', $config['model']);

        $vrmakerspace->methods = 'sculpt';
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('sculpt', $config['methods']);
        $this->assertSame('lump', $config['model']);

        $vrmakerspace->methods = 'model';
        $DB->set_field('vrmakerspace_sessions', 'startmodel', 'upload', ['id' => $resolved['session']->id]);
        $resolved['session']->startmodel = 'upload';
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('meshcube', $config['model']);
        $vrmakerspace->methods = 'both';
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('lump', $config['model']);
    }

    /**
     * Which controls the template shows for each of the ways of making.
     */
    public function test_methods_context(): void {
        $keys = ['methods', 'cansculpt', 'canmodel', 'canmolecule', 'showmethodswitch', 'modelfirst', 'moleculefirst'];
        $context = fn(...$values): array => array_combine($keys, $values);
        $this->assertSame(
            $context('both', true, true, false, true, false, false),
            studio_helper::methods_context('both', 'lump')
        );
        $this->assertTrue(studio_helper::methods_context('both', 'meshcube')['modelfirst']);
        $this->assertSame(
            $context('sculpt', true, false, false, false, false, false),
            studio_helper::methods_context('sculpt', 'meshcube')
        );
        $this->assertSame(
            $context('model', false, true, false, false, true, false),
            studio_helper::methods_context('model', 'empty')
        );
        $this->assertSame(
            $context('molecule', false, false, true, false, false, true),
            studio_helper::methods_context('molecule', 'empty')
        );
        $this->assertSame(
            $context('all', true, true, true, true, false, false),
            studio_helper::methods_context('all', 'lump')
        );
        $this->assertTrue(studio_helper::methods_context('all', 'meshcube')['modelfirst']);
    }

    /**
     * Molecules: the task's formula reaches the studio in Hill order, only when the activity has molecules; ChemJax is
     * off when its filter is not installed or not on.
     */
    public function test_molecule_config(): void {
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student] = $this->make_activity(['methods' => 'all', 'moltarget' => 'O H6 C2']);
        $this->setUser($student);
        $this->assertSame('C2H6O', $vrmakerspace->moltarget);

        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, 0, 0);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('all', $config['methods']);
        $this->assertSame('C2H6O', $config['moltarget']);
        $this->assertSame(molecule::chemjax_active($context), $config['chemjax']);
        if (!class_exists('\\filter_chemjax\\text_filter')) {
            $this->assertFalse($config['chemjax']);
        }

        // A target left from before the ways of making changed does not reach a studio without molecules.
        $vrmakerspace->methods = 'both';
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('', $config['moltarget']);

        // Molecules only: the piece starts from nothing.
        [$molecules, $cm, $context, $student] = $this->make_activity(['methods' => 'molecule', 'startmodel' => 'lump']);
        $this->assertSame('empty', $molecules->startmodel);
        $resolved = studio_helper::resolve($molecules, $cm, $context, (int)$student->id, 0, 0);
        $config = studio_helper::config($molecules, $context, $student, $resolved);
        $this->assertSame(['molecule', 'empty', ''], [$config['methods'], $config['model'], $config['moltarget']]);
    }

    /**
     * Group work: pair (two people) or companion (the activity's maximum) mode, contributions tracked.
     */
    public function test_group_modes(): void {
        global $DB;
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student, , $course] = $this->make_activity(['workmode' => session_manager::MODE_GROUP,
            'trackcontributions' => 1]);
        $group = $this->getDataGenerator()->create_group(['courseid' => $course->id]);
        $this->getDataGenerator()->create_group_member(['groupid' => $group->id, 'userid' => $student->id]);
        $this->setUser($student);

        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, 0, 0);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('pair', $config['mode']);
        $this->assertSame(2, $config['maxusers']);
        $this->assertTrue($config['trackcontributions']);
        $this->assertSame((int)$group->id, (int)$resolved['session']->groupid);

        $DB->update_record('vrmakerspace', (object)['id' => $vrmakerspace->id, 'connectmode' => 'companion', 'maxusers' => 6]);
        $vrmakerspace = $DB->get_record('vrmakerspace', ['id' => $vrmakerspace->id]);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('companion', $config['mode']);
        $this->assertSame(6, $config['maxusers']);
    }

    /**
     * Read-only: an older version (with its own file URL), a closed piece, and a teacher.
     */
    public function test_read_only(): void {
        global $DB;
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student, $teacher] = $this->make_activity();
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $student->id]);
        $first = $maker->create_snapshot($session, (int)$student->id, 'one');
        $maker->create_snapshot($session, (int)$student->id, 'two');
        $this->setUser($student);

        // The latest version is the piece itself: editable.
        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, (int)$session->id, 2);
        $this->assertFalse($resolved['readonly']);

        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, (int)$session->id, 1);
        $this->assertTrue($resolved['readonly']);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('view', $config['mode']);
        $this->assertSame(1, $config['version']);
        $this->assertStringContainsString('/mod_vrmakerspace/snapshots/' . $first->id . '/', $config['snapshoturl']);
        $this->assertFalse($config['trackcontributions']);
        $this->assertSame(
            get_string('studiotitleversion', 'vrmakerspace', [
                'owner' => get_string('yoursculpture', 'vrmakerspace'),
                'version' => 1,
            ]),
            studio_helper::title($session, $context, (int)$student->id, $resolved['snapshot'])
        );

        session_manager::set_status($session, session_manager::STATUS_CLOSED);
        $this->assertTrue(studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, 0, 0)['readonly']);

        $this->setUser($teacher);
        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$teacher->id, (int)$session->id, 0);
        $this->assertTrue($resolved['readonly']);
        $this->assertSame(2, (int)$resolved['snapshot']->version);
        $this->assertSame(get_string('sculptureof', 'vrmakerspace', fullname($student)), studio_helper::title(
            $session,
            $context,
            (int)$teacher->id,
            null
        ));
        $this->assertSame(1, $DB->count_records('vrmakerspace_sessions'));
    }

    /**
     * Refused: another student's piece, a session of another activity, a missing version, a
     * group-work student without a group.
     */
    public function test_refusals(): void {
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student, , $course] = $this->make_activity();
        $other = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $student->id]);

        $this->setUser($other);
        try {
            studio_helper::resolve($vrmakerspace, $cm, $context, (int)$other->id, (int)$session->id, 0);
            $this->fail('Another student opened the piece');
        } catch (\required_capability_exception $e) {
            $this->assertSame('nopermissions', $e->errorcode);
        }

        [$othervrmakerspace, $othercm, $othercontext] = $this->make_activity();
        $this->setUser($student);
        try {
            studio_helper::resolve($othervrmakerspace, $othercm, $othercontext, (int)$student->id, (int)$session->id, 0);
            $this->fail('A session of another activity opened');
        } catch (\moodle_exception $e) {
            $this->assertSame('invalidsession', $e->errorcode);
        }
        try {
            studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, (int)$session->id, 4);
            $this->fail('A missing version opened');
        } catch (\moodle_exception $e) {
            $this->assertSame('invalidversion', $e->errorcode);
        }

        [$groupwork, $groupcm, $groupcontext, $loner] = $this->make_activity(['workmode' => session_manager::MODE_GROUP]);
        $this->setUser($loner);
        try {
            studio_helper::resolve($groupwork, $groupcm, $groupcontext, (int)$loner->id, 0, 0);
            $this->fail('A student without a group got a piece');
        } catch (\moodle_exception $e) {
            $this->assertSame('nogroup', $e->errorcode);
        }
    }

    /**
     * Tutorial mode: the studio gets the tour's configuration while the piece can be worked on, never
     * otherwise; group settings give way to individual work.
     */
    public function test_tutorial_config(): void {
        $this->resetAfterTest();
        [$vrmakerspace, $cm, $context, $student, $teacher] = $this->make_activity(['tutorial' => 1, 'methods' => 'model',
            'startmodel' => 'meshcube', 'workmode' => 1]);
        $this->setUser($student);
        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$student->id, 0, 0);
        $config = studio_helper::config($vrmakerspace, $context, $student, $resolved);
        $this->assertSame('solo', $config['mode']);
        $this->assertTrue($config['tutorial']['enabled']);
        $this->assertSame(tutorial::applicable_steps('model'), $config['tutorial']['steps']);
        $this->assertSame([], $config['tutorial']['done']);
        // No AI for the tutor here (the tutor's AI is off and the test site has no provider): no Ask box, and the voice is
        // off unless the activity turns it on (the owner's rule: no AI-only feature without an AI).
        $this->assertFalse($config['tutorial']['canask']);
        $this->assertFalse($config['tutorial']['ai']);
        $this->assertSame([], $config['tutorial']['voice']['listen']);
        $this->assertSame([], $config['tutorial']['voice']['speak']);
        $this->assertSame(tutorial::speech_language(), $config['tutorial']['voice']['language']);
        $this->assertContains($config['tutorial']['voice']['voicename'], ['female', 'male']);

        // The teacher looking at the student's piece: read-only, no tour.
        $this->setUser($teacher);
        $resolved = studio_helper::resolve($vrmakerspace, $cm, $context, (int)$teacher->id, (int)$resolved['session']->id, 0);
        $config = studio_helper::config($vrmakerspace, $context, $teacher, $resolved);
        $this->assertTrue($config['readonly']);
        $this->assertArrayNotHasKey('tutorial', $config);

        [$plain, $plaincm, $plaincontext, $other] = $this->make_activity();
        $this->setUser($other);
        $resolved = studio_helper::resolve($plain, $plaincm, $plaincontext, (int)$other->id, 0, 0);
        $this->assertArrayNotHasKey('tutorial', studio_helper::config($plain, $plaincontext, $other, $resolved));
    }
}
