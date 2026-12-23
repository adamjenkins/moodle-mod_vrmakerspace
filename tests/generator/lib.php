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
 * Data generator for mod_vrmakerspace.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

use mod_vrmakerspace\local\session_manager;

/**
 * Data generator for mod_vrmakerspace: activities, pieces and saved versions.
 */
class mod_vrmakerspace_generator extends testing_module_generator {
    /**
     * Create an activity.
     *
     * @param array|stdClass|null $record fields of the vrmakerspace row
     * @param array|null $options general options for course module creation
     * @return stdClass the activity record with cmid
     */
    public function create_instance($record = null, ?array $options = null) {
        $record = (array)($record ?? []) + [
            'methods' => session_manager::METHODS_BOTH,
            'startmodel' => 'lump',
            'workmode' => session_manager::MODE_INDIVIDUAL,
            'connectmode' => session_manager::CONNECTION_PAIR,
            'maxusers' => 8,
            'trackcontributions' => 0,
            'grade' => 100,
        ];
        return parent::create_instance($record, $options);
    }

    /**
     * Create (or find) a piece.
     *
     * @param array $record vrmakerspaceid, and groupid or userid
     * @return stdClass the session row
     */
    public function create_session(array $record): stdClass {
        global $DB;
        $vrmakerspace = $DB->get_record('vrmakerspace', ['id' => $record['vrmakerspaceid']], '*', MUST_EXIST);
        return session_manager::get_or_create($vrmakerspace, (int)($record['groupid'] ?? 0), (int)($record['userid'] ?? 0));
    }

    /**
     * The bytes of a valid "VRSC" snapshot: an uncompressed grid of $dim voxels per axis whose voxel bytes
     * repeat $tag (so different tags give different files) and, in version 2, an empty mesh, so that the
     * studio can read the file as well.
     *
     * @param string $tag the bytes the grid repeats
     * @param int $seq the edit sequence number in the header (stored as the version's opcount)
     * @param int $dim the grid size on each axis (8..256)
     * @param int $version the format version: session_manager::SNAPSHOT_VERSIONS
     * @return string
     */
    public function snapshot_data(
        string $tag = 'test',
        int $seq = 1,
        int $dim = 8,
        int $version = session_manager::SNAPSHOT_VERSION
    ): string {
        $tag = $tag === '' ? "\x7f" : $tag;
        $count = $dim * $dim * $dim;
        $payload = substr(str_repeat($tag, intdiv($count, strlen($tag)) + 1), 0, $count);
        if ($version === session_manager::SNAPSHOT_VERSION) {
            $payload = pack('V', $count) . $payload . '{"v":[],"f":[],"s":[]}';
        }
        return session_manager::SNAPSHOT_MAGIC
            . pack('vvvvvv', $version, 0, $dim, $dim, $dim, 0)
            . pack('g', 0.004)
            . pack('g', 0.012)
            . pack('V', $seq)
            . str_repeat("\0", 16)
            . pack('V', strlen($payload))
            . $payload;
    }

    /**
     * The bytes of a valid version 2 "VRSC" snapshot with a given mesh section: an 8 x 8 x 8 grid and the mesh document
     * $mesh, both uncompressed, or both compressed as the studio does (deflate-raw, flag bit 0) or as zlib data.
     *
     * @param string $mesh the mesh document, JSON
     * @param string $compression '' for none, 'deflate-raw' (the studio's form) or 'zlib'
     * @param int $seq the edit sequence number in the header
     * @return string
     */
    public function snapshot_data_with_mesh(string $mesh, string $compression = '', int $seq = 1): string {
        $grid = str_repeat("\x7f", 512);
        $flags = 0;
        if ($compression === 'deflate-raw') {
            [$grid, $mesh, $flags] = [gzdeflate($grid, 9), gzdeflate($mesh, 9), session_manager::SNAPSHOT_FLAG_DEFLATE];
        } else if ($compression === 'zlib') {
            [$grid, $mesh, $flags] = [gzcompress($grid, 9), gzcompress($mesh, 9), session_manager::SNAPSHOT_FLAG_DEFLATE];
        }
        $payload = pack('V', strlen($grid)) . $grid . $mesh;
        return session_manager::SNAPSHOT_MAGIC
            . pack('vvvvvv', session_manager::SNAPSHOT_VERSION, $flags, 8, 8, 8, 0)
            . pack('g', 0.004)
            . pack('g', 0.012)
            . pack('V', $seq)
            . str_repeat("\0", 16)
            . pack('V', strlen($payload))
            . $payload;
    }

    /**
     * The mesh document of a file nobody can draw: its selections are 700,000 lists of one number, far more than a piece
     * can hold, which take little room in a file and much more in memory.
     *
     * @param string $author the author id of a selection that comes first, '' for none
     * @return string JSON
     */
    public function overfull_mesh(string $author = ''): string {
        $first = $author === '' ? '' : '["' . $author . '","f",[1]],';
        return '{"v":[],"f":[],"s":[' . $first . rtrim(str_repeat('[1],', 700000), ',') . ']}';
    }

