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

namespace mod_vrmakerspace\task;

use mod_vrmakerspace\local\contribution_manager;
use mod_vrmakerspace\local\mesh_section;
use mod_vrmakerspace\local\session_manager;

/**
 * Note who has a selection in the versions of group pieces saved before release 0.2.4, which notes it when it saves
 * (contribution_manager::note_selections()). Queued once by the upgrade.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class note_selections extends \core\task\adhoc_task {
    /**
     * Go through every version of every group's piece.
     */
    public function execute() {
        global $DB;
        $sessions = $DB->get_recordset_select('vrmakerspace_sessions', 'groupid > 0', [], 'id ASC');
        foreach ($sessions as $session) {
            $vrmakerspace = $DB->get_record('vrmakerspace', ['id' => $session->vrmakerspaceid], 'id, course');
            $cm = $vrmakerspace
                ? get_coursemodule_from_instance('vrmakerspace', $vrmakerspace->id, $vrmakerspace->course) : null;
            if (!$cm) {
                continue;
            }
            $context = \context_module::instance($cm->id);
            foreach (session_manager::get_snapshots((int)$session->id) as $snapshot) {
                $file = session_manager::get_snapshot_file($snapshot, $context);
                $authors = $file ? mesh_section::authors($file->get_content()) : [];
                contribution_manager::note_selections($session, $authors ?? []);
            }
        }
        $sessions->close();
    }
}
