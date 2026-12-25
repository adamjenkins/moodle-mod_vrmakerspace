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
 * Files an activity uses and does not have: a backup made without "Include files" restores its settings and the rows of its
 * pieces, but not the pictures of its description, its uploaded starting model or the saved versions.
 *
 * Which files are missing is seen from the files themselves. What each one was (its SHA-1, as the backup names it) is kept in
 * vrmakerspace.lostfiles and vrmakerspace_snapshots.losthash, so that heal() can put it back when a restore brings the same
 * file to this site.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
final class lost_files {
    /** @var string This component. */
    private const COMPONENT = 'mod_vrmakerspace';

    /** @var int Most files of the activity itself that are remembered. */
    private const MAX_FILES = 200;

    /**
     * A SHA-1 from a backup, or null for anything else.
     *
     * @param mixed $hash the value
     * @return string|null
     */
    public static function clean_hash($hash): ?string {
        return is_string($hash) && preg_match('/^[0-9a-f]{40}$/', $hash) ? $hash : null;
    }

    /**
     * The lost files of an activity itself as they are stored, with only what they can hold: a folder or a file name longer
     * than Moodle can store is left out, as such a file cannot have come from a site.
     *
     * @param mixed $json the lostfiles field, from the database or a backup
     * @return array[] 'area/path' => [area, path (with the file name), hash]
     */
    public static function decode($json): array {
        $rows = is_string($json) && $json !== '' ? json_decode($json, true) : null;
        $files = [];
        foreach (is_array($rows) ? array_slice($rows, 0, self::MAX_FILES) : [] as $row) {
            $area = $row['area'] ?? null;
            $path = $row['path'] ?? null;
            $hash = self::clean_hash($row['hash'] ?? null);
            if (
                $hash === null || !in_array($area, ['intro', session_manager::MODEL_FILEAREA], true)
                    || !is_string($path) || $path === '' || clean_param($path, PARAM_PATH) !== $path
                    || $path[0] !== '/' || str_ends_with($path, '/')
                    || \core_text::strlen(dirname($path) . '/') > \file_storage::MAX_FILENAME_LENGTH
                    || \core_text::strlen(basename($path)) > \file_storage::MAX_FILENAME_LENGTH
            ) {
                continue;
            }
            $files[$area . $path] = ['area' => $area, 'path' => $path, 'hash' => $hash];
        }
        return $files;
    }

    /**
     * What decode() gives, as it is stored.
     *
     * @param array[] $files the files
     * @return string|null null when there are none
     */
    public static function encode(array $files): ?string {
        return $files ? json_encode(array_values($files), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) : null;
    }