    /**
     * Put bytes into a saved version without any check, as if they had been stored before a check existed or came with
     * a restored course.
     *
     * @param stdClass $snapshot the vrmakerspace_snapshots row
     * @param context_module $context the activity's context
     * @param string $data the bytes
     */
    public function replace_file(stdClass $snapshot, context_module $context, string $data): void {
        $file = session_manager::get_snapshot_file($snapshot, $context);
        $record = ['contextid' => $context->id, 'component' => 'mod_vrmakerspace', 'filearea' => session_manager::FILEAREA,
            'itemid' => $snapshot->id, 'filepath' => $file->get_filepath(), 'filename' => $file->get_filename()];
        $file->delete();
        get_file_storage()->create_file_from_string($record, $data);
    }

    /**
     * The mesh document of a piece holding a molecule and nothing else (the engine's serializeDoc(), MOLECULES-CONTRACT
     * §3).
     *
     * @param array $atoms [id, element] pairs; each atom is stored at the origin (the layout places it)
     * @param array $bonds [lo, hi, order] triples
     * @return string JSON
     */
    public function molecule_mesh(array $atoms, array $bonds): string {
        $a = array_map(fn(array $atom) => [$atom[0], $atom[1], 0, 0, 0], $atoms);
        return json_encode(['v' => [], 'f' => [], 's' => [], 'q' => ['a' => $a, 'b' => $bonds]]);
    }

    /**
     * Save a version of a piece.
     *
     * @param stdClass $session the session row
     * @param int $userid who saves it
     * @param string $tag the bytes the payload repeats (see snapshot_data())
     * @param int $opcount the edit sequence number in the header
     * @return stdClass the snapshot row
     */
    public function create_snapshot(stdClass $session, int $userid, string $tag = 'test', int $opcount = 1): stdClass {
        global $DB;
        $vrmakerspace = $DB->get_record('vrmakerspace', ['id' => $session->vrmakerspaceid], '*', MUST_EXIST);
        $cm = get_coursemodule_from_instance('vrmakerspace', $vrmakerspace->id, $vrmakerspace->course, false, MUST_EXIST);
        $snapshot = session_manager::save_snapshot(
            $session,
            context_module::instance($cm->id),
            $userid,
            $this->snapshot_data($tag, $opcount)
        );
        // Each generated version stands for a separate save: dated back past the interval within which a user's saves
        // update their newest version (session_manager::MIN_VERSION_INTERVAL), so the next one adds a version.
        $snapshot->timecreated = (int)$snapshot->timecreated - session_manager::MIN_VERSION_INTERVAL;
        $DB->set_field('vrmakerspace_snapshots', 'timecreated', $snapshot->timecreated, ['id' => $snapshot->id]);
        return $snapshot;
    }

    /**
     * Save a version of a user's own piece (created when needed), for Behat's "versions" entity.
     *
     * @param array $record vrmakerspaceid and userid
     * @return stdClass the snapshot row
     */
    public function create_version(array $record): stdClass {
        $session = $this->create_session(['vrmakerspaceid' => $record['vrmakerspaceid'], 'userid' => $record['userid']]);
        return $this->create_snapshot($session, (int)$record['userid']);
    }

    /**
     * Record a member's share of a piece directly.
     *
     * @param stdClass $session the session row
     * @param int $userid the member
     * @param int $ops operations
     * @param float $added clay added, mm³
     * @param float $removed clay removed, mm³
     * @return stdClass the vrmakerspace_contrib row
     */
    public function create_contribution(stdClass $session, int $userid, int $ops, float $added, float $removed): stdClass {
        global $DB;
        $record = (object)[
            'sessionid' => $session->id,
            'userid' => $userid,
            'ops' => $ops,
            'added' => $added,
            'removed' => $removed,
            'timemodified' => time(),
            'lastreport' => time(),
        ];
        $record->id = $DB->insert_record('vrmakerspace_contrib', $record);
        return $record;
    }

    /**
     * Record a student's tutorial progress directly.
     *
     * @param stdClass $vrmakerspace the vrmakerspace row
     * @param int $userid the student
     * @param string[] $done steps done
     * @param string[] $skipped steps skipped
     * @param int $timecompleted when the tutorial was finished, 0 for not yet
     * @param string $laststep the step the student is on
     * @return stdClass the vrmakerspace_tutorial row
     */
    public function create_tutorial_progress(
        stdClass $vrmakerspace,
        int $userid,
        array $done,
        array $skipped = [],
        int $timecompleted = 0,
        string $laststep = ''
    ): stdClass {
        global $DB;
        $record = (object)[
            'vrmakerspaceid' => $vrmakerspace->id,
            'userid' => $userid,
            'laststep' => $laststep,
            'stepsdone' => implode(',', $done),
            'stepsskipped' => implode(',', $skipped),
            'timecompleted' => $timecompleted,
            'timemodified' => time(),
        ];
        $record->id = $DB->insert_record('vrmakerspace_tutorial', $record);
        return $record;
    }
}
