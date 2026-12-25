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

/**
 * Restore structure step for mod_vrmakerspace.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

use mod_vrmakerspace\local\companion_manager;
use mod_vrmakerspace\local\contribution_manager;
use mod_vrmakerspace\local\lost_files;
use mod_vrmakerspace\local\session_manager;
use mod_vrmakerspace\local\tutorial;

/**
 * Restores vrmakerspace.xml.
 *
 * Restore input is untrusted: the activity's settings are normalised as the form's are, a piece
 * whose owner (user or group) was not restored is skipped with its versions and shares, and a grade
 * or share of a user who was not restored is skipped, and so is their tutorial progress, whose step
 * keys are kept only when they are steps of the restored activity. A grade outside the activity's range is skipped.
 * The mesh selections inside restored versions are kept under the restored people's ids (after_execute()).
 */
class restore_vrmakerspace_activity_structure_step extends restore_activity_structure_step {
    /** @var int[] restored piece id => its id in the backup */
    private array $sessions = [];

    /**
     * The paths of the XML.
     *
     * @return restore_path_element[]
     */
    protected function define_structure() {
        $paths = [new restore_path_element('vrmakerspace', '/activity/vrmakerspace')];
        if ($this->get_setting_value('userinfo')) {
            $paths[] = new restore_path_element('vrmakerspace_session', '/activity/vrmakerspace/sessions/session');
            $paths[] = new restore_path_element(
                'vrmakerspace_snapshot',
                '/activity/vrmakerspace/sessions/session/snapshots/snapshot'
            );
            $paths[] = new restore_path_element(
                'vrmakerspace_contribution',
                '/activity/vrmakerspace/sessions/session/contributions/contribution'
            );
            $paths[] = new restore_path_element('vrmakerspace_usergrade', '/activity/vrmakerspace/usergrades/usergrade');
            $paths[] = new restore_path_element(
                'vrmakerspace_tutorial',
                '/activity/vrmakerspace/tutorialprogress/progress'
            );
        }
        return $this->prepare_activity_structure($paths);
    }

    /**
     * The activity.
     *
     * @param array $data the element's data
     * @return void
     */
    protected function process_vrmakerspace($data) {
        global $DB, $CFG;
        require_once($CFG->dirroot . '/mod/vrmakerspace/lib.php');

        $data = vrmakerspace_clean_instance_data((object)$data);
        $data->course = $this->get_courseid();
        $data->lostfiles = lost_files::encode(lost_files::decode($data->lostfiles ?? null));
        $newid = $DB->insert_record('vrmakerspace', $data);
        $this->apply_activity_instance($newid);
    }

    /**
     * One piece. The versions and shares of a piece that is not restored are left out with it.
     *
     * @param array $data the element's data
     * @return int|null SKIP_ALL_CHILDREN for a piece that is not restored
     */
    protected function process_vrmakerspace_session($data) {
        global $DB;

        $data = (object)$data;
        $oldid = $data->id;
        $data->vrmakerspaceid = $this->get_new_parentid('vrmakerspace');
        $groupid = (int)$data->groupid;
        $userid = (int)$data->userid;
        if (($groupid > 0) === ($userid > 0)) {
            return self::SKIP_ALL_CHILDREN;
        }
        if ($groupid) {
            $data->groupid = $this->get_mappingid('group', $groupid);
            $data->userid = 0;
        } else {
            $data->userid = $this->get_mappingid('user', $userid);
            $data->groupid = 0;
        }
        if (!$data->groupid && !$data->userid) {
            return self::SKIP_ALL_CHILDREN;
        }
        $data->startmodel = session_manager::clean_start_model((string)$data->startmodel);
        $data->status = (int)$data->status === session_manager::STATUS_CLOSED
            ? session_manager::STATUS_CLOSED : session_manager::STATUS_OPEN;
        $conditions = ['vrmakerspaceid' => $data->vrmakerspaceid, 'groupid' => $data->groupid, 'userid' => $data->userid];
        if ($DB->record_exists('vrmakerspace_sessions', $conditions)) {
            return self::SKIP_ALL_CHILDREN;
        }
        $newid = $DB->insert_record('vrmakerspace_sessions', $data);
        $this->set_mapping('vrmakerspace_session', $oldid, $newid);
        $this->sessions[(int)$newid] = (int)$oldid;
        return null;
    }

    /**
     * One version of a piece.
     *
     * @param array $data the element's data
     * @return void
     */
    protected function process_vrmakerspace_snapshot($data) {
        global $DB;

        $data = (object)$data;
        $oldid = $data->id;
        $data->sessionid = $this->get_new_parentid('vrmakerspace_session');
        if (!$data->sessionid) {
            return;
        }
        $data->userid = (int)$data->userid ? (int)$this->get_mappingid('user', $data->userid) : 0;
        $data->version = max(1, (int)$data->version);
        $data->opcount = max(0, (int)$data->opcount);
        $data->losthash = lost_files::clean_hash($data->losthash ?? null);
        if ($DB->record_exists('vrmakerspace_snapshots', ['sessionid' => $data->sessionid, 'version' => $data->version])) {
            return;
        }
        $newid = $DB->insert_record('vrmakerspace_snapshots', $data);
        $this->set_mapping('vrmakerspace_snapshot', $oldid, $newid, true);
    }