    /**
     * The files an activity's description shows and does not have.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \context_module $context the activity context
     * @return string[] path with the file name, from '/'
     */
    private static function missing_from_intro(\stdClass $vrmakerspace, \context_module $context): array {
        if (!preg_match_all('~@@PLUGINFILE@@(/[^"\'?#<>\s]+)~', (string)$vrmakerspace->intro, $matches)) {
            return [];
        }
        $paths = [];
        foreach (array_unique($matches[1]) as $path) {
            $path = rawurldecode(html_entity_decode($path, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            if (!self::file($context, 'intro', $path)) {
                $paths[] = $path;
            }
        }
        return $paths;
    }

    /**
     * A file of the activity itself.
     *
     * @param \context_module $context the activity context
     * @param string $area intro or startmodel
     * @param string $path the path with the file name, from '/'
     * @return \stored_file|null
     */
    private static function file(\context_module $context, string $area, string $path): ?\stored_file {
        $cut = strrpos($path, '/') + 1;
        $file = get_file_storage()->get_file(
            $context->id,
            self::COMPONENT,
            $area,
            0,
            substr($path, 0, $cut),
            substr($path, $cut)
        );
        return $file && !$file->is_directory() ? $file : null;
    }

    /**
     * Whether an activity starts from an uploaded model that is not there.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \context_module $context the activity context
     * @return bool
     */
    public static function is_model_lost(\stdClass $vrmakerspace, \context_module $context): bool {
        $model = session_manager::start_model_for_methods(
            session_manager::methods($vrmakerspace),
            session_manager::clean_start_model((string)$vrmakerspace->startmodel)
        );
        return $model === session_manager::MODEL_UPLOAD && !session_manager::start_model_file($context);
    }

    /**
     * The saved versions of an activity whose files are not there.
     *
     * @param int $vrmakerspaceid the activity
     * @param \context_module $context its context
     * @return \stdClass[] vrmakerspace_snapshots rows keyed by id
     */
    public static function snapshots(int $vrmakerspaceid, \context_module $context): array {
        global $DB;
        return $DB->get_records_sql(
            "SELECT sn.*
               FROM {vrmakerspace_snapshots} sn
               JOIN {vrmakerspace_sessions} s ON s.id = sn.sessionid
              WHERE s.vrmakerspaceid = :id
                    AND NOT EXISTS (
                        SELECT 1
                          FROM {files} f
                         WHERE f.contextid = :contextid AND f.component = :component AND f.filearea = :area
                               AND f.itemid = sn.id AND f.filename <> :folder)",
            ['id' => $vrmakerspaceid, 'contextid' => $context->id, 'component' => self::COMPONENT,
                'area' => session_manager::FILEAREA, 'folder' => '.']
        );
    }

    /**
     * Why a piece cannot be opened now, for the person who asks: its saved work, or the model it would start from, is not
     * there. Opened all the same it would look empty, and the first save would put a new start over the work.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \context_module $context the activity context
     * @param \stdClass|null $snapshot the version to open, null for a piece never saved
     * @return string plain text, '' when it can be opened
     */
    public static function waiting(\stdClass $vrmakerspace, \context_module $context, ?\stdClass $snapshot): string {
        if ($snapshot) {
            $text = session_manager::get_snapshot_file($snapshot, $context) ? '' : get_string('lostwork', 'vrmakerspace');
        } else {
            $text = self::is_model_lost($vrmakerspace, $context) ? get_string('lostmodel', 'vrmakerspace') : '';
        }
        if ($text !== '' && !has_capability('mod/vrmakerspace:viewallsubmissions', $context)) {
            $text .= ' ' . get_string('lostask', 'vrmakerspace');
        }
        return $text;
    }

    /**
     * What teachers read of an activity's missing files, and what helps.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \cm_info|\stdClass $cm the course module
     * @param \context_module $context the activity context
     * @return string plain text, '' when nothing is missing
     */
    public static function notice(\stdClass $vrmakerspace, $cm, \context_module $context): string {
        $remembered = self::decode($vrmakerspace->lostfiles ?? null);
        $pictures = self::missing_from_intro($vrmakerspace, $context);
        $names = array_map('basename', $pictures);
        // Whether each file is known by its content, so that heal() finds it: not after a restore before version 2026122500.
        $comesback = !array_filter($pictures, fn($path) => !isset($remembered['intro' . $path]));
        $modellost = self::is_model_lost($vrmakerspace, $context);
        if ($modellost) {
            $known = array_filter($remembered, fn($file) => $file['area'] === session_manager::MODEL_FILEAREA);
            $comesback = $comesback && $known;
            $names[] = $known ? basename(reset($known)['path']) : get_string('startmodel_upload', 'vrmakerspace');
        }
        // Only the pieces this teacher may see.
        $visible = view_helper::visible_sessions($vrmakerspace, $cm, $context);
        $versions = array_filter(
            self::snapshots((int)$vrmakerspace->id, $context),
            fn($snapshot) => isset($visible[$snapshot->sessionid])
        );
        $pieces = array_unique(array_column($versions, 'sessionid'));
        $comesback = $comesback && !array_filter($versions, fn($snapshot) => empty($snapshot->losthash));
        $text = [];
        if ($names) {
            $text[] = get_string('lostfiles', 'vrmakerspace', implode(', ', array_unique($names)));
        }
        if ($pieces) {
            $text[] = get_string('lostpieces', 'vrmakerspace', count($pieces));
        }
        if ($text) {
            $text[] = get_string('lostfix', 'vrmakerspace', get_string('rootsettingfiles', 'backup'));
            if ($comesback) {
                $text[] = get_string('lostfixhere', 'vrmakerspace');
            }
            if ($modellost) {
                $text[] = get_string('lostfixmodel', 'vrmakerspace');
            }
        }
        return implode(' ', $text);
    }

    /**
     * Put back what is on this site again: files with the same bytes among the plugin's own files.
     *
     * A restore calls it for every activity, as its files may be the ones another activity lost. So it goes through
     * activities of other courses, and what cannot be put back in one of them must not stop the restore: it stays noted.
     */
    public static function heal(): void {
        global $DB;
        foreach ($DB->get_records_select('vrmakerspace', 'lostfiles IS NOT NULL') as $vrmakerspace) {
            try {
                $context = self::context_of((int)$vrmakerspace->id);
                if ($context) {
                    self::heal_activity($vrmakerspace, $context);
                }
            } catch (\Throwable $e) {
                debugging("Files of VR Makerspace {$vrmakerspace->id} not put back: " . $e->getMessage(), DEBUG_DEVELOPER);
            }
        }
        $lost = $DB->get_records_sql(
            "SELECT sn.*, s.vrmakerspaceid
               FROM {vrmakerspace_snapshots} sn
               JOIN {vrmakerspace_sessions} s ON s.id = sn.sessionid
              WHERE sn.losthash IS NOT NULL"
        );
        foreach ($lost as $snapshot) {
            try {
                $source = self::source($snapshot->losthash, session_manager::FILEAREA);
                $context = $source ? self::context_of((int)$snapshot->vrmakerspaceid) : null;
                if ($context) {
                    self::heal_snapshot($snapshot, $context, $source);
                }
            } catch (\Throwable $e) {
                debugging("Version {$snapshot->id} of a piece not put back: " . $e->getMessage(), DEBUG_DEVELOPER);
            }
        }
    }

    /**
     * The context of an activity.
     *
     * @param int $vrmakerspaceid the activity
     * @return \context_module|null null while it is being deleted
     */
    private static function context_of(int $vrmakerspaceid): ?\context_module {
        $cm = get_coursemodule_from_instance('vrmakerspace', $vrmakerspaceid);
        return $cm ? (\context_module::instance($cm->id, IGNORE_MISSING) ?: null) : null;
    }

    /**
     * A file of this plugin with some content, which is there to be read: the file table can name content that a site's
     * file pool has lost.
     *
     * @param string $hash the SHA-1 of the content
     * @param string $area the file area it must be in
     * @return \stored_file|null
     */
    private static function source(string $hash, string $area): ?\stored_file {
        global $DB;
        $conditions = ['contenthash' => $hash, 'component' => self::COMPONENT, 'filearea' => $area];
        $rows = $DB->get_records('files', $conditions, 'id ASC', '*', 0, 1);
        $file = $rows ? get_file_storage()->get_file_instance(reset($rows)) : null;
        return $file && get_file_storage()->get_file_system()->is_file_readable_remotely_by_storedfile($file) ? $file : null;
    }

    /**
     * Put back an activity's description pictures and starting model.
     *
     * @param \stdClass $vrmakerspace the vrmakerspace row
     * @param \context_module $context its context
     */
    private static function heal_activity(\stdClass $vrmakerspace, \context_module $context): void {
        global $DB;
        $files = self::decode($vrmakerspace->lostfiles);
        $left = [];
        $modellost = self::is_model_lost($vrmakerspace, $context);
        foreach ($files as $key => $file) {
            if ($file['area'] === session_manager::MODEL_FILEAREA && !$modellost) {
                // The teacher has uploaded another one, or chosen another start.
                continue;
            }
            if (self::file($context, $file['area'], $file['path'])) {
                continue;
            }
            $source = self::source($file['hash'], $file['area']);
            if (!$source) {
                $left[$key] = $file;
                continue;
            }
            $cut = strrpos($file['path'], '/') + 1;
            get_file_storage()->create_file_from_storedfile([
                'contextid' => $context->id,
                'component' => self::COMPONENT,
                'filearea' => $file['area'],
                'itemid' => 0,
                'filepath' => substr($file['path'], 0, $cut),
                'filename' => substr($file['path'], $cut),
            ], $source);
        }
        if (count($left) !== count($files)) {
            $DB->set_field('vrmakerspace', 'lostfiles', self::encode($left), ['id' => $vrmakerspace->id]);
        }
    }

    /**
     * Put back a saved version. Its mesh selections are left out: they are kept under the ids of the people of the course the
     * file comes from.
     *
     * @param \stdClass $snapshot the vrmakerspace_snapshots row
     * @param \context_module $context the context of its activity
     * @param \stored_file $source a file with its content
     */
    private static function heal_snapshot(\stdClass $snapshot, \context_module $context, \stored_file $source): void {
        global $DB;
        $changes = ['id' => $snapshot->id, 'losthash' => null];
        if (!session_manager::get_snapshot_file($snapshot, $context)) {
            $data = $source->get_content();
            if (!is_string($data) || sha1($data) !== $snapshot->losthash) {
                // Damaged on this site: the version stays noted, for a restore that brings it whole.
                return;
            }
            $data = session_manager::snapshot_with_authors($data, fn(string $author) => null) ?? $data;
            get_file_storage()->create_file_from_string([
                'contextid' => $context->id,
                'component' => self::COMPONENT,
                'filearea' => session_manager::FILEAREA,
                'itemid' => $snapshot->id,
                'filepath' => '/',
                'filename' => session_manager::snapshot_filename($snapshot),
                'userid' => null,
            ], $data);
            $changes['filesize'] = strlen($data);
        }
        $DB->update_record('vrmakerspace_snapshots', (object)$changes);
    }
}
