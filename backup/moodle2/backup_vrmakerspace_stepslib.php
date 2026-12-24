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
 * Backup structure step for mod_vrmakerspace.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Defines the structure of vrmakerspace.xml.
 *
 * The activity always; with user data, the pieces (sessions) with their versions (snapshots, and
 * their files) and their members' shares (contributions), the grades, and each student's tutorial
 * progress (written as tutorialprogress/progress: "tutorial" is a setting of the activity). A grade is written as
 * usergrade so no element contains a child of its own name. Live connections of pair work (peers and
 * their messages) last minutes and are never backed up.
 */
class backup_vrmakerspace_activity_structure_step extends backup_activity_structure_step {
    /**
     * Build the element tree.
     *
     * @return backup_nested_element
     */
    protected function define_structure() {
        $userinfo = (bool)$this->get_setting_value('userinfo');

        $vrmakerspace = new backup_nested_element('vrmakerspace', ['id'], [
            'name', 'intro', 'introformat', 'methods', 'moltarget', 'startmodel', 'workmode', 'connectmode', 'maxusers',
            'trackcontributions', 'grade', 'tutorial', 'tutorai', 'completiontutorial', 'tutorlisten', 'tutorspeak',
            'timecreated', 'timemodified', 'lostfiles',
        ]);

        $sessions = new backup_nested_element('sessions');
        $session = new backup_nested_element('session', ['id'], [
            'groupid', 'userid', 'startmodel', 'status', 'timecreated', 'timemodified',
        ]);

        $snapshots = new backup_nested_element('snapshots');
        $snapshot = new backup_nested_element('snapshot', ['id'], [
            'version', 'userid', 'opcount', 'filesize', 'timecreated', 'losthash',
        ]);

        $contributions = new backup_nested_element('contributions');
        $contribution = new backup_nested_element('contribution', ['id'], [
            'userid', 'ops', 'added', 'removed', 'timemodified', 'lastreport',
        ]);

        $usergrades = new backup_nested_element('usergrades');
        $usergrade = new backup_nested_element('usergrade', ['id'], [
            'userid', 'grade', 'grader', 'timecreated', 'timemodified',
        ]);

        $vrmakerspace->add_child($sessions);
        $sessions->add_child($session);
        $session->add_child($snapshots);
        $snapshots->add_child($snapshot);
        $session->add_child($contributions);
        $contributions->add_child($contribution);
        $tutorialprogress = new backup_nested_element('tutorialprogress');
        $progress = new backup_nested_element('progress', ['id'], [
            'userid', 'laststep', 'stepsdone', 'stepsskipped', 'timecompleted', 'timemodified',
        ]);

        $vrmakerspace->add_child($usergrades);
        $usergrades->add_child($usergrade);
        $vrmakerspace->add_child($tutorialprogress);
        $tutorialprogress->add_child($progress);

        $vrmakerspace->set_source_table('vrmakerspace', ['id' => backup::VAR_ACTIVITYID]);
        if ($userinfo) {
            $session->set_source_table('vrmakerspace_sessions', ['vrmakerspaceid' => backup::VAR_PARENTID], 'id ASC');
            $snapshot->set_source_table('vrmakerspace_snapshots', ['sessionid' => backup::VAR_PARENTID], 'version ASC');
            $contribution->set_source_table('vrmakerspace_contrib', ['sessionid' => backup::VAR_PARENTID], 'id ASC');
            $usergrade->set_source_table('vrmakerspace_grades', ['vrmakerspaceid' => backup::VAR_PARENTID], 'id ASC');
            $progress->set_source_table('vrmakerspace_tutorial', ['vrmakerspaceid' => backup::VAR_PARENTID], 'id ASC');
        }

        $session->annotate_ids('group', 'groupid');
        $session->annotate_ids('user', 'userid');
        $snapshot->annotate_ids('user', 'userid');
        $contribution->annotate_ids('user', 'userid');
        $usergrade->annotate_ids('user', 'userid');
        $usergrade->annotate_ids('user', 'grader');
        $progress->annotate_ids('user', 'userid');

        $vrmakerspace->annotate_files('mod_vrmakerspace', 'intro', null);
        $vrmakerspace->annotate_files('mod_vrmakerspace', 'startmodel', null);
        $snapshot->annotate_files('mod_vrmakerspace', 'snapshots', 'id');

        // Without "Include files" the activity's own files stay behind: say so in the backup's log.
        $this->warn_without_files($userinfo);

        return $this->prepare_activity_structure($vrmakerspace);
    }

    /**
     * Log a warning when "Include files" is off and the activity has files it needs.
     *
     * @param bool $userinfo whether the pieces are in the backup
     * @return void
     */
    protected function warn_without_files(bool $userinfo): void {
        global $DB;
        if ($this->get_setting_value('files')) {
            return;
        }
        $areas = $userinfo ? ['intro', 'startmodel', 'snapshots'] : ['intro', 'startmodel'];
        [$in, $params] = $DB->get_in_or_equal($areas, SQL_PARAMS_NAMED);
        $params += ['contextid' => $this->task->get_contextid(), 'folder' => '.'];
        $select = "contextid = :contextid AND component = 'mod_vrmakerspace' AND filearea {$in} AND filename <> :folder";
        if ($DB->record_exists_select('files', $select, $params)) {
            $name = $DB->get_field('vrmakerspace', 'name', ['id' => $this->task->get_activityid()]);
            $this->log(get_string('backupwithoutfiles', 'mod_vrmakerspace', $name), backup::LOG_WARNING);
        }
    }
}
