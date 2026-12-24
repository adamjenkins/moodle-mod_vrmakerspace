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

namespace mod_vrmakerspace\privacy;

use core_privacy\local\metadata\collection;
use core_privacy\local\request\approved_contextlist;
use core_privacy\local\request\approved_userlist;
use core_privacy\local\request\contextlist;
use core_privacy\local\request\helper;
use core_privacy\local\request\transform;
use core_privacy\local\request\userlist;
use core_privacy\local\request\writer;
use mod_vrmakerspace\local\pair_manager;
use mod_vrmakerspace\local\session_manager;
use mod_vrmakerspace\local\tutorial;

/**
 * Privacy provider for mod_vrmakerspace.
 *
 * Personal data: a user's own pieces (vrmakerspace_sessions with their userid) with every saved version
 * (vrmakerspace_snapshots and the snapshots file area), the versions they saved of a group's piece,
 * their grades (vrmakerspace_grades: as the graded user and as the grader), their share of a piece
 * (vrmakerspace_contrib), and, briefly, their live connections of pair work (vrmakerspace_peers) with the
 * connection messages they sent (vrmakerspace_signals), and their progress through the tutorial of a
 * tutorial-mode activity (vrmakerspace_tutorial). Working together live also sends data outside Moodle: to
 * the partner's browser (pair work) and to the companion service (companion work). Questions asked of the
 * tutor go to Moodle's AI subsystem (core_ai), which keeps its own record; the plugin stores none. With
 * the tutor's voice on, the tutor's answers and steps go to the site's speech service to be spoken, and
 * the student's spoken questions to be transcribed (or the browser's own speech recognition hears them,
 * after the student agreed: a user preference).
 *
 * Deleting one user deletes their own pieces, grades, shares, connections, messages and tutorial
 * progress. A group's
 * piece is the group's shared work, so it is kept, and the versions the user saved are anonymised
 * (userid 0).
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class provider implements
    \core_privacy\local\metadata\provider,
    \core_privacy\local\request\core_userlist_provider,
    \core_privacy\local\request\plugin\provider,
    \core_privacy\local\request\user_preference_provider {
    /** @var string This component. */
    private const COMPONENT = 'mod_vrmakerspace';

    /**
     * Describe the personal data stored.
     *
     * @param collection $collection the collection to add to
     * @return collection
     */
    public static function get_metadata(collection $collection): collection {
        $collection->add_database_table('vrmakerspace_sessions', [
            'userid' => 'privacy:metadata:sessions:userid',
            'groupid' => 'privacy:metadata:sessions:groupid',
            'timecreated' => 'privacy:metadata:sessions:timecreated',
            'timemodified' => 'privacy:metadata:sessions:timemodified',
        ], 'privacy:metadata:sessions');
        $collection->add_database_table('vrmakerspace_snapshots', [
            'userid' => 'privacy:metadata:snapshots:userid',
            'version' => 'privacy:metadata:snapshots:version',
            'opcount' => 'privacy:metadata:snapshots:opcount',
            'timecreated' => 'privacy:metadata:snapshots:timecreated',
            'losthash' => 'privacy:metadata:snapshots:losthash',
        ], 'privacy:metadata:snapshots');
        $collection->add_database_table('vrmakerspace_grades', [
            'userid' => 'privacy:metadata:grades:userid',
            'grade' => 'privacy:metadata:grades:grade',
            'grader' => 'privacy:metadata:grades:grader',
            'timemodified' => 'privacy:metadata:grades:timemodified',
        ], 'privacy:metadata:grades');
        $collection->add_database_table('vrmakerspace_contrib', [
            'userid' => 'privacy:metadata:contrib:userid',
            'ops' => 'privacy:metadata:contrib:ops',
            'added' => 'privacy:metadata:contrib:added',
            'removed' => 'privacy:metadata:contrib:removed',
            'timemodified' => 'privacy:metadata:contrib:timemodified',
        ], 'privacy:metadata:contrib');
        $collection->add_database_table('vrmakerspace_peers', [
            'userid' => 'privacy:metadata:peers:userid',
            'role' => 'privacy:metadata:peers:role',
            'lastseen' => 'privacy:metadata:peers:lastseen',
            'timecreated' => 'privacy:metadata:peers:timecreated',
        ], 'privacy:metadata:peers');
        $collection->add_database_table('vrmakerspace_signals', [
            'fromuserid' => 'privacy:metadata:signals:fromuserid',
            'payload' => 'privacy:metadata:signals:payload',
            'timecreated' => 'privacy:metadata:signals:timecreated',
        ], 'privacy:metadata:signals');
        $collection->add_database_table('vrmakerspace_tutorial', [
            'userid' => 'privacy:metadata:vrmakerspace_tutorial:userid',
            'laststep' => 'privacy:metadata:vrmakerspace_tutorial:laststep',
            'stepsdone' => 'privacy:metadata:vrmakerspace_tutorial:stepsdone',
            'stepsskipped' => 'privacy:metadata:vrmakerspace_tutorial:stepsskipped',
            'timecompleted' => 'privacy:metadata:vrmakerspace_tutorial:timecompleted',
            'timemodified' => 'privacy:metadata:vrmakerspace_tutorial:timemodified',
        ], 'privacy:metadata:vrmakerspace_tutorial');
        $collection->add_subsystem_link('core_files', [], 'privacy:metadata:core_files');
        $collection->add_subsystem_link('core_ai', [], 'privacy:metadata:core_ai');
        $collection->add_external_location_link('pairpartner', [
            'fullname' => 'privacy:metadata:pairpartner:fullname',
            'address' => 'privacy:metadata:pairpartner:address',
            'edits' => 'privacy:metadata:pairpartner:edits',
        ], 'privacy:metadata:pairpartner');
        $collection->add_external_location_link('iceservers', [
            'address' => 'privacy:metadata:iceservers:address',
        ], 'privacy:metadata:iceservers');
        $collection->add_external_location_link('vrroomsync', [
            'fullname' => 'privacy:metadata:vrroomsync:fullname',
            'peerid' => 'privacy:metadata:vrroomsync:peerid',
            'edits' => 'privacy:metadata:vrroomsync:edits',
        ], 'privacy:metadata:vrroomsync');

        // The tutor's voice: each server-side speech engine the site may use (classes/speech/engine), and
        // the browser's own recognition and read-aloud. The tutor's latest answer is cached for an hour to be spoken.
        foreach (array_keys(\mod_vrmakerspace\speech\registry::ENGINES) as $engine) {
            $collection->add_external_location_link('speech_' . $engine, [
                'audio' => 'privacy:metadata:speechserver:audio',
                'answer' => 'privacy:metadata:speechserver:answer',
            ], 'privacy:metadata:speech_' . $engine);
        }
        $collection->add_external_location_link('browserspeech', [
            'audio' => 'privacy:metadata:browserspeech:audio',
            'readaloud' => 'privacy:metadata:browserspeech:readaloud',
        ], 'privacy:metadata:browserspeech');
        $collection->add_user_preference(tutorial::CONSENT_PREFERENCE, 'privacy:metadata:preference:speechconsent');
        return $collection;
    }

    /**
     * Export the user's answer to the cloud speech recognition question (as mod_talkwithai's, same author).
     *
     * @param int $userid the user
     * @return void
     */
    public static function export_user_preferences(int $userid): void {
        $consent = get_user_preferences(tutorial::CONSENT_PREFERENCE, null, $userid);
        if ($consent === null) {
            return;
        }
        writer::export_user_preference(
            self::COMPONENT,
            tutorial::CONSENT_PREFERENCE,
            transform::yesno((bool)$consent),
            get_string('privacy:preference:speechconsent', 'vrmakerspace')
        );
    }

    /**
     * The SQL (one id column) of the activity ids with data of a user, and its parameters.
     *
     * @param int $userid the user
     * @return array [string $sql, array $params]
     */
    private static function activities_of_user_sql(int $userid): array {
        $sql = "SELECT s.vrmakerspaceid
                  FROM {vrmakerspace_sessions} s
                 WHERE s.userid = :u1
                 UNION
                SELECT s.vrmakerspaceid
                  FROM {vrmakerspace_sessions} s
                  JOIN {vrmakerspace_snapshots} sn ON sn.sessionid = s.id
                 WHERE sn.userid = :u2
                 UNION
                SELECT g.vrmakerspaceid
                  FROM {vrmakerspace_grades} g
                 WHERE g.userid = :u3 OR g.grader = :u4
                 UNION
                SELECT s.vrmakerspaceid
                  FROM {vrmakerspace_sessions} s
                  JOIN {vrmakerspace_contrib} c ON c.sessionid = s.id
                 WHERE c.userid = :u5
                 UNION
                SELECT s.vrmakerspaceid
                  FROM {vrmakerspace_sessions} s
                  JOIN {vrmakerspace_peers} p ON p.sessionid = s.id
                 WHERE p.userid = :u6
                 UNION
                SELECT s.vrmakerspaceid
                  FROM {vrmakerspace_sessions} s
                  JOIN {vrmakerspace_signals} sg ON sg.sessionid = s.id
                 WHERE sg.fromuserid = :u7
                 UNION
                SELECT t.vrmakerspaceid
                  FROM {vrmakerspace_tutorial} t
                 WHERE t.userid = :u8";
        $params = [];
        foreach (range(1, 8) as $n) {
            $params['u' . $n] = $userid;
        }
        return [$sql, $params];
    }

    /**
     * The contexts holding data of a user.
     *
     * @param int $userid the user
     * @return contextlist
     */
    public static function get_contexts_for_userid(int $userid): contextlist {
        [$activitysql, $params] = self::activities_of_user_sql($userid);
        $sql = "SELECT ctx.id
                  FROM {context} ctx
                  JOIN {course_modules} cm ON cm.id = ctx.instanceid AND ctx.contextlevel = :contextlevel
                  JOIN {modules} m ON m.id = cm.module AND m.name = :modname
                 WHERE cm.instance IN ($activitysql)";
        $contextlist = new contextlist();
        $contextlist->add_from_sql($sql, $params + ['contextlevel' => CONTEXT_MODULE, 'modname' => 'vrmakerspace']);
        return $contextlist;
    }

    /**
     * The users with data in a context.
     *
     * @param userlist $userlist the list to add to
     * @return void
     */
    public static function get_users_in_context(userlist $userlist): void {
        $context = $userlist->get_context();
        $vrmakerspaceid = self::activity_id($context);
        if (!$vrmakerspaceid) {
            return;
        }
        $params = ['id' => $vrmakerspaceid];
        $sql = 'SELECT userid FROM {vrmakerspace_sessions} WHERE vrmakerspaceid = :id AND userid > 0';
        $userlist->add_from_sql('userid', $sql, $params);
        $userlist->add_from_sql('userid', 'SELECT sn.userid FROM {vrmakerspace_snapshots} sn
                JOIN {vrmakerspace_sessions} s ON s.id = sn.sessionid WHERE s.vrmakerspaceid = :id AND sn.userid > 0', $params);
        $userlist->add_from_sql('userid', 'SELECT userid FROM {vrmakerspace_grades} WHERE vrmakerspaceid = :id', $params);
        $sql = 'SELECT grader FROM {vrmakerspace_grades} WHERE vrmakerspaceid = :id AND grader > 0';
        $userlist->add_from_sql('grader', $sql, $params);
        $userlist->add_from_sql('userid', 'SELECT userid FROM {vrmakerspace_tutorial} WHERE vrmakerspaceid = :id', $params);
        $live = ['vrmakerspace_contrib' => 'userid', 'vrmakerspace_peers' => 'userid', 'vrmakerspace_signals' => 'fromuserid'];
        foreach ($live as $table => $field) {
            $userlist->add_from_sql($field, "SELECT t.{$field} AS {$field} FROM {{$table}} t
                    JOIN {vrmakerspace_sessions} s ON s.id = t.sessionid WHERE s.vrmakerspaceid = :id", $params);
        }
    }

    /**
     * Export the data of a user.
     *
     * @param approved_contextlist $contextlist the approved contexts
     * @return void
     */
    public static function export_user_data(approved_contextlist $contextlist): void {
        global $DB;

        $userid = (int)$contextlist->get_user()->id;
        foreach ($contextlist->get_contexts() as $context) {
            $vrmakerspaceid = self::activity_id($context);
            if (!$vrmakerspaceid) {
                continue;
            }
            $data = helper::get_context_data($context, $contextlist->get_user());
            helper::export_context_files($context, $contextlist->get_user());

            $pieces = [];
            $sessions = $DB->get_records('vrmakerspace_sessions', ['vrmakerspaceid' => $vrmakerspaceid], 'id ASC');
            foreach ($sessions as $session) {
                $own = (int)$session->userid === $userid;
                $versions = [];
                foreach (session_manager::get_snapshots((int)$session->id) as $snapshot) {
                    if (!$own && (int)$snapshot->userid !== $userid) {
                        continue;
                    }
                    $versions[] = (object)[
                        'version' => (int)$snapshot->version,
                        'savedbyyou' => transform::yesno((int)$snapshot->userid === $userid),
                        'operations' => (int)$snapshot->opcount,
                        'timesaved' => transform::datetime($snapshot->timecreated),
                    ];
                    writer::with_context($context)->export_area_files(
                        [get_string('privacy:path:sculpture', 'mod_vrmakerspace', (int)$session->id)],
                        self::COMPONENT,
                        session_manager::FILEAREA,
                        (int)$snapshot->id
                    );
                }
                $live = self::live_data((int)$session->id, $userid);
                $selections = $own ? [] : self::selections($session, $context, $userid);
                if (!$own && !$versions && !$live && !$selections) {
                    continue;
                }
                if ($selections) {
                    $live['yourselections'] = $selections;
                }
                $pieces[] = (object)([
                    'piece' => (int)$session->id,
                    'yourown' => transform::yesno($own),
                    'timecreated' => transform::datetime($session->timecreated),
                    'timemodified' => transform::datetime($session->timemodified),
                    'versions' => $versions,
                ] + $live);
            }
            if ($pieces) {
                $data->pieces = $pieces;
            }

            $grade = $DB->get_record('vrmakerspace_grades', ['vrmakerspaceid' => $vrmakerspaceid, 'userid' => $userid]);
            if ($grade) {
                $data->grade = $grade->grade === null ? null : format_float((float)$grade->grade, 2);
                $data->timegraded = transform::datetime($grade->timemodified);
            }
            $given = $DB->count_records('vrmakerspace_grades', ['vrmakerspaceid' => $vrmakerspaceid, 'grader' => $userid]);
            if ($given) {
                $data->gradesgiven = $given;
            }
            $progress = tutorial::get_progress($vrmakerspaceid, $userid);
            if ($progress) {
                $data->tutorial = (object)[
                    'laststep' => (string)$progress->laststep,
                    'stepsdone' => tutorial::split_keys($progress->stepsdone),
                    'stepsskipped' => tutorial::split_keys($progress->stepsskipped),
                    'timecompleted' => (int)$progress->timecompleted ? transform::datetime($progress->timecompleted) : null,
                    'timemodified' => transform::datetime($progress->timemodified),
                ];
            }
            writer::with_context($context)->export_data([], $data);
        }
    }

    /**
     * Delete everyone's data in a context.
     *
     * @param \context $context the context
     * @return void
     */
    public static function delete_data_for_all_users_in_context(\context $context): void {
        global $DB;
        $vrmakerspaceid = self::activity_id($context);
        if (!$vrmakerspaceid) {
            return;
        }
        session_manager::delete_all((object)['id' => $vrmakerspaceid], $context);
        $DB->delete_records('vrmakerspace_grades', ['vrmakerspaceid' => $vrmakerspaceid]);
        tutorial::delete_for_activity($vrmakerspaceid);
    }

    /**
     * Delete one user's data in the approved contexts.
     *
     * @param approved_contextlist $contextlist the approved contexts
     * @return void
     */
    public static function delete_data_for_user(approved_contextlist $contextlist): void {
        $userid = (int)$contextlist->get_user()->id;
        foreach ($contextlist->get_contexts() as $context) {
            self::delete_users_in_context($context, [$userid]);
        }
    }

    /**
     * Delete the data of several users in one context.
     *
     * @param approved_userlist $userlist the approved users
     * @return void
     */
    public static function delete_data_for_users(approved_userlist $userlist): void {
        self::delete_users_in_context($userlist->get_context(), array_map('intval', $userlist->get_userids()));
    }

    /**
     * Delete the data of users in one context.
     *
     * @param \context $context the context
     * @param int[] $userids the users
     * @return void
     */
    private static function delete_users_in_context(\context $context, array $userids): void {
        global $DB;
        $vrmakerspaceid = self::activity_id($context);
        if (!$vrmakerspaceid || !$userids) {
            return;
        }
        [$usersql, $userparams] = $DB->get_in_or_equal($userids, SQL_PARAMS_NAMED);
        $params = ['vrmakerspaceid' => $vrmakerspaceid] + $userparams;

        // Their own pieces, with every version.
        $select = "vrmakerspaceid = :vrmakerspaceid AND userid $usersql";
        $sessions = $DB->get_records_select('vrmakerspace_sessions', $select, $params);
        session_manager::delete_sessions($sessions, $context);

        // Versions of a group's piece they saved: kept for the group, anonymised.
        $DB->set_field_select(
            'vrmakerspace_snapshots',
            'userid',
            0,
            "userid $usersql AND sessionid IN (SELECT id FROM {vrmakerspace_sessions} WHERE vrmakerspaceid = :vrmakerspaceid)",
            $params
        );

        $DB->delete_records_select('vrmakerspace_grades', "vrmakerspaceid = :vrmakerspaceid AND userid $usersql", $params);
        $DB->set_field_select('vrmakerspace_grades', 'grader', 0, "vrmakerspaceid = :vrmakerspaceid AND grader $usersql", $params);
        tutorial::delete_for_users($vrmakerspaceid, $userids);

        // Their shares of the group's pieces, their live connections and the messages they sent.
        $insessions = "sessionid IN (SELECT id FROM {vrmakerspace_sessions} WHERE vrmakerspaceid = :vrmakerspaceid)";
        $DB->delete_records_select('vrmakerspace_contrib', "userid $usersql AND $insessions", $params);
        $sessionids = array_map(
            'intval',
            $DB->get_fieldset_select('vrmakerspace_sessions', 'id', 'vrmakerspaceid = ?', [$vrmakerspaceid])
        );
        foreach ($userids as $userid) {
            pair_manager::purge_user((int)$userid, $sessionids);
        }

        // What they had selected in the mesh, kept inside the saved versions of the group's piece under their user id or,
        // in group work through the companion, their peer id in that piece: each file rewritten once.
        foreach ($DB->get_records('vrmakerspace_sessions', ['vrmakerspaceid' => $vrmakerspaceid]) as $session) {
            $authors = [];
            foreach ($userids as $userid) {
                $authors = array_merge($authors, session_manager::author_ids((int)$userid, (int)$session->id));
            }
            foreach (session_manager::remove_author_from_snapshots($session, $context, $authors) as $version) {
                if (CLI_SCRIPT) {
                    mtrace(get_string('log_meshemptied', 'vrmakerspace', ['piece' => (int)$session->id, 'version' => $version]));
                }
            }
        }
    }

    /**
     * What a user had selected in the mesh, kept in the saved versions of someone else's (a group's) piece under their
     * user id or companion peer id, for the export.
     *
     * @param \stdClass $session the session row
     * @param \context $context the activity context
     * @param int $userid the user
     * @return array version number => selection rows
     */
    private static function selections(\stdClass $session, \context $context, int $userid): array {
        $authors = session_manager::author_ids($userid, (int)$session->id);
        $found = [];
        foreach (session_manager::get_snapshots((int)$session->id) as $snapshot) {
            $file = session_manager::get_snapshot_file($snapshot, $context);
            $rows = $file ? session_manager::author_selections($file->get_content(), $authors) : [];
            if ($rows) {
                $found[(int)$snapshot->version] = $rows;
            }
        }
        return $found;
    }

    /**
     * A user's share of a piece, live connections and messages sent, for the export.
     *
     * @param int $sessionid the session id
     * @param int $userid the user
     * @return array with the keys contribution, connections and connectionmessages, each only when there is data
     */
    private static function live_data(int $sessionid, int $userid): array {
        global $DB;
        $data = [];
        $contrib = $DB->get_record('vrmakerspace_contrib', ['sessionid' => $sessionid, 'userid' => $userid]);
        if ($contrib) {
            $data['contribution'] = (object)[
                'operations' => (int)$contrib->ops,
                'addedmm3' => format_float((float)$contrib->added, 2),
                'removedmm3' => format_float((float)$contrib->removed, 2),
                'timemodified' => transform::datetime($contrib->timemodified),
            ];
        }
        $connections = [];
        foreach ($DB->get_records('vrmakerspace_peers', ['sessionid' => $sessionid, 'userid' => $userid], 'id ASC') as $peer) {
            $connections[] = (object)[
                'role' => (string)$peer->role,
                'timecreated' => transform::datetime($peer->timecreated),
                'lastseen' => transform::datetime($peer->lastseen),
            ];
        }
        if ($connections) {
            $data['connections'] = $connections;
        }
        $messages = [];
        $signals = $DB->get_records('vrmakerspace_signals', ['sessionid' => $sessionid, 'fromuserid' => $userid], 'id ASC');
        foreach ($signals as $signal) {
            $messages[] = (object)[
                'timecreated' => transform::datetime($signal->timecreated),
                'message' => (string)$signal->payload,
            ];
        }
        if ($messages) {
            $data['connectionmessages'] = $messages;
        }
        return $data;
    }

    /**
     * The activity id of a module context of this module.
     *
     * @param \context $context the context
     * @return int the vrmakerspace id, or 0 when the context is not one of this module
     */
    private static function activity_id(\context $context): int {
        if ($context->contextlevel != CONTEXT_MODULE) {
            return 0;
        }
        $cm = get_coursemodule_from_id('vrmakerspace', $context->instanceid);
        return $cm ? (int)$cm->instance : 0;
    }
}
