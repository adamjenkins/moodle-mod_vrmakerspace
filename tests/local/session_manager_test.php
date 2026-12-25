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
 * Tests of the piece and version data layer.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\session_manager::class)]
final class session_manager_test extends \advanced_testcase {
    /**
     * A course with an activity and its context.
     *
     * @param int $workmode session_manager::MODE_*
     * @return array [\stdClass $course, \stdClass $vrmakerspace, \cm_info $cm, \context_module $context]
     */
    private function make_activity(int $workmode = session_manager::MODE_INDIVIDUAL): array {
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', [
            'course' => $course->id,
            'workmode' => $workmode,
            'startmodel' => 'sphere',
        ]);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        return [$course, $vrmakerspace, $cm, \context_module::instance($cm->id)];
    }

    /**
     * Individual work: one session per user, created once, with the activity's starting model.
     */
    public function test_individual_session_created_once(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, $cm] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');

        $first = session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$user->id);
        $second = session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$user->id);

        $this->assertEquals($first->id, $second->id);
        $this->assertSame(0, (int)$first->groupid);
        $this->assertSame((int)$user->id, (int)$first->userid);
        $this->assertSame('sphere', $first->startmodel);
        $this->assertSame(1, $DB->count_records('vrmakerspace_sessions', ['vrmakerspaceid' => $vrmakerspace->id]));
    }

    /**
     * Group work: the group's session for members, none for a user outside every group or a foreign group.
     */
    public function test_group_session_needs_membership(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, $cm] = $this->make_activity(session_manager::MODE_GROUP);
        $member = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $other = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $outsider = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $group = $this->getDataGenerator()->create_group(['courseid' => $course->id]);
        $othergroup = $this->getDataGenerator()->create_group(['courseid' => $course->id]);
        $this->getDataGenerator()->create_group_member(['groupid' => $group->id, 'userid' => $member->id]);
        $this->getDataGenerator()->create_group_member(['groupid' => $group->id, 'userid' => $other->id]);

        $session = session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$member->id);
        $this->assertSame((int)$group->id, (int)$session->groupid);
        $this->assertSame(0, (int)$session->userid);
        $this->assertEquals($session->id, session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$other->id)->id);

        $this->assertNull(session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$outsider->id));
        $this->assertNull(session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$member->id, (int)$othergroup->id));
    }

    /**
     * A session id of another activity is refused.
     */
    public function test_get_session_refuses_other_activity(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace] = $this->make_activity();
        [, $othervrmakerspace] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($othervrmakerspace, 0, (int)$user->id);

        $this->expectException(\moodle_exception::class);
        $this->expectExceptionMessage(get_string('invalidsession', 'mod_vrmakerspace'));
        session_manager::get_session((int)$session->id, $vrmakerspace);
    }

    /**
     * Who may view and make: owners make while open, teachers only view, other students neither.
     */
    public function test_access_rules(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $owner = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $teacher = $this->getDataGenerator()->create_and_enrol($course, 'editingteacher');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$owner->id);

        $this->assertTrue(session_manager::can_view($session, $context, (int)$owner->id));
        $this->assertTrue(session_manager::can_make($session, $context, (int)$owner->id));
        $this->assertFalse(session_manager::can_view($session, $context, (int)$student->id));
        $this->assertFalse(session_manager::can_make($session, $context, (int)$student->id));
        $this->assertTrue(session_manager::can_view($session, $context, (int)$teacher->id));
        $this->assertFalse(session_manager::can_make($session, $context, (int)$teacher->id));

        $DB->set_field('vrmakerspace_sessions', 'status', session_manager::STATUS_CLOSED, ['id' => $session->id]);
        $session = $DB->get_record('vrmakerspace_sessions', ['id' => $session->id]);
        $this->assertTrue(session_manager::can_view($session, $context, (int)$owner->id));
        $this->assertFalse(session_manager::can_make($session, $context, (int)$owner->id));
    }

    /**
     * The data generator.
     *
     * @return \mod_vrmakerspace_generator
     */
    private function generator(): \mod_vrmakerspace_generator {
        return $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
    }

    /**
     * Saving numbers the versions and stores each as a file holding exactly the bytes sent; the
     * operation count comes from the header.
     */
    public function test_save_snapshot_versions_and_files(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $one = $this->generator()->snapshot_data('one', 3);
        $two = $this->generator()->snapshot_data('two', 7);

        $first = session_manager::save_snapshot($session, $context, (int)$user->id, $one);
        $second = session_manager::save_snapshot($session, $context, (int)$user->id, $two);

        $this->assertSame(1, (int)$first->version);
        $this->assertSame(2, (int)$second->version);
        $this->assertSame($two, session_manager::get_snapshot_file($second, $context)->get_content());
        $this->assertSame($one, session_manager::get_snapshot_file($first, $context)->get_content());
        $this->assertSame(7, (int)session_manager::get_latest_snapshot((int)$session->id)->opcount);
        $this->assertSame([1, 2], array_map(
            fn($s) => (int)$s->version,
            array_values(session_manager::get_snapshots((int)$session->id))
        ));
        $this->assertSame(1, (int)session_manager::get_snapshot_by_version((int)$session->id, 1)->version);
        $this->assertNull(session_manager::get_snapshot_by_version((int)$session->id, 3));
    }

    /**
     * Separate groups: a teacher without access to all groups sees only the pieces of their own groups and of those
     * groups' members, on every direct path (can_view) as in the lists (visible_sessions); one with it sees all.
     */
    public function test_can_view_separate_groups(): void {
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '', 'groupmode' => SEPARATEGROUPS, 'groupmodeforce' => 1]);
        $solo = $gen->create_module('vrmakerspace', ['course' => $course->id, 'startmodel' => 'sphere']);
        $team = $gen->create_module('vrmakerspace', ['course' => $course->id, 'startmodel' => 'sphere',
            'workmode' => session_manager::MODE_GROUP]);
        $groupa = $gen->create_group(['courseid' => $course->id]);
        $groupb = $gen->create_group(['courseid' => $course->id]);
        $ana = $gen->create_and_enrol($course, 'student');
        $ben = $gen->create_and_enrol($course, 'student');
        $teacher = $gen->create_and_enrol($course, 'teacher');
        $editor = $gen->create_and_enrol($course, 'editingteacher');
        $gen->create_group_member(['groupid' => $groupa->id, 'userid' => $ana->id]);
        $gen->create_group_member(['groupid' => $groupb->id, 'userid' => $ben->id]);
        $gen->create_group_member(['groupid' => $groupa->id, 'userid' => $teacher->id]);
        $maker = $this->generator();
        $anapiece = $maker->create_session(['vrmakerspaceid' => $solo->id, 'userid' => $ana->id]);
        $benpiece = $maker->create_session(['vrmakerspaceid' => $solo->id, 'userid' => $ben->id]);
        $piecea = $maker->create_session(['vrmakerspaceid' => $team->id, 'groupid' => $groupa->id]);
        $pieceb = $maker->create_session(['vrmakerspaceid' => $team->id, 'groupid' => $groupb->id]);
        $solocontext = \context_module::instance($solo->cmid);
        $teamcontext = \context_module::instance($team->cmid);

        // A non-editing teacher in group A (no moodle/site:accessallgroups).
        $this->assertTrue(session_manager::can_view($anapiece, $solocontext, (int)$teacher->id));
        $this->assertFalse(session_manager::can_view($benpiece, $solocontext, (int)$teacher->id));
        $this->assertTrue(session_manager::can_view($piecea, $teamcontext, (int)$teacher->id));
        $this->assertFalse(session_manager::can_view($pieceb, $teamcontext, (int)$teacher->id));
        $this->setUser($teacher);
        $cm = get_fast_modinfo($course)->get_cm($team->cmid);
        $this->assertSame([(int)$piecea->id], array_keys(view_helper::visible_sessions($team, $cm, $teamcontext)));

        // The owners still see their own; an editing teacher (access to all groups) sees everything.
        $this->assertTrue(session_manager::can_view($benpiece, $solocontext, (int)$ben->id));
        $this->assertTrue(session_manager::can_view($pieceb, $teamcontext, (int)$ben->id));
        $this->assertFalse(session_manager::can_view($pieceb, $teamcontext, (int)$ana->id));
        $this->assertTrue(session_manager::can_view($benpiece, $solocontext, (int)$editor->id));
        $this->assertTrue(session_manager::can_view($pieceb, $teamcontext, (int)$editor->id));

        // Visible groups: the teacher sees every piece.
        $visible = $gen->create_course(['summary' => '', 'groupmode' => VISIBLEGROUPS, 'groupmodeforce' => 1]);
        $open = $gen->create_module('vrmakerspace', ['course' => $visible->id, 'startmodel' => 'sphere']);
        $gen->enrol_user($teacher->id, $visible->id, 'teacher');
        $gen->enrol_user($ben->id, $visible->id, 'student');
        $openpiece = $maker->create_session(['vrmakerspaceid' => $open->id, 'userid' => $ben->id]);
        $this->assertTrue(session_manager::can_view($openpiece, \context_module::instance($open->cmid), (int)$teacher->id));
    }

    /**
     * Saves a moment after the same user's newest version update it rather than adding one; a version older than the
     * interval, or the first version, is never overwritten; beyond MAX_VERSIONS the oldest go, never the first.
     */
    public function test_save_interval_and_version_cap(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $maker = $this->generator();

        $first = session_manager::save_snapshot($session, $context, (int)$user->id, $maker->snapshot_data('one', 1));
        $second = session_manager::save_snapshot($session, $context, (int)$user->id, $maker->snapshot_data('two', 2));
        $third = session_manager::save_snapshot($session, $context, (int)$user->id, $maker->snapshot_data('three', 3));
        $this->assertSame([1, 2, 2], [(int)$first->version, (int)$second->version, (int)$third->version]);
        $this->assertSame(2, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $session->id]));
        // The newest work is kept, in version 2; version 1 is untouched.
        $this->assertSame(
            $maker->snapshot_data('three', 3),
            session_manager::get_snapshot_file(session_manager::get_snapshot_by_version((int)$session->id, 2), $context)
                ->get_content()
        );
        $this->assertSame($maker->snapshot_data('one', 1), session_manager::get_snapshot_file($first, $context)->get_content());
        $this->assertSame(3, (int)session_manager::get_latest_snapshot((int)$session->id)->opcount);

        // After the interval, a new version.
        $past = time() - session_manager::MIN_VERSION_INTERVAL;
        $DB->set_field('vrmakerspace_snapshots', 'timecreated', $past, ['id' => $second->id]);
        $fourth = session_manager::save_snapshot($session, $context, (int)$user->id, $maker->snapshot_data('four', 4));
        $this->assertSame(3, (int)$fourth->version);
        $DB->set_field('vrmakerspace_snapshots', 'timecreated', $past, ['id' => $fourth->id]);

        // Up to the cap and one more: the oldest after the first goes, with its file.
        for ($i = 4; $i <= session_manager::MAX_VERSIONS + 1; $i++) {
            $maker->create_snapshot($session, (int)$user->id, 'v' . $i, $i);
        }
        $versions = array_map(fn($s) => (int)$s->version, array_values(session_manager::get_snapshots((int)$session->id)));
        $this->assertCount(session_manager::MAX_VERSIONS, $versions);
        $this->assertSame(1, $versions[0]);
        $this->assertSame(3, $versions[1]);
        $this->assertSame(session_manager::MAX_VERSIONS + 1, end($versions));
        $this->assertSame([], get_file_storage()->get_area_files(
            $context->id,
            'mod_vrmakerspace',
            session_manager::FILEAREA,
            (int)$second->id,
            'id',
            false
        ));
    }

    /**
     * Data without the magic number is refused, and nothing is stored.
     */
    public function test_save_snapshot_refuses_foreign_data(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);

        try {
            $bytes = '<html>not a piece</html>' . str_repeat(' ', 600);
            session_manager::save_snapshot($session, $context, (int)$user->id, $bytes);
            $this->fail('Foreign data was accepted');
        } catch (\moodle_exception $e) {
            $this->assertSame('snapshotinvalid', $e->errorcode);
        }
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots'));
    }

    /**
     * Header checks: a valid header passes and returns its fields; each broken field is refused.
     *
     * @param int $offset byte offset of the field to change
     * @param string $bytes the new bytes
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('broken_header_provider')]
    public function test_validate_snapshot_refuses_broken_header(int $offset, string $bytes): void {
        $this->resetAfterTest();
        $data = $this->generator()->snapshot_data('x', 9);
        $header = session_manager::validate_snapshot($data);
        $this->assertSame(9, $header['seq']);
        $this->assertSame([8, 8, 8], [$header['nx'], $header['ny'], $header['nz']]);

        $broken = substr_replace($data, $bytes, $offset, strlen($bytes));
        $this->expectException(\moodle_exception::class);
        $this->expectExceptionMessage(get_string('snapshotinvalid', 'mod_vrmakerspace'));
        session_manager::validate_snapshot($broken);
    }

    /**
     * Broken header fields: offset and replacement bytes.
     *
     * @return array
     */
    public static function broken_header_provider(): array {
        return [
            'magic' => [0, 'VRSX'],
            'format version 0' => [4, pack('v', 0)],
            'format version 3' => [4, pack('v', 3)],
            'unknown flag' => [6, pack('v', 2)],
            'grid too small' => [8, pack('v', 4)],
            'grid too large' => [10, pack('v', 300)],
            'grid not matching the payload' => [12, pack('v', 9)],
            'voxel too small' => [16, pack('g', 0.0001)],
            'voxel too large' => [16, pack('g', 0.5)],
            'band not positive' => [20, pack('g', 0.0)],
            'payload length wrong' => [44, pack('V', 511)],
            'grid length not one byte per voxel' => [48, pack('V', 511)],
            'grid length past the end' => [48, pack('V', 100000)],
            'grid length empty' => [48, pack('V', 0)],
        ];
    }

    /**
     * A snapshot of a 128-voxel grid with the given format version, flags and payload.
     *
     * @param int $version the format version
     * @param int $flags the header flags
     * @param string $payload the payload
     * @return string
     */
    private function snapshot_file(int $version, int $flags, string $payload): string {
        return session_manager::SNAPSHOT_MAGIC . pack('vvvvvv', $version, $flags, 128, 128, 128, 0) . pack('g', 0.004)
            . pack('g', 0.012) . pack('V', 42) . '0123456789abcdef' . pack('V', strlen($payload)) . $payload;
    }

    /**
     * Both format versions pass: version 2 with its mesh section (even an empty one, which the studio
     * refuses when it parses the file), version 1 with the grid alone.
     */
    public function test_validate_snapshot_accepts_both_versions(): void {
        $this->resetAfterTest();
        $generator = $this->generator();

        $header = session_manager::validate_snapshot($generator->snapshot_data('x', 9));
        $this->assertSame(session_manager::SNAPSHOT_VERSION, $header['version']);
        $this->assertSame(512, $header['gridlength']);
        $this->assertSame(512 + 4 + strlen('{"v":[],"f":[],"s":[]}'), $header['length']);

        $old = $generator->snapshot_data('x', 9, 8, session_manager::SNAPSHOT_VERSION_CLAY);
        $header = session_manager::validate_snapshot($old);
        $this->assertSame(session_manager::SNAPSHOT_VERSION_CLAY, $header['version']);
        $this->assertSame(512, $header['gridlength']);
        $this->assertSame(512, $header['length']);

        $sections = pack('V', 4) . 'gridmesh';
        $header = session_manager::validate_snapshot($this->snapshot_file(2, 1, $sections));
        $this->assertSame(1, $header['flags']);
        $this->assertSame(4, $header['gridlength']);
        $this->assertSame(12, $header['length']);

        $header = session_manager::validate_snapshot($this->snapshot_file(2, 1, pack('V', 4) . 'grid'));
        $this->assertSame(4, $header['gridlength']);
    }

    /**
     * A version 2 payload needs its grid length, and that length must fit in the payload.
     *
     * @param int $flags the header flags
     * @param string $payload the payload
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('broken_sections_provider')]
    public function test_validate_snapshot_refuses_broken_sections(int $flags, string $payload): void {
        $this->resetAfterTest();
        $this->expectException(\moodle_exception::class);
        $this->expectExceptionMessage(get_string('snapshotinvalid', 'mod_vrmakerspace'));
        session_manager::validate_snapshot($this->snapshot_file(2, $flags, $payload));
    }

    /**
     * Broken version 2 payloads: flags and payload.
     *
     * @return array
     */
    public static function broken_sections_provider(): array {
        return [
            'too short for a grid length' => [1, 'abc'],
            'only a grid length' => [1, pack('V', 0)],
            'grid past the end' => [1, pack('V', 5) . 'grid'],
            'uncompressed grid of the wrong size' => [0, pack('V', 4) . 'gridmesh'],
        ];
    }

    /**
     * Saving a version 2 file keeps it whole, with the header's sequence number as its operation count.
     */
    public function test_save_snapshot_keeps_the_mesh(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $data = $this->generator()->snapshot_data('mesh', 11);

        $snapshot = session_manager::save_snapshot($session, $context, (int)$user->id, $data);

        $this->assertSame(11, (int)$snapshot->opcount);
        $this->assertSame($data, session_manager::get_snapshot_file($snapshot, $context)->get_content());
    }

    /**
     * Ways of making: unknown values become both; each starting model is allowed as the form says, and
     * one that does not suit gives way to the polygon cube (modelling only) or the clay lump.
     */
    public function test_methods_and_start_models(): void {
        $this->assertSame('model', session_manager::clean_methods('model'));
        $this->assertSame('sculpt', session_manager::clean_methods('sculpt'));
        $this->assertSame('both', session_manager::clean_methods('both'));
        $this->assertSame('both', session_manager::clean_methods('telepathy'));
        $this->assertSame('both', session_manager::methods((object)[]));
        $this->assertSame('sculpt', session_manager::methods((object)['methods' => 'sculpt']));
        $this->assertSame('meshcube', session_manager::clean_start_model('meshcube'));

        foreach (session_manager::START_MODELS as $model) {
            $this->assertTrue(session_manager::start_model_allowed('both', $model), $model);
            $this->assertSame($model !== 'meshcube', session_manager::start_model_allowed('sculpt', $model), $model);
            $this->assertSame(
                $model === 'meshcube' || $model === 'empty',
                session_manager::start_model_allowed('model', $model),
                $model
            );
        }
        $this->assertFalse(session_manager::start_model_allowed('both', 'teapot'));

        $this->assertSame('meshcube', session_manager::start_model_for_methods('model', 'lump'));
        $this->assertSame('meshcube', session_manager::start_model_for_methods('model', 'upload'));
        $this->assertSame('empty', session_manager::start_model_for_methods('model', 'empty'));
        $this->assertSame('lump', session_manager::start_model_for_methods('sculpt', 'meshcube'));
        $this->assertSame('upload', session_manager::start_model_for_methods('sculpt', 'upload'));
        $this->assertSame('meshcube', session_manager::start_model_for_methods('both', 'meshcube'));
    }

    /**
     * A new piece takes the activity's polygon cube as its starting model.
     */
    public function test_session_starts_from_the_polygon_cube(): void {
        $this->resetAfterTest();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', [
            'course' => $course->id,
            'methods' => 'model',
            'startmodel' => 'meshcube',
        ]);
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $this->assertSame('meshcube', $session->startmodel);
    }

    /**
     * A compressed payload may have any length, as long as the header says it.
     */
    public function test_validate_snapshot_accepts_compressed(): void {
        $this->resetAfterTest();
        $payload = 'compressed bytes';
        $data = session_manager::SNAPSHOT_MAGIC . pack('vvvvvv', 1, 1, 128, 128, 128, 0) . pack('g', 0.004)
            . pack('g', 0.012) . pack('V', 42) . '0123456789abcdef' . pack('V', strlen($payload)) . $payload;
        $header = session_manager::validate_snapshot($data);
        $this->assertSame(1, $header['flags']);
        $this->assertSame(42, $header['seq']);
        $this->assertSame('0123456789abcdef', $header['epoch']);
    }

    /**
     * Data over the size limit is refused, and nothing is stored.
     */
    public function test_save_snapshot_refuses_oversize(): void {
        global $DB;
        $this->resetAfterTest();
        $data = $this->generator()->snapshot_data();
        set_config('maxsnapshotsize', strlen($data) - 1, 'mod_vrmakerspace');
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);

        try {
            session_manager::save_snapshot($session, $context, (int)$user->id, $data);
            $this->fail('Oversize data was accepted');
        } catch (\moodle_exception $e) {
            $this->assertSame('snapshottoolarge', $e->errorcode);
        }
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots'));
        // Exactly at the limit is accepted.
        set_config('maxsnapshotsize', strlen($data), 'mod_vrmakerspace');
        session_manager::save_snapshot($session, $context, (int)$user->id, $data);
        $this->assertSame(1, $DB->count_records('vrmakerspace_snapshots'));
    }

    /**
     * Closing and reopening change the status; another status is refused.
     */
    public function test_set_status(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);

        session_manager::set_status($session, session_manager::STATUS_CLOSED);
        $status = (int)$DB->get_field('vrmakerspace_sessions', 'status', ['id' => $session->id]);
        $this->assertSame(session_manager::STATUS_CLOSED, $status);
        session_manager::set_status($session, session_manager::STATUS_OPEN);
        $status = (int)$DB->get_field('vrmakerspace_sessions', 'status', ['id' => $session->id]);
        $this->assertSame(session_manager::STATUS_OPEN, $status);

        $this->expectException(\moodle_exception::class);
        $this->expectExceptionMessage(get_string('invalidstatus', 'mod_vrmakerspace'));
        session_manager::set_status($session, 5);
    }

    /**
     * The manage actions: close, reopen, and reset (versions, files, contributions and connections go;
     * the piece and other pieces stay); an unknown action is refused.
     */
    public function test_manage_actions(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $one = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $two = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = $this->generator()->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $one->id]);
        $other = $this->generator()->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $two->id]);
        $this->generator()->create_snapshot($session, (int)$one->id, 'a');
        $this->generator()->create_snapshot($session, (int)$one->id, 'b');
        $kept = $this->generator()->create_snapshot($other, (int)$two->id, 'c');
        $this->generator()->create_contribution($session, (int)$one->id, 5, 10.0, 2.0);

        $this->assertSame('managedone_close', session_manager::manage($session, $context, 'close'));
        $status = (int)$DB->get_field('vrmakerspace_sessions', 'status', ['id' => $session->id]);
        $this->assertSame(session_manager::STATUS_CLOSED, $status);
        $this->assertSame('managedone_reopen', session_manager::manage($session, $context, 'reopen'));
        $status = (int)$DB->get_field('vrmakerspace_sessions', 'status', ['id' => $session->id]);
        $this->assertSame(session_manager::STATUS_OPEN, $status);

        $this->assertSame('managedone_reset', session_manager::manage($session, $context, 'reset'));
        $this->assertTrue($DB->record_exists('vrmakerspace_sessions', ['id' => $session->id]));
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $session->id]));
        $this->assertSame(0, $DB->count_records('vrmakerspace_contrib', ['sessionid' => $session->id]));
        $fs = get_file_storage();
        $files = $fs->get_area_files($context->id, 'mod_vrmakerspace', session_manager::FILEAREA, false, 'itemid', false);
        $this->assertSame([(int)$kept->id], array_values(array_map(fn($f) => (int)$f->get_itemid(), $files)));

        $this->expectException(\moodle_exception::class);
        $this->expectExceptionMessage(get_string('invalidaction', 'mod_vrmakerspace'));
        session_manager::manage($session, $context, 'explode');
    }

    /**
     * Deleting sessions removes their versions and files and leaves other sessions alone.
     */
    public function test_delete_sessions(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $one = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $two = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $s1 = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $one->id]);
        $s2 = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $two->id]);
        $generator->create_snapshot($s1, (int)$one->id);
        $kept = $generator->create_snapshot($s2, (int)$two->id);
        $generator->create_contribution($s1, (int)$one->id, 1, 1.0, 0.0);
        $generator->create_contribution($s2, (int)$two->id, 1, 1.0, 0.0);
        foreach ([$s1, $s2] as $session) {
            $key = pair_manager::new_peerkey();
            $DB->insert_record('vrmakerspace_peers', (object)['sessionid' => $session->id, 'userid' => $session->userid,
                'peerkey' => $key, 'role' => 'host', 'lastseen' => time(), 'timecreated' => time()]);
            $DB->insert_record('vrmakerspace_signals', (object)['sessionid' => $session->id, 'frompeerkey' => $key,
                'topeerkey' => pair_manager::new_peerkey(), 'fromuserid' => $session->userid, 'payload' => '{}',
                'timecreated' => time()]);
        }

        session_manager::delete_sessions([$s1], $context);

        $this->assertFalse($DB->record_exists('vrmakerspace_sessions', ['id' => $s1->id]));
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $s1->id]));
        foreach (['vrmakerspace_contrib', 'vrmakerspace_peers', 'vrmakerspace_signals'] as $table) {
            $this->assertSame(0, $DB->count_records($table, ['sessionid' => $s1->id]), $table);
            $this->assertSame(1, $DB->count_records($table, ['sessionid' => $s2->id]), $table);
        }
        $files = get_file_storage()->get_area_files(
            $context->id,
            'mod_vrmakerspace',
            session_manager::FILEAREA,
            false,
            'itemid',
            false
        );
        $this->assertSame([(int)$kept->id], array_values(array_map(fn($f) => (int)$f->get_itemid(), $files)));
    }

    /**
     * The connection of group work: a known value, or pair.
     */
    public function test_connection(): void {
        $this->assertSame('pair', session_manager::connection((object)['connectmode' => 'pair']));
        $this->assertSame('companion', session_manager::connection((object)['connectmode' => 'companion']));
        $this->assertSame('pair', session_manager::connection((object)['connectmode' => 'carrier pigeon']));
        $this->assertSame('pair', session_manager::connection((object)[]));
        $this->assertTrue(session_manager::is_group_work((object)['workmode' => session_manager::MODE_GROUP]));
        $this->assertFalse(session_manager::is_group_work((object)['workmode' => session_manager::MODE_INDIVIDUAL]));
    }

    /**
     * Saving data identical to the latest version returns that version instead of adding one.
     */
    public function test_save_snapshot_skips_identical_data(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $user->id]);

        $first = $generator->create_snapshot($session, (int)$user->id, 'same', 5);
        $again = $generator->create_snapshot($session, (int)$user->id, 'same', 5);
        $other = $generator->create_snapshot($session, (int)$user->id, 'changed', 6);

        $this->assertEquals($first->id, $again->id);
        $this->assertSame(2, (int)$other->version);
        $this->assertSame(2, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $session->id]));
    }

    /**
     * A save that fails inside its transaction (here the file store refuses the file) rolls it back: no version row is
     * left and no transaction stays open for a caller that catches the error.
     */
    public function test_failed_save_rolls_back(): void {
        global $DB;
        $this->resetAfterTest();
        $this->preventResetByRollback();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id]);
        $student = $gen->create_and_enrol($course, 'student');
        $context = \context_module::instance($vrmakerspace->cmid);
        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $session = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $student->id]);
        // The id the next version gets, and a file already where its file would go.
        $probe = $DB->insert_record('vrmakerspace_snapshots', (object)['sessionid' => 0, 'version' => 0, 'userid' => 0,
            'opcount' => 0, 'filesize' => 0, 'timecreated' => 0]);
        $DB->delete_records('vrmakerspace_snapshots', ['id' => $probe]);
        get_file_storage()->create_file_from_string(['contextid' => $context->id, 'component' => 'mod_vrmakerspace',
            'filearea' => session_manager::FILEAREA, 'itemid' => $probe + 1, 'filepath' => '/',
            'filename' => 'piece-v1.vrsc'], 'in the way');

        try {
            session_manager::save_snapshot($session, $context, (int)$student->id, $maker->snapshot_data());
            $this->fail('The save did not fail.');
        } catch (\stored_file_creation_exception $e) {
            $this->assertFalse($DB->is_transaction_started());
        }
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $session->id]));
    }

    /**
     * A mesh section no studio can have written is refused when it is saved, and nothing is stored.
     *
     * @param string $mesh the mesh document
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('impossible_mesh_provider')]
    public function test_save_snapshot_refuses_impossible_mesh(string $mesh): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $data = $this->generator()->snapshot_data_with_mesh($mesh, 'deflate-raw');
        try {
            session_manager::save_snapshot($session, $context, (int)$user->id, $data);
            $this->fail('The file was accepted');
        } catch (\moodle_exception $e) {
            $this->assertSame('snapshotinvalid', $e->errorcode);
        }
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots'));
    }

    /**
     * Mesh documents outside what a piece can hold.
     *
     * @return array
     */
    public static function impossible_mesh_provider(): array {
        $wrap = fn(string $rows) => '{"v":[],"f":[],"s":[' . rtrim($rows, ',') . ']}';
        return [
            'too many lists' => [$wrap(str_repeat('[1],', 200000))],
            'too many texts' => [$wrap(str_repeat('"ab",', 200000))],
            'too many objects' => [$wrap(str_repeat('{"a":1},', 1000))],
            'a list with a gap' => [$wrap('["u1","v",[1,,2]]')],
            'too many people' => [$wrap(str_repeat('["u1","v",[1]],', 4097))],
            'a face of two corners' => ['{"v":[[1,0,0,0],[2,0,0,0]],"f":[[1,[1,2]]],"s":[]}'],
            'a broken end' => ['{"v":[],"f":[],"s":[]'],
            'something after the end' => [$wrap('') . str_repeat(' ', 20000000)],
            'too deep' => [$wrap(str_repeat('[', 50) . str_repeat(']', 50))],
            'too many points' => ['{"v":[' . rtrim(str_repeat('[1,0,0,0],', 20001), ',') . '],"f":[],"s":[]}'],
            'not JSON' => ['not a mesh'],
            'no selections' => ['{"v":[],"f":[]}'],
        ];
    }

    /**
     * The largest mesh a studio can make is saved: 20,000 points and faces, and everything selected by a class of 30.
     */
    public function test_save_snapshot_accepts_the_largest_mesh(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $base = 9007199254000000;
        $ids = range($base, $base + 19999);
        $edges = array_merge($ids, $ids, $ids, $ids);
        $mesh = json_encode([
            'v' => array_map(fn($id) => [$id, -0.12345, 0.12345, -0.39999], $ids),
            'f' => array_map(fn($n) => [$ids[$n], [$ids[$n], $ids[($n + 1) % 20000], $ids[($n + 2) % 20000],
                $ids[($n + 3) % 20000]]], array_keys($ids)),
            's' => array_map(fn($n) => ['u' . $n, 'e', $edges], range(1, 30)),
        ]);
        $data = $this->generator()->snapshot_data_with_mesh($mesh, 'deflate-raw');
        $snapshot = session_manager::save_snapshot($session, $context, (int)$user->id, $data);
        $this->assertSame($data, session_manager::get_snapshot_file($snapshot, $context)->get_content());
        $this->assertSame([['e', $edges]], session_manager::author_selections($data, ['u3']));
        $without = session_manager::snapshot_without_author($data, 'u3');
        $this->assertSame([], session_manager::author_selections($without, ['u3']));
        $this->assertSame([['e', $edges]], session_manager::author_selections($without, ['u30']));
    }

    /**
     * A stored file that would take too much memory is not decoded by any of its readers, and the mesh part of it is
     * emptied when people are taken out; the clay stays.
     */
    public function test_overfull_mesh_is_not_decoded(): void {
        $this->resetAfterTest();
        $data = $this->generator()->snapshot_data_with_mesh($this->generator()->overfull_mesh('u5'), 'deflate-raw');
        $readers = [
            'grading page' => fn() => \mod_vrmakerspace\local\molecule::from_snapshot($data),
            'export' => fn() => session_manager::author_selections($data, ['u5']),
            'deletion' => fn() => session_manager::snapshot_without_author($data, 'u5'),
        ];
        $results = [];
        foreach ($readers as $name => $reader) {
            gc_collect_cycles();
            memory_reset_peak_usage();
            $before = memory_get_usage();
            $results[$name] = $reader();
            $used = (int)round((memory_get_peak_usage() - $before) / 1048576);
            $this->assertLessThan(16, $used, "$name: $used MB");
        }
        $this->assertNull($results['grading page']);
        $this->assertSame([], $results['export']);
        $header = session_manager::validate_snapshot($results['deletion']);
        $start = session_manager::SNAPSHOT_HEADER_SIZE + session_manager::SNAPSHOT_GRID_LENGTH_SIZE;
        $this->assertSame(
            substr($data, $start, $header['gridlength']),
            substr($results['deletion'], $start, $header['gridlength'])
        );
        $this->assertSame('{"v":[],"f":[],"s":[]}', gzinflate(substr($results['deletion'], $start + $header['gridlength'])));
        // A piece of clay alone, the older format, has no mesh part to empty.
        $clay = $this->generator()->snapshot_data('clay', 1, 8, session_manager::SNAPSHOT_VERSION_CLAY);
        $this->assertNull(session_manager::snapshot_without_author($clay, 'u5'));
    }

    /**
     * A file the studio itself wrote (tests/fixtures/studio-piece.vrsc: points, faces, three people's selections and a
     * molecule) is saved, and read as it was written.
     */
    public function test_file_of_the_studio(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $data = file_get_contents(__DIR__ . '/../fixtures/studio-piece.vrsc');
        session_manager::save_snapshot($session, $context, (int)$user->id, $data);
        $this->assertSame(4, \mod_vrmakerspace\local\molecule::from_snapshot($data)['atoms']);
        [[$mode, $ids]] = session_manager::author_selections($data, ['u102']);
        $this->assertSame(['e', 36], [$mode, count($ids)]);
        $same = session_manager::snapshot_with_authors($data, fn(string $id) => $id === 'u102' ? 'u555' : $id);
        $this->assertSame([[$mode, $ids]], session_manager::author_selections($same, ['u555']));
        $back = session_manager::snapshot_with_authors($same, fn(string $id) => $id === 'u555' ? 'u102' : $id);
        $start = 52 + session_manager::validate_snapshot($data)['gridlength'];
        $this->assertSame(gzinflate(substr($data, $start)), gzinflate(substr($back, $start)));
    }

    /**
     * A file no studio could open is refused, so that it cannot become the newest version of a group's piece: clay that
     * does not unpack to one byte per voxel, or a part that goes on after its end.
     */
    public function test_save_snapshot_refuses_what_cannot_be_opened(): void {
        global $DB;
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $mesh = gzdeflate('{"v":[],"f":[],"s":[]}');
        $grid = gzdeflate(str_repeat("\x7f", 512));
        $file = fn(string $grid, string $mesh) => session_manager::SNAPSHOT_MAGIC . pack('vvvvvv', 2, 1, 8, 8, 8, 0)
            . pack('gg', 0.004, 0.012) . pack('V', 1) . str_repeat("\0", 16) . pack('V', 4 + strlen($grid . $mesh))
            . pack('V', strlen($grid)) . $grid . $mesh;
        $broken = [
            'junk for clay' => $file('grid', $mesh),
            'too little clay' => $file(gzdeflate(str_repeat("\x7f", 511)), $mesh),
            'too much clay' => $file(gzdeflate(str_repeat("\x7f", 50000000)), $mesh),
            'junk for the mesh' => $file($grid, 'mesh'),
            'more after the clay' => $file($grid . 'more', $mesh),
            'more after the mesh' => $file($grid, $mesh . 'more'),
        ];
        foreach ($broken as $name => $data) {
            try {
                session_manager::save_snapshot($session, $context, (int)$user->id, $data);
                $this->fail($name . ' was accepted');
            } catch (\moodle_exception $e) {
                $this->assertSame('snapshotinvalid', $e->errorcode, $name);
            }
        }
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots'));
        session_manager::save_snapshot($session, $context, (int)$user->id, $file($grid, $mesh));
        $this->assertSame(1, $DB->count_records('vrmakerspace_snapshots'));
    }

    /**
     * A group that is not for activities (its members may not know of each other) gets no shared piece.
     */
    public function test_group_not_for_activities_has_no_piece(): void {
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id, 'workmode' => session_manager::MODE_GROUP]);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $user = $gen->create_and_enrol($course, 'student');
        $hidden = $gen->create_group(['courseid' => $course->id, 'visibility' => GROUPS_VISIBILITY_OWN, 'participation' => 0]);
        $gen->create_group_member(['groupid' => $hidden->id, 'userid' => $user->id]);
        $this->assertSame([], session_manager::get_user_groups($cm, (int)$user->id));
        $this->assertNull(session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$user->id));
        // A piece somebody only opened, with nothing saved, is no work yet.
        $empty = session_manager::get_or_create($vrmakerspace, (int)$hidden->id, 0);
        $this->assertFalse(session_manager::is_owner($empty, (int)$user->id));
        $this->assertSame([], session_manager::get_user_groups($cm, (int)$user->id));
        $open = $gen->create_group(['courseid' => $course->id]);
        $gen->create_group_member(['groupid' => $open->id, 'userid' => $user->id]);
        $this->assertSame([(int)$open->id], array_keys(session_manager::get_user_groups($cm, (int)$user->id)));
    }

    /**
     * A group's saved piece stays its members' to open and save when the group is taken out of activities in the middle of
     * a course; another activity, where it has saved nothing, gives it no new piece.
     */
    public function test_saved_piece_outlives_participation(): void {
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $record = ['course' => $course->id, 'workmode' => session_manager::MODE_GROUP];
        $vrmakerspace = $gen->create_module('vrmakerspace', $record);
        $other = $gen->create_module('vrmakerspace', $record);
        $context = \context_module::instance($vrmakerspace->cmid);
        $user = $gen->create_and_enrol($course, 'student');
        $outsider = $gen->create_and_enrol($course, 'student');
        $group = $gen->create_group(['courseid' => $course->id]);
        $gen->create_group_member(['groupid' => $group->id, 'userid' => $user->id]);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $session = session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$user->id);
        $data = $gen->get_plugin_generator('mod_vrmakerspace')->snapshot_data('first', 1);
        session_manager::save_snapshot($session, $context, (int)$user->id, $data);

        $group->participation = 0;
        groups_update_group($group);
        $this->assertSame([(int)$group->id], array_keys(session_manager::get_user_groups($cm, (int)$user->id)));
        $again = session_manager::get_or_create_for_user($vrmakerspace, $cm, (int)$user->id, (int)$group->id);
        $this->assertSame((int)$session->id, (int)$again->id);
        $this->assertTrue(session_manager::can_view($again, $context, (int)$user->id));
        $this->assertTrue(session_manager::can_make($again, $context, (int)$user->id));
        $this->setUser($user);
        $saved = \mod_vrmakerspace\external\save_snapshot::execute(
            (int)$vrmakerspace->cmid,
            (int)$again->id,
            base64_encode($gen->get_plugin_generator('mod_vrmakerspace')->snapshot_data('second', 2)),
            2
        );
        $this->assertGreaterThanOrEqual(1, $saved['version']);
        $this->assertFalse(session_manager::can_make($again, $context, (int)$outsider->id));

        $othercm = get_fast_modinfo($course)->get_cm($other->cmid);
        $this->assertSame([], session_manager::get_user_groups($othercm, (int)$user->id));
        $this->assertNull(session_manager::get_or_create_for_user($other, $othercm, (int)$user->id));
    }

    /**
     * A grid larger than the studio's own is refused: it can hold a surface that takes gigabytes to draw. The studio's own
     * size is saved.
     */
    public function test_save_snapshot_refuses_a_larger_grid(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $checkerboard = function (int $dim): string {
            $grid = gzdeflate(str_repeat("\x7f\x81", intdiv($dim ** 3, 2)));
            $payload = pack('V', strlen($grid)) . $grid . gzdeflate('{"v":[],"f":[],"s":[]}');
            return session_manager::SNAPSHOT_MAGIC . pack('vvvvvv', 2, 1, $dim, $dim, $dim, 0) . pack('gg', 0.004, 0.012)
                . pack('V', 1) . str_repeat("\0", 16) . pack('V', strlen($payload)) . $payload;
        };
        session_manager::save_snapshot($session, $context, (int)$user->id, $checkerboard(128));
        $this->expectException(\moodle_exception::class);
        $this->expectExceptionMessage(get_string('snapshotinvalid', 'mod_vrmakerspace'));
        session_manager::save_snapshot($session, $context, (int)$user->id, $checkerboard(256));
    }

    /**
     * Selections with more ids than any group could select are refused, whether one person's or all of them together; one
     * already stored can still be read.
     */
    public function test_save_snapshot_refuses_endless_selections(): void {
        $this->resetAfterTest();
        [$course, $vrmakerspace, , $context] = $this->make_activity();
        $user = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $session = session_manager::get_or_create($vrmakerspace, 0, (int)$user->id);
        $file = fn(int $first, int $second) => $this->generator()->snapshot_data_with_mesh(
            '{"v":[],"f":[],"s":[["u1","v",[' . rtrim(str_repeat('1,', $first), ',') . ']],["u2","v",['
                . rtrim(str_repeat('1,', $second), ',') . ']]]}',
            'deflate-raw'
        );
        foreach ([[4000001, 0], [2000001, 2000000]] as [$first, $second]) {
            try {
                session_manager::save_snapshot($session, $context, (int)$user->id, $file($first, $second));
                $this->fail("$first and $second ids were accepted");
            } catch (\moodle_exception $e) {
                $this->assertSame('snapshotinvalid', $e->errorcode);
            }
        }
        $this->assertNotNull(session_manager::snapshot_without_author($file(4000001, 1), 'u2'));
        session_manager::save_snapshot($session, $context, (int)$user->id, $file(2000000, 2000000));
    }
}
