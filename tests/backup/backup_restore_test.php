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

namespace mod_vrmakerspace\backup;

use mod_vrmakerspace\local\grader;
use mod_vrmakerspace\local\session_manager;

defined('MOODLE_INTERNAL') || die();

global $CFG;
require_once($CFG->dirroot . '/backup/util/includes/backup_includes.php');
require_once($CFG->dirroot . '/backup/util/includes/restore_includes.php');

/**
 * Backup and restore of an activity with its pieces, versions, files and grades.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\backup_vrmakerspace_activity_structure_step::class)]
#[\PHPUnit\Framework\Attributes\CoversClass(\restore_vrmakerspace_activity_structure_step::class)]
final class backup_restore_test extends \advanced_testcase {
    /**
     * Back up a course with user data and restore it as a new course.
     *
     * @param \stdClass $course the course
     * @return int the new course id
     */
    private function backup_and_restore(\stdClass $course): int {
        global $CFG, $USER;
        $bc = new \backup_controller(
            \backup::TYPE_1COURSE,
            $course->id,
            \backup::FORMAT_MOODLE,
            \backup::INTERACTIVE_NO,
            \backup::MODE_GENERAL,
            $USER->id
        );
        $bc->get_plan()->get_setting('users')->set_status(\backup_setting::NOT_LOCKED);
        $bc->get_plan()->get_setting('users')->set_value(true);
        $bc->execute_plan();
        // A general backup is a .mbz file: unpack it for the restore controller, as core's tests do.
        $backupid = 'vrmakerspace-restore-' . $course->id;
        $bc->get_results()['backup_destination']->extract_to_pathname(
            get_file_packer('application/vnd.moodle.backup'),
            $CFG->tempdir . '/backup/' . $backupid
        );
        $bc->destroy();

        $newcourseid = \restore_dbops::create_new_course(
            $course->fullname . ' copy',
            $course->shortname . '_copy',
            $course->category
        );
        $rc = new \restore_controller(
            $backupid,
            $newcourseid,
            \backup::INTERACTIVE_NO,
            \backup::MODE_GENERAL,
            $USER->id,
            \backup::TARGET_NEW_COURSE
        );
        $rc->get_plan()->get_setting('users')->set_status(\backup_setting::NOT_LOCKED);
        $rc->get_plan()->get_setting('users')->set_value(true);
        $this->assertTrue($rc->execute_precheck());
        $rc->execute_plan();
        $rc->destroy();
        return (int)$newcourseid;
    }

    /**
     * Settings, a group piece with two versions and their files, a member's share, a grade and
     * another activity's uploaded starting model survive; live connections do not.
     */
    public function test_backup_restore_with_user_data(): void {
        global $DB, $USER;
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'startmodel' => 'cube',
            'methods' => 'sculpt', 'workmode' => session_manager::MODE_GROUP, 'connectmode' => 'companion', 'maxusers' => 4,
            'trackcontributions' => 1]);
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $group = $this->getDataGenerator()->create_group(['courseid' => $course->id, 'name' => 'Otters']);
        $this->getDataGenerator()->create_group_member(['groupid' => $group->id, 'userid' => $student->id]);
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $group->id]);
        $generator->create_snapshot($session, (int)$student->id, 'first', 2);
        $generator->create_snapshot($session, (int)$student->id, 'second', 5);
        $generator->create_contribution($session, (int)$student->id, 17, 1234.5, 67.25);
        // Live connections are never backed up.
        $DB->insert_record('vrmakerspace_peers', (object)['sessionid' => $session->id, 'userid' => $student->id,
            'peerkey' => str_repeat('a', 32), 'role' => 'host', 'lastseen' => time(), 'timecreated' => time()]);
        grader::save_grade($vrmakerspace, (int)$student->id, 75.0, 2);
        // A second activity starts from an uploaded model.
        $draftid = file_get_unused_draft_itemid();
        get_file_storage()->create_file_from_string(['contextid' => \context_user::instance($USER->id)->id,
            'component' => 'user', 'filearea' => 'draft', 'itemid' => $draftid, 'filepath' => '/',
            'filename' => 'owl.obj'], "v 0 0 0\n");
        $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'name' => 'Owl',
            'startmodel' => 'upload', 'startmodelfile' => $draftid]);
        // A third is modelled from a polygon cube, with a student's saved piece of clay and mesh.
        $modelled = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'name' => 'Boxes',
            'methods' => 'model', 'startmodel' => 'meshcube']);
        $modelledsession = $generator->create_session(['vrmakerspaceid' => $modelled->id, 'userid' => $student->id]);
        $generator->create_snapshot($modelledsession, (int)$student->id, 'boxes', 3);

        $newcourseid = $this->backup_and_restore($course);

        $boxes = $DB->get_record('vrmakerspace', ['course' => $newcourseid, 'name' => 'Boxes'], '*', MUST_EXIST);
        $this->assertSame(['model', 'meshcube'], [$boxes->methods, $boxes->startmodel]);
        $boxessession = $DB->get_record('vrmakerspace_sessions', ['vrmakerspaceid' => $boxes->id], '*', MUST_EXIST);
        $this->assertSame('meshcube', $boxessession->startmodel);
        $boxescm = get_coursemodule_from_instance('vrmakerspace', $boxes->id, $newcourseid, false, MUST_EXIST);
        $boxesversions = array_values(session_manager::get_snapshots((int)$boxessession->id));
        $this->assertSame(
            $generator->snapshot_data('boxes', 3),
            session_manager::get_snapshot_file($boxesversions[0], \context_module::instance($boxescm->id))->get_content()
        );

        $owl = $DB->get_record('vrmakerspace', ['course' => $newcourseid, 'name' => 'Owl'], '*', MUST_EXIST);
        $this->assertSame('upload', $owl->startmodel);
        $owlcm = get_coursemodule_from_instance('vrmakerspace', $owl->id, $newcourseid, false, MUST_EXIST);
        $owlfile = session_manager::start_model_file(\context_module::instance($owlcm->id));
        $this->assertSame("v 0 0 0\n", $owlfile->get_content());

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid, 'startmodel' => 'cube'], '*', MUST_EXIST);
        $this->assertSame('cube', $restored->startmodel);
        $this->assertSame('sculpt', $restored->methods);
        $this->assertSame('companion', $restored->connectmode);
        $this->assertSame(4, (int)$restored->maxusers);
        $newsession = $DB->get_record('vrmakerspace_sessions', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $newgroup = $DB->get_record('groups', ['id' => $newsession->groupid], '*', MUST_EXIST);
        $this->assertSame((int)$newcourseid, (int)$newgroup->courseid);
        $this->assertSame('Otters', $newgroup->name);
        $contrib = $DB->get_record('vrmakerspace_contrib', ['sessionid' => $newsession->id], '*', MUST_EXIST);
        $this->assertSame((int)$student->id, (int)$contrib->userid);
        $this->assertSame(17, (int)$contrib->ops);
        $this->assertEquals(1234.5, (float)$contrib->added);
        $this->assertEquals(67.25, (float)$contrib->removed);
        $this->assertSame(0, $DB->count_records('vrmakerspace_peers', ['sessionid' => $newsession->id]));
        $snapshots = array_values(session_manager::get_snapshots((int)$newsession->id));
        $this->assertSame([1, 2], array_map(fn($s) => (int)$s->version, $snapshots));
        $cm = get_coursemodule_from_instance('vrmakerspace', $restored->id, $newcourseid, false, MUST_EXIST);
        $context = \context_module::instance($cm->id);
        $second = session_manager::get_snapshot_file($snapshots[1], $context)->get_content();
        $this->assertSame($generator->snapshot_data('second', 5), $second);
        $first = session_manager::get_snapshot_file($snapshots[0], $context)->get_content();
        $this->assertSame($generator->snapshot_data('first', 2), $first);
        $this->assertSame([2, 5], array_map(fn($s) => (int)$s->opcount, $snapshots));
        $grade = $DB->get_record('vrmakerspace_grades', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $this->assertEquals(75.0, (float)$grade->grade);
    }

    /**
     * A tutorial-mode activity keeps its settings, and each student's progress comes back with the user
     * mapped and the step keys cleaned.
     */
    public function test_backup_restore_tutorial(): void {
        global $DB;
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '', 'enablecompletion' => 1]);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'name' => 'Tour',
            'methods' => 'sculpt', 'tutorial' => 1, 'tutorai' => 1, 'completion' => COMPLETION_TRACKING_AUTOMATIC,
            'completiontutorial' => 1, 'tutorlisten' => 1, 'tutorspeak' => 1]);
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $progress = $generator->create_tutorial_progress(
            $vrmakerspace,
            (int)$student->id,
            ['welcome', 'orbit'],
            ['zoom'],
            1800000000,
            'pan'
        );
        // Keys from a tampered backup or an older step list are dropped on restore.
        $DB->set_field('vrmakerspace_tutorial', 'stepsdone', 'welcome,orbit,extrude,nonsense', ['id' => $progress->id]);
        $DB->set_field('vrmakerspace_tutorial', 'stepsskipped', 'zoom,welcome', ['id' => $progress->id]);

        $newcourseid = $this->backup_and_restore($course);

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid, 'name' => 'Tour'], '*', MUST_EXIST);
        $this->assertSame([1, 1, 1], [(int)$restored->tutorial, (int)$restored->tutorai, (int)$restored->completiontutorial]);
        $this->assertSame([1, 1], [(int)$restored->tutorlisten, (int)$restored->tutorspeak]);
        $this->assertSame(session_manager::MODE_INDIVIDUAL, (int)$restored->workmode);
        $row = $DB->get_record('vrmakerspace_tutorial', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $this->assertSame((int)$student->id, (int)$row->userid);
        $this->assertSame('welcome,orbit', $row->stepsdone);
        $this->assertSame('zoom', $row->stepsskipped);
        $this->assertSame('pan', $row->laststep);
        $this->assertSame(1800000000, (int)$row->timecompleted);
    }

    /**
     * Molecules: the ways of making and the molecule to build survive a backup and restore, as does a saved molecule.
     */
    public function test_backup_restore_molecules(): void {
        global $DB;
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'name' => 'Ethanol',
            'methods' => 'molecule', 'moltarget' => 'C2H6O']);
        $all = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'name' => 'Water',
            'methods' => 'all', 'moltarget' => 'H2O']);
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $all->id, 'userid' => $student->id]);
        $water = $generator->snapshot_data_with_mesh(
            $generator->molecule_mesh([[1, 'O'], [2, 'H'], [3, 'H']], [[1, 2, 1], [1, 3, 1]]),
            'deflate-raw'
        );
        $cm = get_coursemodule_from_instance('vrmakerspace', $all->id, $course->id, false, MUST_EXIST);
        session_manager::save_snapshot($session, \context_module::instance($cm->id), (int)$student->id, $water);

        $newcourseid = $this->backup_and_restore($course);

        $ethanol = $DB->get_record('vrmakerspace', ['course' => $newcourseid, 'name' => 'Ethanol'], '*', MUST_EXIST);
        $this->assertSame(['molecule', 'empty', 'C2H6O'], [$ethanol->methods, $ethanol->startmodel, $ethanol->moltarget]);
        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid, 'name' => 'Water'], '*', MUST_EXIST);
        $this->assertSame(['all', 'H2O'], [$restored->methods, $restored->moltarget]);
        $newcm = get_coursemodule_from_instance('vrmakerspace', $restored->id, $newcourseid, false, MUST_EXIST);
        $newsession = $DB->get_record('vrmakerspace_sessions', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $latest = session_manager::get_latest_snapshot((int)$newsession->id);
        $file = session_manager::get_snapshot_file($latest, \context_module::instance($newcm->id));
        $summary = \mod_vrmakerspace\local\molecule::from_snapshot($file->get_content());
        $this->assertSame('H2O', $summary['formula']);
        $this->assertTrue(\mod_vrmakerspace\local\molecule::matches($summary, $restored->moltarget)['match']);
    }

    /**
     * A grade outside the activity's range in a backup (an .mbz is input) is not restored; one in range is.
     */
    public function test_restore_grade_out_of_range(): void {
        global $DB;
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id, 'grade' => 100]);
        $students = [];
        foreach ([70.0, 1000.0, -5.0] as $grade) {
            $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
            grader::save_grade($vrmakerspace, (int)$student->id, 50.0, 2);
            $DB->set_field('vrmakerspace_grades', 'grade', $grade, ['userid' => $student->id]);
            $students[] = (int)$student->id;
        }

        $newcourseid = $this->backup_and_restore($course);

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid], '*', MUST_EXIST);
        $grades = $DB->get_records_menu('vrmakerspace_grades', ['vrmakerspaceid' => $restored->id], '', 'userid, grade');
        $this->assertSame([$students[0]], array_map('intval', array_keys($grades)));
        $this->assertEquals(70.0, (float)$grades[$students[0]]);
    }

    /**
     * Mesh selections in restored versions are kept under the restored people's ids: a companion peer id is made from
     * the piece, so it is made again for the new piece; the selection of someone who was not restored is dropped.
     */
    public function test_restore_selection_authors(): void {
        global $DB;
        if (!\mod_vrmakerspace\local\companion_manager::is_installed()) {
            $this->markTestSkipped('The companion plugin (vrroomruntime_companion) is not installed.');
        }
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id,
            'workmode' => session_manager::MODE_GROUP]);
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $group = $this->getDataGenerator()->create_group(['courseid' => $course->id, 'name' => 'Otters']);
        $this->getDataGenerator()->create_group_member(['groupid' => $group->id, 'userid' => $student->id]);
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $group->id]);
        $peer = \mod_vrmakerspace\local\companion_manager::peer_id((int)$student->id, (int)$session->id);
        $authors = [$peer, 'u' . $student->id, 'u987654321'];
        $rows = array_map(fn($author, $i) => '["' . $author . '","f",[' . ($i + 1) . ']]', $authors, array_keys($authors));
        $data = $generator->snapshot_data('selections', 9);
        $data = str_replace('"s":[]', '"s":[' . implode(',', $rows) . ']', $data);
        $data = substr_replace($data, pack('V', strlen($data) - 48), 44, 4);
        session_manager::save_snapshot($session, \context_module::instance($vrmakerspace->cmid), (int)$student->id, $data);

        $newcourseid = $this->backup_and_restore($course);

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid], '*', MUST_EXIST);
        $newsession = $DB->get_record('vrmakerspace_sessions', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $cm = get_coursemodule_from_instance('vrmakerspace', $restored->id, $newcourseid, false, MUST_EXIST);
        $snapshot = session_manager::get_latest_snapshot((int)$newsession->id);
        $content = session_manager::get_snapshot_file($snapshot, \context_module::instance($cm->id))->get_content();
        $this->assertSame(
            [['f', [1]], ['f', [2]]],
            session_manager::author_selections($content, session_manager::author_ids((int)$student->id, (int)$newsession->id))
        );
        $this->assertStringNotContainsString('u987654321', $content);
        $this->assertStringNotContainsString($peer, $content);
        session_manager::validate_snapshot($content);
    }

    /**
     * A backup made before 0.2.4 has no note of a group member who only selected something: the restore makes it, so that
     * the person is found when they ask for their data.
     */
    public function test_restore_notes_who_selected(): void {
        global $DB;
        $this->resetAfterTest();
        $this->setAdminUser();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id, 'workmode' => session_manager::MODE_GROUP]);
        $group = $gen->create_group(['courseid' => $course->id, 'name' => 'Otters']);
        [$maker, $picker] = [$gen->create_and_enrol($course, 'student'), $gen->create_and_enrol($course, 'student')];
        foreach ([$maker, $picker] as $student) {
            $gen->create_group_member(['groupid' => $group->id, 'userid' => $student->id]);
        }
        $generator = $gen->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $group->id]);
        $mesh = '{"v":[[1,0,0,0]],"f":[],"s":[["u' . $picker->id . '","v",[1]]]}';
        $data = $generator->snapshot_data_with_mesh($mesh, 'deflate-raw');
        $generator->replace_file(
            $generator->create_snapshot($session, (int)$maker->id),
            \context_module::instance($vrmakerspace->cmid),
            $data
        );
        $DB->delete_records('vrmakerspace_contrib');

        $newcourseid = $this->backup_and_restore($course);

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid], '*', MUST_EXIST);
        $cm = get_coursemodule_from_instance('vrmakerspace', $restored->id, $newcourseid, false, MUST_EXIST);
        $contexts = \mod_vrmakerspace\privacy\provider::get_contexts_for_userid((int)$picker->id)->get_contextids();
        $this->assertContainsEquals(\context_module::instance($cm->id)->id, $contexts);
    }

    /**
     * A version whose mesh part cannot be read does not stop a restore: it comes with its clay and an empty mesh.
     */
    public function test_restore_unreadable_version(): void {
        global $DB;
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id]);
        $student = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $student->id]);
        $snapshot = $generator->create_snapshot($session, (int)$student->id);
        $data = $generator->snapshot_data_with_mesh($generator->overfull_mesh('u' . $student->id), 'deflate-raw');
        $generator->replace_file($snapshot, \context_module::instance($vrmakerspace->cmid), $data);

        $newcourseid = $this->backup_and_restore($course);

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid], '*', MUST_EXIST);
        $newsession = $DB->get_record('vrmakerspace_sessions', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $cm = get_coursemodule_from_instance('vrmakerspace', $restored->id, $newcourseid, false, MUST_EXIST);
        $latest = session_manager::get_latest_snapshot((int)$newsession->id);
        $content = session_manager::get_snapshot_file($latest, \context_module::instance($cm->id))->get_content();
        $header = session_manager::validate_snapshot($content);
        $this->assertSame('{"v":[],"f":[],"s":[]}', gzinflate(substr($content, 52 + $header['gridlength'])));
        $this->assertSame(strlen($content), (int)$latest->filesize);
        // The restore's own log, which an administrator reads, names the version.
        $a = ['piece' => (int)$newsession->id, 'version' => (int)$latest->version];
        $line = get_string('log_meshemptied', 'vrmakerspace', $a);
        $logged = $DB->get_records_select('backup_logs', $DB->sql_like('message', '?'), ['%' . $DB->sql_like_escape($line) . '%']);
        $this->assertCount(1, $logged);
        $this->assertSame(\backup::LOG_WARNING, (int)reset($logged)->loglevel);
    }

    /**
     * A piece that is not restored (its group is gone) takes its versions and shares with it: none of them lands in the
     * piece restored before it.
     */
    public function test_restore_skipped_piece_takes_its_versions_along(): void {
        global $DB;
        $this->resetAfterTest();
        $this->setAdminUser();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id,
            'workmode' => session_manager::MODE_GROUP, 'trackcontributions' => 1]);
        $generator = $gen->get_plugin_generator('mod_vrmakerspace');
        $groups = [];
        foreach (['Otters' => 1, 'Badgers' => 3] as $name => $versions) {
            $student = $gen->create_and_enrol($course, 'student');
            $group = $gen->create_group(['courseid' => $course->id, 'name' => $name]);
            $gen->create_group_member(['groupid' => $group->id, 'userid' => $student->id]);
            $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'groupid' => $group->id]);
            for ($n = 1; $n <= $versions; $n++) {
                $generator->create_snapshot($session, (int)$student->id, $name . $n, $n);
            }
            $generator->create_contribution($session, (int)$student->id, 5, 1.0, 1.0);
            $groups[$name] = $group;
        }
        groups_delete_group($groups['Badgers']);
        $this->assertSame(2, $DB->count_records('vrmakerspace_sessions', ['vrmakerspaceid' => $vrmakerspace->id]));

        $newcourseid = $this->backup_and_restore($course);

        $restored = $DB->get_record('vrmakerspace', ['course' => $newcourseid], '*', MUST_EXIST);
        $newsession = $DB->get_record('vrmakerspace_sessions', ['vrmakerspaceid' => $restored->id], '*', MUST_EXIST);
        $this->assertSame('Otters', groups_get_group_name($newsession->groupid));
        $this->assertSame(1, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $newsession->id]));
        $this->assertSame(1, $DB->count_records('vrmakerspace_contrib', ['sessionid' => $newsession->id]));
        $this->assertSame(1, (int)session_manager::get_latest_snapshot((int)$newsession->id)->version);
    }
}