    /**
     * One member's share of a piece.
     *
     * @param array $data the element's data
     * @return void
     */
    protected function process_vrmakerspace_contribution($data) {
        global $DB;

        $data = (object)$data;
        $data->sessionid = $this->get_new_parentid('vrmakerspace_session');
        $data->userid = (int)$this->get_mappingid('user', $data->userid);
        if (!$data->sessionid || !$data->userid) {
            return;
        }
        if ($DB->record_exists('vrmakerspace_contrib', ['sessionid' => $data->sessionid, 'userid' => $data->userid])) {
            return;
        }
        $data->ops = max(0, (int)$data->ops);
        $data->added = max(0.0, (float)$data->added);
        $data->removed = max(0.0, (float)$data->removed);
        $data->timemodified = (int)$data->timemodified;
        $data->lastreport = (int)$data->lastreport;
        $DB->insert_record('vrmakerspace_contrib', $data);
    }

    /**
     * One grade.
     *
     * @param array $data the element's data
     * @return void
     */
    protected function process_vrmakerspace_usergrade($data) {
        global $DB;

        $data = (object)$data;
        $data->vrmakerspaceid = $this->get_new_parentid('vrmakerspace');
        $data->userid = $this->get_mappingid('user', $data->userid);
        if (!$data->userid) {
            return;
        }
        if ($DB->record_exists('vrmakerspace_grades', ['vrmakerspaceid' => $data->vrmakerspaceid, 'userid' => $data->userid])) {
            return;
        }
        // The same rule as the grading page (grader::save_grade()): a number from 0 to the activity's maximum, or none.
        $max = (float)$DB->get_field('vrmakerspace', 'grade', ['id' => $data->vrmakerspaceid], MUST_EXIST);
        $grade = $data->grade ?? null;
        if ($grade !== null && $grade !== '') {
            if (!is_numeric($grade) || (float)$grade < 0 || (float)$grade > $max) {
                return;
            }
            $data->grade = (float)$grade;
        } else {
            $data->grade = null;
        }
        $data->grader = (int)$data->grader ? (int)$this->get_mappingid('user', $data->grader) : 0;
        $data->timecreated = max(0, (int)($data->timecreated ?? 0));
        $data->timemodified = max(0, (int)($data->timemodified ?? 0));
        $DB->insert_record('vrmakerspace_grades', $data);
    }

    /**
     * One student's tutorial progress.
     *
     * @param array $data the element's data
     * @return void
     */
    protected function process_vrmakerspace_tutorial($data) {
        global $DB;

        $data = (object)$data;
        $oldid = $data->id;
        $data->vrmakerspaceid = $this->get_new_parentid('vrmakerspace');
        $data->userid = (int)$this->get_mappingid('user', $data->userid);
        if (!$data->vrmakerspaceid || !$data->userid) {
            return;
        }
        if ($DB->record_exists(tutorial::TABLE, ['vrmakerspaceid' => $data->vrmakerspaceid, 'userid' => $data->userid])) {
            return;
        }
        $vrmakerspace = $DB->get_record('vrmakerspace', ['id' => $data->vrmakerspaceid], 'id, methods, startmodel', MUST_EXIST);
        $steps = tutorial::applicable_steps((string)$vrmakerspace->methods, tutorial::model_first($vrmakerspace));
        $done = tutorial::clean_keys(tutorial::split_keys((string)($data->stepsdone ?? '')), $steps);
        $skipped = array_values(array_diff(
            tutorial::clean_keys(tutorial::split_keys((string)($data->stepsskipped ?? '')), $steps),
            $done
        ));
        $laststep = (string)($data->laststep ?? '');
        $record = (object)[
            'vrmakerspaceid' => $data->vrmakerspaceid,
            'userid' => $data->userid,
            'laststep' => in_array($laststep, $steps, true) ? $laststep : '',
            'stepsdone' => implode(',', $done),
            'stepsskipped' => implode(',', $skipped),
            'timecompleted' => max(0, (int)($data->timecompleted ?? 0)),
            'timemodified' => max(0, (int)($data->timemodified ?? 0)),
        ];
        $newid = $DB->insert_record(tutorial::TABLE, $record);
        $this->set_mapping('vrmakerspace_tutorial', $oldid, $newid);
    }

