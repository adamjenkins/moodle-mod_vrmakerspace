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
 * Template data for the activity, grading and studio pages.
 *
 * Every string returned for a template is plain text, escaped by Mustache; names are never marked up.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class view_helper {
    /**
     * One version in the history table.
     *
     * @param \stdClass $snapshot the vrmakerspace_snapshots row
     * @param \context_module $context the activity context
     * @param array $authors user id => full name, filled as users are looked up
     * @param bool $lost whether its file is not there (lost_files)
     * @return array
     */
    public static function snapshot_row(
        \stdClass $snapshot,
        \context_module $context,
        array &$authors,
        bool $lost = false
    ): array {
        $userid = (int)$snapshot->userid;
        return [
            'version' => (int)$snapshot->version,
            'savedby' => $userid ? self::user_name($userid, $context, $authors) : get_string('anonymised', 'vrmakerspace'),
            'timesaved' => userdate($snapshot->timecreated),
            'size' => display_size((int)$snapshot->filesize),
            'timecreated' => (int)$snapshot->timecreated,
            'filesize' => (int)$snapshot->filesize,
            'lost' => $lost,
            'url' => $lost ? '' : session_manager::snapshot_url($snapshot, $context)->out(false),
            'viewurl' => $lost ? ''
                : self::studio_url($context, (int)$snapshot->sessionid, (int)$snapshot->version)->out(false),
        ];
    }

    /**
     * Look up, in one query each, the names a list of pieces shows: the owners' and the members' with a share, and the
     * groups'. user_name() and owner_name() then find them in $names.
     *
     * @param \stdClass[] $sessions vrmakerspace_sessions rows
     * @param array $summaries session id => contribution_manager::summary(), for the members with a share
     * @param \context_module $context the activity context
     * @param array $names user id => full name, and 'g' . group id => group name; filled here
     * @param int[] $more other users the page names
     */
    public static function prefetch_names(
        array $sessions,
        array $summaries,
        \context_module $context,
        array &$names,
        array $more = []
    ): void {
        global $DB;
        $userids = $more;
        $groupids = [];
        foreach ($sessions as $session) {
            if ((int)$session->groupid) {
                $groupids[] = (int)$session->groupid;
            } else {
                $userids[] = (int)$session->userid;
            }
        }
        foreach ($summaries as $summary) {
            foreach ($summary as $item) {
                $userids[] = (int)$item['userid'];
            }
        }
        $userids = array_values(array_diff(array_unique(array_map('intval', $userids)), array_keys($names)));
        if ($userids) {
            $users = $DB->get_records_list('user', 'id', $userids);
            $viewfullnames = has_capability('moodle/site:viewfullnames', $context);
            foreach ($userids as $userid) {
                $names[$userid] = isset($users[$userid]) ? fullname($users[$userid], $viewfullnames) : '';
            }
        }
        $groupids = array_values(array_unique($groupids));
        if ($groupids) {
            $groups = $DB->get_records_list('groups', 'id', $groupids, '', 'id, name');
            foreach ($groupids as $groupid) {
                $names['g' . $groupid] = isset($groups[$groupid]) ? $groups[$groupid]->name : '';
            }
        }
    }

    /**
     * A user's full name, looked up once per page.
     *
     * @param int $userid the user
     * @param \context_module $context the activity context
     * @param array $names user id => full name, filled as users are looked up
     * @return string plain text ('' for a deleted user)
     */
    public static function user_name(int $userid, \context_module $context, array &$names): string {
        global $DB;
        if (!array_key_exists($userid, $names)) {
            $user = $DB->get_record('user', ['id' => $userid]);
            $names[$userid] = $user ? fullname($user, has_capability('moodle/site:viewfullnames', $context)) : '';
        }
        return $names[$userid];
    }

    /**
     * The name of a piece's owner: the group's name, or the user's full name.
     *
     * @param \stdClass $session the session row
     * @param \context_module $context the activity context
     * @param array $names user id => full name, filled as users are looked up (and 'g' . group id => the group's name)
     * @return string plain text
     */
    public static function owner_name(\stdClass $session, \context_module $context, array &$names): string {
        if ((int)$session->groupid) {
            $key = 'g' . (int)$session->groupid;
            $name = array_key_exists($key, $names) ? $names[$key] : groups_get_group_name((int)$session->groupid);
            // Plain text for Mustache to escape: format_string() escapes "&", which would show doubled.
            return html_entity_decode(
                format_string((string)$name, true, ['context' => $context]),
                ENT_QUOTES | ENT_HTML5,
                'UTF-8'
            );
        }
        return self::user_name((int)$session->userid, $context, $names);
    }

    /**
     * The address of the studio.
     *
     * @param \context_module $context the activity context
     * @param int $sessionid a piece, or 0 for the user's own
     * @param int $version a saved version to look at, or 0 for the current piece
     * @param int $groupid for the user's own group piece: which group (0 for the first)
     * @return \moodle_url
     */
    public static function studio_url(
        \context_module $context,
        int $sessionid = 0,
        int $version = 0,
        int $groupid = 0
    ): \moodle_url {
        $params = ['id' => $context->instanceid];
        if ($sessionid) {
            $params['session'] = $sessionid;
        }
        if ($version) {
            $params['version'] = $version;
        }
        if ($groupid) {
            $params['group'] = $groupid;
        }
        return new \moodle_url('/mod/vrmakerspace/studio.php', $params);
    }

    /**
     * Every piece of an activity a teacher may see: in separate groups without access to all
     * groups, only the work of the teacher's own groups and of their members.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \cm_info|\stdClass $cm the course module
     * @param \context_module $context the activity context
     * @return \stdClass[] vrmakerspace_sessions rows keyed by id, oldest first
     */
    public static function visible_sessions(\stdClass $vrmakerspace, $cm, \context_module $context): array {
        global $DB, $USER;
        $sessions = $DB->get_records('vrmakerspace_sessions', ['vrmakerspaceid' => $vrmakerspace->id], 'id ASC');
        // The same rule as session_manager::can_view() for one piece, with the members looked up once.
        $groups = session_manager::visible_groups($cm, $context, (int)$USER->id);
        if ($groups === null) {
            return $sessions;
        }
        $members = session_manager::members_of_groups($groups);
        return array_filter($sessions, fn($session) => session_manager::in_visible_groups($session, $groups, $members));
    }

    /**
     * Every piece a teacher may see, as rows of the activity page's table.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \cm_info|\stdClass $cm the course module
     * @param \context_module $context the activity context
     * @param bool $canmanage whether to give each row its management links
     * @param array $names user id => full name, filled as users are looked up
     * @return array the rows
     */
    public static function all_pieces(
        \stdClass $vrmakerspace,
        $cm,
        \context_module $context,
        bool $canmanage,
        array &$names
    ): array {
        $istutorial = tutorial::is_enabled($vrmakerspace);
        $tracked = session_manager::is_group_work($vrmakerspace) && !empty($vrmakerspace->trackcontributions);
        $rows = [];
        $tutorialprogress = $istutorial ? tutorial::get_all_progress((int)$vrmakerspace->id) : [];
        $methods = session_manager::methods($vrmakerspace);
        $modelfirst = tutorial::model_first($vrmakerspace);
        $sessions = self::visible_sessions($vrmakerspace, $cm, $context);
        $ids = array_keys($sessions);
        $latests = session_manager::latest_snapshots($ids);
        $lost = lost_files::snapshots((int)$vrmakerspace->id, $context);
        $summaries = $tracked ? contribution_manager::summaries($ids) : [];
        self::prefetch_names($sessions, $summaries, $context, $names);
        foreach ($sessions as $session) {
            $latest = $latests[(int)$session->id] ?? null;
            $islost = $latest && isset($lost[$latest->id]);
            $contributions = [];
            if ($tracked) {
                $summary = $summaries[(int)$session->id] ?? [];
                foreach (self::contribution_rows((int)$session->id, $context, $names, $summary) as $row) {
                    $a = ['name' => $row['name'], 'share' => $row['share']];
                    $contributions[] = get_string('contributionof', 'vrmakerspace', $a);
                }
            }
            $rows[] = [
                'owner' => self::owner_name($session, $context, $names),
                'versions' => $latest ? (int)$latest->version : 0,
                'lastsaved' => $latest ? userdate($latest->timecreated) : get_string('never'),
                'lastsavedtime' => $latest ? (int)$latest->timecreated : 0,
                'status' => self::status_text($session),
                'lost' => $islost,
                'url' => $latest && !$islost ? session_manager::snapshot_url($latest, $context)->out(false) : '',
                'viewurl' => $latest && !$islost ? self::studio_url($context, (int)$session->id)->out(false) : '',
                'contributions' => implode(', ', $contributions),
                'tutorial' => $istutorial ? self::tutorial_text($session, $tutorialprogress, $methods, $modelfirst) : '',
                'managelinks' => $canmanage ? self::manage_links($session, $context) : [],
            ];
        }
        return $rows;
    }

    /**
     * The members' shares of a piece, for a table.
     *
     * @param int $sessionid the session id
     * @param \context_module $context the activity context
     * @param array $names user id => full name, filled as users are looked up
     * @param array|null $summary contribution_manager::summary() of the piece when already known
     * @return array list of ['userid', 'name', 'ops', 'share' (formatted percentage), 'added', 'removed', and the
     *     unformatted 'sharevalue', 'addedvalue' and 'removedvalue' to sort by]
     */
    public static function contribution_rows(
        int $sessionid,
        \context_module $context,
        array &$names,
        ?array $summary = null
    ): array {
        $rows = [];
        foreach ($summary ?? contribution_manager::summary($sessionid) as $item) {
            $rows[] = [
                'userid' => $item['userid'],
                'name' => self::user_name($item['userid'], $context, $names),
                'ops' => $item['ops'],
                'share' => format_float($item['share'], 1) . '%',
                'added' => format_float($item['added'] / 1000, 1),
                'removed' => format_float($item['removed'] / 1000, 1),
                'sharevalue' => (float)$item['share'],
                'addedvalue' => (float)$item['added'],
                'removedvalue' => (float)$item['removed'],
            ];
        }
        return $rows;
    }

    /**
     * The text of an activity's ways of making.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @return string
     */
    public static function methods_text(\stdClass $vrmakerspace): string {
        return get_string('methods_' . session_manager::methods($vrmakerspace), 'vrmakerspace');
    }

    /**
     * The activity page's "Starting model" line. With molecules only there is none: a molecule always starts from nothing,
     * and the "Molecule to build" line says what to make. With molecules among other ways, an empty start says that a piece
     * starts from an atom or a shape, not only "with the shape tools".
     *
     * @param \stdClass $vrmakerspace the activity row (methods, startmodel)
     * @return string the text, or '' for no line
     */
    public static function start_model_text(\stdClass $vrmakerspace): string {
        $methods = session_manager::methods($vrmakerspace);
        if ($methods === session_manager::METHODS_MOLECULE) {
            return '';
        }
        $start = session_manager::clean_start_model($vrmakerspace->startmodel);
        if ($start === 'empty' && session_manager::has_molecules($methods)) {
            return get_string('startmodel_emptymolecules', 'vrmakerspace');
        }
        return get_string('startmodel_' . $start, 'vrmakerspace');
    }

    /**
     * The text of a status.
     *
     * @param \stdClass $session the session row
     * @return string
     */
    public static function status_text(\stdClass $session): string {
        return get_string((int)$session->status === session_manager::STATUS_OPEN ? 'statusopen' : 'statusclosed', 'vrmakerspace');
    }

    /**
     * The management links of a piece (close or reopen, reset), for users with managesessions.
     *
     * @param \stdClass $session the session row
     * @param \context_module $context the activity context
     * @param string $returnto the page to come back to: view or grade
     * @return array list of ['label' => string, 'url' => string]
     */
    public static function manage_links(\stdClass $session, \context_module $context, string $returnto = 'view'): array {
        $actions = [(int)$session->status === session_manager::STATUS_OPEN ? 'close' : 'reopen', 'reset'];
        $links = [];
        foreach ($actions as $action) {
            $links[] = [
                'action' => $action,
                'label' => get_string('manage_' . $action, 'vrmakerspace'),
                'url' => (new \moodle_url('/mod/vrmakerspace/manage.php', [
                    'id' => $context->instanceid,
                    'session' => (int)$session->id,
                    'action' => $action,
                    'returnto' => $returnto,
                ]))->out(false),
            ];
        }
        return $links;
    }

    /**
     * A student's own tutorial, for the activity page: the studio button's label and the progress.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row (in tutorial mode)
     * @param int $userid the student
     * @return array{label: string, status: string, finished: bool}
     */
    public static function own_tutorial(\stdClass $vrmakerspace, int $userid): array {
        $summary = tutorial::summary(
            tutorial::get_progress((int)$vrmakerspace->id, $userid),
            session_manager::methods($vrmakerspace),
            tutorial::model_first($vrmakerspace)
        );
        $label = 'tutorialstart';
        if ($summary['finished']) {
            $label = 'openstudio';
        } else if ($summary['started']) {
            $label = 'tutorialcontinue';
        }
        return [
            'label' => get_string($label, 'vrmakerspace'),
            'status' => $summary['text'],
            'finished' => $summary['finished'],
        ];
    }

    /**
     * The tutorial progress of the owner of a piece, for the teachers' table.
     *
     * @param \stdClass $session the session row
     * @param \stdClass[] $progress every student's progress row, keyed by user id (tutorial::get_all_progress())
     * @param string $methods the activity's ways of making
     * @param bool $modelfirst whether the studio opens with a polygon mesh (tutorial::model_first())
     * @return string plain text ('' for a group's piece)
     */
    public static function tutorial_text(\stdClass $session, array $progress, string $methods, bool $modelfirst = false): string {
        if ((int)$session->groupid || !(int)$session->userid) {
            return '';
        }
        return tutorial::summary($progress[(int)$session->userid] ?? null, $methods, $modelfirst)['text'];
    }

    /**
     * The version history of a piece, as a table with click-to-sort headers.
     *
     * @param array $rows snapshot_row() of each version
     * @param \moodle_url $baseurl the page
     * @return string HTML
     */
    public static function versions_table(array $rows, \moodle_url $baseurl): string {
        $columns = [
            'version' => get_string('version', 'vrmakerspace'),
            'savedby' => get_string('savedby', 'vrmakerspace'),
            'timesaved' => get_string('timesaved', 'vrmakerspace'),
            'size' => get_string('size'),
            'actions' => get_string('actions'),
        ];
        $table = [];
        foreach ($rows as $row) {
            $actions = self::piece_links($row['viewurl'], $row['url'], [], !empty($row['lost']));
            $table[] = [
                'cells' => [
                    'version' => (string)(int)$row['version'],
                    'savedby' => s($row['savedby']),
                    'timesaved' => s($row['timesaved']),
                    'size' => s($row['size']),
                    'actions' => $actions,
                ],
                'sort' => [
                    'version' => (int)$row['version'],
                    'savedby' => (string)$row['savedby'],
                    'timesaved' => (int)$row['timecreated'],
                    'size' => (int)$row['filesize'],
                ],
            ];
        }
        return table_helper::render(
            'mod_vrmakerspace-versions',
            $baseurl,
            $columns,
            $table,
            'version',
            SORT_DESC,
            ['actions'],
            'v'
        );
    }

    /**
     * The links of a row in the tables of versions and pieces (templates/piecelinks.mustache).
     *
     * @param string $viewurl the piece in 3D, or ''
     * @param string $backupurl its file, or ''
     * @param array $managelinks manage_links(), for those who may close and reopen
     * @param bool $lost whether the file of the version is not there
     * @return string HTML
     */
    protected static function piece_links(
        string $viewurl,
        string $backupurl,
        array $managelinks = [],
        bool $lost = false
    ): string {
        global $OUTPUT;
        return $OUTPUT->render_from_template('mod_vrmakerspace/piecelinks', [
            'viewurl' => $viewurl,
            'backupurl' => $backupurl,
            'lost' => $lost,
            'managelinks' => array_values($managelinks),
        ]);
    }

    /**
     * Every piece a teacher may see, as a table with click-to-sort headers.
     *
     * @param array $rows all_pieces()
     * @param \moodle_url $baseurl the page
     * @param bool $tracked whether to show the contributions column
     * @param bool $istutorial whether to show the tutorial column
     * @return string HTML
     */
    public static function pieces_table(array $rows, \moodle_url $baseurl, bool $tracked, bool $istutorial): string {
        $columns = [
            'owner' => get_string('owner', 'vrmakerspace'),
            'versions' => get_string('versions', 'vrmakerspace'),
            'lastsaved' => get_string('lastsaved', 'vrmakerspace'),
            'status' => get_string('status', 'vrmakerspace'),
        ];
        if ($tracked) {
            $columns['contributions'] = get_string('contributions', 'vrmakerspace');
        }
        if ($istutorial) {
            $columns['tutorial'] = get_string('tutorialcolumn', 'vrmakerspace');
        }
        $columns['actions'] = get_string('actions');
        $table = [];
        foreach ($rows as $row) {
            // The same label and explanation as the student's versions table: it is the makerspace's own file.
            $actions = self::piece_links($row['viewurl'], $row['url'], $row['managelinks'], !empty($row['lost']));
            $table[] = [
                'cells' => [
                    'owner' => s($row['owner']),
                    'versions' => (string)(int)$row['versions'],
                    'lastsaved' => s($row['lastsaved']),
                    'status' => s($row['status']),
                    'contributions' => s($row['contributions']),
                    'tutorial' => s($row['tutorial']),
                    'actions' => $actions,
                ],
                'sort' => [
                    'owner' => (string)$row['owner'],
                    'versions' => (int)$row['versions'],
                    'lastsaved' => (int)$row['lastsavedtime'],
                    'status' => (string)$row['status'],
                    'contributions' => (string)$row['contributions'],
                    'tutorial' => (string)$row['tutorial'],
                ],
            ];
        }
        return table_helper::render('mod_vrmakerspace-pieces', $baseurl, $columns, $table, 'owner', SORT_ASC, ['actions'], 'p');
    }

    /**
     * The members' shares of one piece, as a table with click-to-sort headers.
     *
     * Every piece on the grading page has such a table; they share one sort order.
     *
     * @param array $rows contribution_rows()
     * @param \moodle_url $baseurl the page
     * @return string HTML
     */
    public static function contributions_table(array $rows, \moodle_url $baseurl): string {
        $columns = [
            'name' => get_string('owner', 'vrmakerspace'),
            'share' => get_string('contributionshare', 'vrmakerspace'),
            'ops' => get_string('contributionops', 'vrmakerspace'),
            'added' => get_string('contributionadded', 'vrmakerspace'),
            'removed' => get_string('contributionremoved', 'vrmakerspace'),
        ];
        $table = [];
        foreach ($rows as $row) {
            $table[] = [
                'cells' => [
                    'name' => s($row['name']),
                    'share' => s($row['share']),
                    'ops' => (string)(int)$row['ops'],
                    'added' => s($row['added']),
                    'removed' => s($row['removed']),
                ],
                'sort' => [
                    'name' => (string)$row['name'],
                    'share' => (float)$row['sharevalue'],
                    'ops' => (int)$row['ops'],
                    'added' => (float)$row['addedvalue'],
                    'removed' => (float)$row['removedvalue'],
                ],
            ];
        }
        return table_helper::render(
            'mod_vrmakerspace-contributions',
            $baseurl,
            $columns,
            $table,
            'share',
            SORT_DESC,
            [],
            'c',
            get_string('contributions', 'vrmakerspace')
        );
    }
}
