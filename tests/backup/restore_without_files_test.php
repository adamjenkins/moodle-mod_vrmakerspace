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

use core_courseformat\formatactions;
use mod_vrmakerspace\local\lost_files;
use mod_vrmakerspace\local\session_manager;

defined('MOODLE_INTERNAL') || die();

global $CFG;
require_once($CFG->dirroot . '/backup/util/includes/backup_includes.php');
require_once($CFG->dirroot . '/backup/util/includes/restore_includes.php');

/**
 * A course backed up without its files ("Include files" off) and restored on a site that does not have them: teachers read what
 * is missing and what helps, students wait, and the work is back once a backup with files has been restored on the site.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\backup_vrmakerspace_activity_structure_step::class)]
#[\PHPUnit\Framework\Attributes\CoversClass(\restore_vrmakerspace_activity_structure_step::class)]
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\lost_files::class)]
final class restore_without_files_test extends \advanced_testcase {
    /** @var \stdClass The student who saved a piece. */
    private \stdClass $student;

    /** @var \stdClass A student who has not started. */
    private \stdClass $newcomer;

    /** @var \stdClass The teacher. */
    private \stdClass $teacher;

    /**
     * A course with one activity: a picture in its description, an uploaded starting model, and a student's piece saved twice.
     *
     * @return \stdClass The course.
     */
    private function owl_course(): \stdClass {
        global $DB, $USER;
        $this->resetAfterTest();
        $this->setAdminUser();
        $course = $this->getDataGenerator()->create_course(['summary' => '']);
        $this->student = $this->getDataGenerator()->create_and_enrol($course, 'student', ['firstname' => 'Olive']);
        $this->newcomer = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $this->teacher = $this->getDataGenerator()->create_and_enrol($course, 'editingteacher');
        $draftid = file_get_unused_draft_itemid();
        $fs = get_file_storage();
        $fs->create_file_from_string(['contextid' => \context_user::instance($USER->id)->id, 'component' => 'user',
            'filearea' => 'draft', 'itemid' => $draftid, 'filepath' => '/', 'filename' => 'owl.obj'], "v 0 0 0\n");
        $vrmakerspace = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id,
            'startmodel' => 'upload', 'startmodelfile' => $draftid,
            'intro' => '<p><img src="@@PLUGINFILE@@/my%20nest.png" alt="A nest"></p>', 'introformat' => FORMAT_HTML]);
        $context = \context_module::instance($vrmakerspace->cmid);
        $fs->create_file_from_string(['contextid' => $context->id, 'component' => 'mod_vrmakerspace', 'filearea' => 'intro',
            'itemid' => 0, 'filepath' => '/', 'filename' => 'my nest.png'], 'a picture of a nest');
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $this->student->id]);
        $generator->create_snapshot($session, (int)$this->student->id, 'first', 2);
        $generator->create_snapshot($session, (int)$this->student->id, 'second', 5);
        return $course;
    }

    /**
     * Back a course up, with its users.
     *
     * @param \stdClass $course The course.
     * @param bool $files Whether "Include files" is on.
     * @return array [the name of the unpacked backup, the warnings in its log]
     */
    private function back_up(\stdClass $course, bool $files): array {
        $bc = new \backup_controller(
            \backup::TYPE_1COURSE,
            $course->id,
            \backup::FORMAT_MOODLE,
            \backup::INTERACTIVE_NO,
            \backup::MODE_GENERAL,
            2
        );
        $bc->get_plan()->get_setting('users')->set_status(\backup_setting::NOT_LOCKED);
        $bc->get_plan()->get_setting('users')->set_value(true);
        $bc->get_plan()->get_setting('files')->set_value($files);
        $bc->add_logger(new \core_backup_html_logger(\backup::LOG_WARNING));
        $bc->execute_plan();
        $file = $bc->get_results()['backup_destination'];
        // The controller is loaded again between its steps, so the logger that heard them is the one it has now.
        $logger = $bc->get_logger();
        while ($logger && !($logger instanceof \core_backup_html_logger)) {
            $logger = $logger->get_next();
        }
        $log = $logger ? $logger->get_html() : '';
        $bc->destroy();
        $folder = \restore_controller::get_tempdir_name(SITEID, 2);
        $file->extract_to_pathname(get_file_packer('application/vnd.moodle.backup'), make_backup_temp_directory($folder));
        $file->delete();
        return [$folder, $log];
    }

    /**
     * Delete a course and every file it had, from the site's file pool and its trash too: as on another site.
     *
     * @param \stdClass $course The course.
     */
    private function forget(\stdClass $course): void {
        global $CFG, $DB;
        $hashes = $DB->get_fieldset_sql(
            "SELECT DISTINCT contenthash FROM {files} WHERE component = 'mod_vrmakerspace' AND filesize > 0"
        );
        delete_course($course, false);
        $admin = \context_user::instance(get_admin()->id);
        get_file_storage()->delete_area_files($admin->id, 'user', 'draft');
        foreach ($hashes as $hash) {
            $this->assertFalse($DB->record_exists('files', ['contenthash' => $hash]), 'nothing else has this file');
            foreach (['filedir', 'trashdir'] as $pool) {
                $path = "{$CFG->dataroot}/{$pool}/" . substr($hash, 0, 2) . '/' . substr($hash, 2, 2) . '/' . $hash;
                if (file_exists($path)) {
                    unlink($path);
                }
            }
        }
    }

    /**
     * Restore an unpacked backup into a new course, with its users.
     *
     * @param string $folder The unpacked backup.
     * @return \stdClass The course.
     */
    private function restore(string $folder): \stdClass {
        $category = \core_course_category::get_default()->id;
        $courseid = \restore_dbops::create_new_course('Restored', 'restored' . random_string(6), $category);
        $rc = new \restore_controller(
            $folder,
            $courseid,
            \backup::INTERACTIVE_NO,
            \backup::MODE_GENERAL,
            2,
            \backup::TARGET_NEW_COURSE
        );
        $rc->get_plan()->get_setting('users')->set_status(\backup_setting::NOT_LOCKED);
        $rc->get_plan()->get_setting('users')->set_value(true);
        $this->assertTrue($rc->execute_precheck());
        $rc->execute_plan();
        $rc->destroy();
        return get_course($courseid);
    }

    /**
     * The course module of the activity of a course.
     *
     * @param \stdClass $course The course.
     * @return \cm_info
     */
    private function activity(\stdClass $course): \cm_info {
        $instances = get_fast_modinfo($course)->get_instances_of('vrmakerspace');
        return reset($instances);
    }

    /**
     * What a page of the activity shows a user.
     *
     * @param string $script view.php, grade.php or studio.php.
     * @param \stdClass $course The course.
     * @param \stdClass $user The user.
     * @return string
     */
    private function page(string $script, \stdClass $course, \stdClass $user): string {
        global $CFG, $COURSE, $DB, $OUTPUT, $PAGE, $SESSION, $SITE, $USER;
        $this->setUser($user);
        $PAGE = new \moodle_page();
        $OUTPUT = new \bootstrap_renderer();
        $_GET = ['id' => $this->activity($course)->id];
        ob_start();
        try {
            require($CFG->dirroot . '/mod/vrmakerspace/' . $script);
        } finally {
            $page = ob_get_clean();
            $_GET = [];
            $this->setAdminUser();
        }
        return $page;
    }

    /**
     * The bytes of the saved versions of a course's piece, null for one whose file is not there.
     *
     * @param \stdClass $course The course.
     * @return array
     */
    private function versions(\stdClass $course): array {
        global $DB;
        $cm = $this->activity($course);
        $session = $DB->get_record(
            'vrmakerspace_sessions',
            ['vrmakerspaceid' => $cm->instance, 'userid' => $this->student->id],
            '*',
            MUST_EXIST
        );
        return array_values(array_map(
            fn($row) => session_manager::get_snapshot_file($row, \context_module::instance($cm->id))?->get_content(),
            session_manager::get_snapshots((int)$session->id)
        ));
    }

    /**
     * The teacher reads on the activity's page and on the grading page what the backup did not have and what helps, and
     * neither page offers to open work that is not there.
     */
    public function test_the_teacher_reads_what_is_missing(): void {
        $course = $this->owl_course();
        [$folder] = $this->back_up($course, false);
        $this->forget($course);
        $restored = $this->restore($folder);
        $this->assertSame([null, null], $this->versions($restored), 'the saved work did not come');

        $page = $this->page('view.php', $restored, $this->teacher);
        $this->assertStringContainsString(get_string('rootsettingfiles', 'backup'), $page);
        $this->assertStringContainsString('owl.obj', $page);
        $this->assertStringContainsString('my nest.png', $page);
        $this->assertStringNotContainsString('.vrsc', $page, 'no link to a file that is not there');

        $page = $this->page('grade.php', $restored, $this->teacher);
        $this->assertStringContainsString(get_string('rootsettingfiles', 'backup'), $page);
        $this->assertStringContainsString('Olive', $page);
        $this->assertStringNotContainsString('.vrsc', $page, 'no quick view of a file that is not there');
    }

    /**
     * Students read in plain words that their work, or the starting model, is not there yet. They are not sent into an empty
     * studio, where they would start again over it.
     */
    public function test_students_wait(): void {
        $course = $this->owl_course();
        [$folder] = $this->back_up($course, false);
        $this->forget($course);
        $restored = $this->restore($folder);

        foreach ([$this->student, $this->newcomer] as $user) {
            $page = $this->page('view.php', $restored, $user);
            $this->assertStringNotContainsString('/mod/vrmakerspace/studio.php', $page);
            $this->assertStringNotContainsString(get_string('rootsettingfiles', 'backup'), $page, 'nothing about backups');
            $this->assertStringContainsString('Ask your teacher', $page);
            // The studio itself sends them back to that page.
            $code = '';
            try {
                $this->page('studio.php', $restored, $user);
            } catch (\moodle_exception $e) {
                $code = $e->errorcode;
            }
            $this->assertSame('redirecterrordetected', $code);
        }
    }

    /**
     * A course that lost its files before the plugin remembered them: its teachers read the same, without the promise that the
     * work comes back into this course.
     */
    public function test_lost_before_it_was_noted(): void {
        global $DB;
        $course = $this->owl_course();
        [$folder] = $this->back_up($course, false);
        $this->forget($course);
        $restored = $this->restore($folder);
        $this->assertStringContainsString('comes back here', $this->page('view.php', $restored, $this->teacher));
        $DB->set_field('vrmakerspace', 'lostfiles', null);
        $DB->set_field('vrmakerspace_snapshots', 'losthash', null);
        $page = $this->page('view.php', $restored, $this->teacher);
        $this->assertStringContainsString(get_string('rootsettingfiles', 'backup'), $page);
        $this->assertStringNotContainsString('comes back here', $page);
    }

    /**
     * A backup with files restored on the same site brings the work back into the course that lost it too, also when the lost
     * course has itself been backed up and restored since.
     */
    public function test_the_work_comes_back(): void {
        $course = $this->owl_course();
        $before = $this->versions($course);
        [$without] = $this->back_up($course, false);
        [$with] = $this->back_up($course, true);
        $this->forget($course);
        $lost = $this->restore($without);
        [$again] = $this->back_up($lost, true);
        $next = $this->restore($again);
        $this->assertStringContainsString('owl.obj', $this->page('view.php', $next, $this->teacher), 'its name is still known');

        $whole = $this->restore($with);
        foreach ([$whole, $lost, $next] as $restored) {
            $this->assertSame($before, $this->versions($restored));
            $context = \context_module::instance($this->activity($restored)->id);
            $this->assertSame("v 0 0 0\n", session_manager::start_model_file($context)?->get_content());
            $picture = get_file_storage()->get_file($context->id, 'mod_vrmakerspace', 'intro', 0, '/', 'my nest.png');
            $this->assertSame('a picture of a nest', $picture ? $picture->get_content() : null);
            $page = $this->page('view.php', $restored, $this->teacher);
            $this->assertStringNotContainsString(get_string('rootsettingfiles', 'backup'), $page);
            $page = $this->page('view.php', $restored, $this->student);
            $this->assertStringContainsString('/mod/vrmakerspace/studio.php', $page);
        }
    }

    /**
     * A teacher who uploads the starting model again needs no backup for it, and newcomers can begin.
     */
    public function test_a_new_starting_model(): void {
        $course = $this->owl_course();
        [$folder] = $this->back_up($course, false);
        $this->forget($course);
        $restored = $this->restore($folder);
        $context = \context_module::instance($this->activity($restored)->id);
        get_file_storage()->create_file_from_string(['contextid' => $context->id, 'component' => 'mod_vrmakerspace',
            'filearea' => session_manager::MODEL_FILEAREA, 'itemid' => 0, 'filepath' => '/',
            'filename' => 'heron.obj'], "v 1 1 1\n");

        $this->assertStringNotContainsString('owl.obj', $this->page('view.php', $restored, $this->teacher));
        $page = $this->page('view.php', $restored, $this->newcomer);
        $this->assertStringContainsString('/mod/vrmakerspace/studio.php', $page);
        $page = $this->page('view.php', $restored, $this->student);
        $this->assertStringContainsString('Ask your teacher', $page, 'their own work is still missing');
    }

    /**
     * Whoever backs up without files reads in the backup's log which activity leaves its own behind; with files nothing is said.
     */
    public function test_the_backup_says_so(): void {
        $course = $this->owl_course();
        $name = $this->activity($course)->name;
        [, $log] = $this->back_up($course, false);
        $this->assertStringContainsString($name, $log);
        [, $log] = $this->back_up($course, true);
        $this->assertStringNotContainsString($name, $log);
    }

    /**
     * What a doctored backup can note as a lost file does not stop anybody else's restore: a file name longer than Moodle
     * can store, for content that another activity has.
     */
    public function test_an_impossible_lost_file_stops_no_restore(): void {
        global $DB;
        $course = $this->owl_course();
        $doctored = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $course->id]);
        $note = json_encode([['area' => 'intro', 'path' => '/' . str_repeat('n', 300), 'hash' => sha1('a picture of a nest')]]);
        $DB->set_field('vrmakerspace', 'lostfiles', $note, ['id' => $doctored->id]);
        $other = $this->getDataGenerator()->create_course(['summary' => '']);
        $mine = $this->getDataGenerator()->create_module('vrmakerspace', ['course' => $other->id]);

        $this->assertNotNull(formatactions::cm($other)->duplicate((int)$mine->cmid));
        $this->assertSame(2, $DB->count_records('vrmakerspace', ['course' => $other->id]));
        $this->assertSame($note, $DB->get_field('vrmakerspace', 'lostfiles', ['id' => $doctored->id]));
    }

    /**
     * A folder or a file name of 255 characters can be noted, a longer one cannot.
     */
    public function test_lengths_of_a_lost_file(): void {
        $row = fn(string $path) => json_encode([['area' => 'intro', 'path' => $path, 'hash' => sha1('x')]]);
        $this->assertCount(1, lost_files::decode($row('/' . str_repeat('é', 255))));
        $this->assertCount(0, lost_files::decode($row('/' . str_repeat('é', 256))));
        $this->assertCount(1, lost_files::decode($row('/' . str_repeat('d', 253) . '/a.png')));
        $this->assertCount(0, lost_files::decode($row('/' . str_repeat('d', 254) . '/a.png')));
    }

    /**
     * A version whose content this site's file pool has lost is not put back empty: it stays noted, and comes back with the
     * content.
     */
    public function test_unreadable_content_is_not_put_back(): void {
        global $CFG, $DB;
        $course = $this->owl_course();
        $context = \context_module::instance($this->activity($course)->id);
        $source = $DB->get_record('vrmakerspace_snapshots', ['version' => 2], '*', MUST_EXIST);
        $content = session_manager::get_snapshot_file($source, $context)->get_content();
        $hash = sha1($content);
        $generator = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $session = $generator->create_session(['vrmakerspaceid' => $this->activity($course)->instance,
            'userid' => $this->newcomer->id]);
        $lostid = $DB->insert_record('vrmakerspace_snapshots', (object)['sessionid' => $session->id, 'version' => 1,
            'userid' => $this->newcomer->id, 'opcount' => 1, 'filesize' => 7, 'timecreated' => 1, 'losthash' => $hash]);
        $pool = "{$CFG->dataroot}/filedir/" . substr($hash, 0, 2) . '/' . substr($hash, 2, 2) . '/' . $hash;
        $state = function () use ($DB, $lostid, $context): array {
            $row = $DB->get_record('vrmakerspace_snapshots', ['id' => $lostid], '*', MUST_EXIST);
            $file = session_manager::get_snapshot_file($row, $context);
            return [$file ? (int)$file->get_filesize() : null, $row->losthash, (int)$row->filesize];
        };

        unlink($pool);
        // Unfixed, PHP warns here that the file cannot be read; what counts is what is stored.
        set_error_handler(fn() => true);
        try {
            lost_files::heal();
        } finally {
            restore_error_handler();
        }
        $this->assertSame([null, $hash, 7], $state());

        // Content that is there but damaged is no better.
        file_put_contents($pool, 'damaged');
        lost_files::heal();
        $this->assertSame([null, $hash, 7], $state());

        file_put_contents($pool, $content);
        lost_files::heal();
        $this->assertSame([strlen($content), null, strlen($content)], $state());
    }

    /**
     * The files of restored versions name nobody, also when the backup is from before that was so.
     */
    public function test_restored_files_name_nobody(): void {
        global $DB;
        $course = $this->owl_course();
        $files = ['component' => 'mod_vrmakerspace', 'filearea' => session_manager::FILEAREA];
        $DB->set_field('files', 'userid', $this->student->id, $files);
        [$folder] = $this->back_up($course, true);
        $this->forget($course);
        $restored = $this->restore($folder);
        $this->assertNotContains(null, $this->versions($restored));
        $this->assertSame(0, $DB->count_records_select('files', 'component = :component AND filearea = :filearea
            AND userid IS NOT NULL', $files));
    }
}