    /**
     * Restore the files once the rows exist.
     *
     * @return void
     */
    protected function after_execute() {
        global $DB;
        $this->add_related_files('mod_vrmakerspace', 'intro', null);
        $this->add_related_files('mod_vrmakerspace', 'startmodel', null);
        $this->add_related_files('mod_vrmakerspace', 'snapshots', 'vrmakerspace_snapshot');
        // Who saved a version stands in its row alone. Moodle gives a restored file a user: the one in an older backup, or
        // whoever restores.
        $DB->set_field('files', 'userid', null, [
            'contextid' => $this->task->get_contextid(),
            'component' => 'mod_vrmakerspace',
            'filearea' => session_manager::FILEAREA,
        ]);
        $this->note_lost_files();
        // Before the selections get this course's people: that changes the files, and a file is found by its content.
        lost_files::heal();
        $this->map_selection_authors();
    }

    /**
     * Remember what the files were that did not come: the backup lists each file with its SHA-1, also without "Include files".
     *
     * @return void
     */
    protected function note_lost_files(): void {
        global $DB;
        $contextid = $this->task->get_contextid();
        $vrmakerspaceid = $this->task->get_activityid();
        $lost = lost_files::decode($DB->get_field('vrmakerspace', 'lostfiles', ['id' => $vrmakerspaceid], MUST_EXIST));
        $listed = $DB->get_recordset('backup_files_temp', [
            'backupid' => $this->get_restoreid(),
            'contextid' => $this->task->get_old_contextid(),
            'component' => 'mod_vrmakerspace',
        ], '', 'id, filearea, itemid, info');
        foreach ($listed as $row) {
            $file = (object)backup_controller_dbops::decode_backup_temp_info($row->info);
            $hash = lost_files::clean_hash($file->contenthash ?? null);
            if ($hash === null || $file->filename === '.') {
                continue;
            }
            $insnapshots = $row->filearea === session_manager::FILEAREA;
            $itemid = $insnapshots ? (int)$this->get_mappingid('vrmakerspace_snapshot', $row->itemid) : 0;
            if ($insnapshots && !$itemid) {
                continue;
            }
            $exists = get_file_storage()->file_exists(
                $contextid,
                'mod_vrmakerspace',
                $row->filearea,
                $itemid,
                $file->filepath,
                $file->filename
            );
            if ($exists) {
                continue;
            }
            if ($insnapshots) {
                $DB->set_field('vrmakerspace_snapshots', 'losthash', $hash, ['id' => $itemid]);
            } else {
                $path = $file->filepath . $file->filename;
                $lost[$row->filearea . $path] = ['area' => $row->filearea, 'path' => $path, 'hash' => $hash];
            }
        }
        $listed->close();
        $json = lost_files::encode(lost_files::decode(lost_files::encode($lost)));
        $DB->set_field('vrmakerspace', 'lostfiles', $json, ['id' => $vrmakerspaceid]);
        if (lost_files::snapshots($vrmakerspaceid, context::instance_by_id($contextid)) || $json !== null) {
            $name = $DB->get_field('vrmakerspace', 'name', ['id' => $vrmakerspaceid]);
            $this->log(get_string('restoredwithoutfiles', 'mod_vrmakerspace', $name), backup::LOG_WARNING);
        }
    }

    /**
     * Keep the mesh selections in the restored versions under the restored people's ids: 'u' and the new user id, and
     * the companion peer id made from the new user and piece (companion_manager::peer_id(); it is made from the piece's
     * id, so it changes even when the users do not). A selection of someone not restored, or under an id this site did
     * not make, is dropped: it could not be found as anyone's later, to be exported or deleted.
     *
     * @return void
     */
    protected function map_selection_authors(): void {
        global $DB;
        if (!$this->sessions) {
            return;
        }
        $users = $DB->get_records_menu(
            'backup_ids_temp',
            ['backupid' => $this->get_restoreid(), 'itemname' => 'user'],
            '',
            'itemid, newitemid'
        );
        $context = context::instance_by_id($this->task->get_contextid());
        foreach ($this->sessions as $newid => $oldid) {
            $session = $DB->get_record('vrmakerspace_sessions', ['id' => $newid], '*', MUST_EXIST);
            $peers = null;
            $map = function (string $author) use ($users, $oldid, $newid, &$peers): ?string {
                if (preg_match('/^u([0-9]+)$/', $author, $match)) {
                    return empty($users[$match[1]]) ? null : 'u' . (int)$users[$match[1]];
                }
                if ($peers === null) {
                    $peers = [];
                    if (companion_manager::is_installed()) {
                        foreach ($users as $old => $new) {
                            if ($new) {
                                $from = companion_manager::peer_id((int)$old, $oldid);
                                $peers[$from] = companion_manager::peer_id((int)$new, $newid);
                            }
                        }
                    }
                }
                return $peers[$author] ?? null;
            };
            foreach (session_manager::map_snapshot_authors($session, $context, $map) as $version) {
                $a = ['piece' => (int)$newid, 'version' => $version];
                $this->log(get_string('log_meshemptied', 'vrmakerspace', $a), backup::LOG_WARNING);
            }
            // The groups' members are restored by now (the course's step comes before its activities).
            contribution_manager::note_saved_selections($session, $context);
        }
    }
}
