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

use core_privacy\local\request\approved_contextlist;
use core_privacy\local\request\approved_userlist;
use core_privacy\local\request\userlist;
use core_privacy\local\request\writer;
use core_privacy\tests\provider_testcase;
use mod_vrmakerspace\local\grader;
use mod_vrmakerspace\local\session_manager;

/**
 * Tests of the privacy provider.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\privacy\provider::class)]
final class provider_test extends provider_testcase {
    /** @var \stdClass the course */
    private \stdClass $course;

    /** @var \stdClass individual-work activity */
    private \stdClass $solo;

    /** @var \stdClass group-work activity */
    private \stdClass $team;

    /** @var \stdClass student with an own piece and a version of the group's */
    private \stdClass $alice;

    /** @var \stdClass student with an own piece */
    private \stdClass $bob;

    /** @var \stdClass teacher who grades */
    private \stdClass $teacher;

    /** @var \stdClass alice's own session */
    private \stdClass $alicesession;

    /** @var \stdClass the group's session */
    private \stdClass $groupsession;

    /**
     * Two activities with pieces, versions and grades.
     */
    protected function setUp(): void {
        parent::setUp();
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $this->course = $gen->create_course(['summary' => '']);
        $this->solo = $gen->create_module('vrmakerspace', ['course' => $this->course->id]);
        $this->team = $gen->create_module('vrmakerspace', ['course' => $this->course->id,
            'workmode' => session_manager::MODE_GROUP]);
        $this->alice = $gen->create_and_enrol($this->course, 'student');
        $this->bob = $gen->create_and_enrol($this->course, 'student');
        $this->teacher = $gen->create_and_enrol($this->course, 'editingteacher');
        $group = $gen->create_group(['courseid' => $this->course->id]);
        $gen->create_group_member(['groupid' => $group->id, 'userid' => $this->alice->id]);
        $gen->create_group_member(['groupid' => $group->id, 'userid' => $this->bob->id]);

        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $this->alicesession = $maker->create_session(['vrmakerspaceid' => $this->solo->id, 'userid' => $this->alice->id]);
        $maker->create_snapshot($this->alicesession, (int)$this->alice->id, 'alice');
        $bobsession = $maker->create_session(['vrmakerspaceid' => $this->solo->id, 'userid' => $this->bob->id]);
        $maker->create_snapshot($bobsession, (int)$this->bob->id, 'bob');
        $this->groupsession = $maker->create_session(['vrmakerspaceid' => $this->team->id, 'groupid' => $group->id]);
        $maker->create_snapshot($this->groupsession, (int)$this->alice->id, 'team1');
        $maker->create_snapshot($this->groupsession, (int)$this->bob->id, 'team2');
        grader::save_grade($this->solo, (int)$this->alice->id, 60.0, (int)$this->teacher->id);

        // Shares of the group's piece, and alice's live connection with a message to bob's.
        $maker->create_contribution($this->groupsession, (int)$this->alice->id, 12, 400.0, 100.0);
        $maker->create_contribution($this->groupsession, (int)$this->bob->id, 3, 50.0, 0.0);
        $this->add_peer($this->alice, 'a', 'host');
        $this->add_peer($this->bob, 'b', 'guest');
        global $DB;
        $DB->insert_record('vrmakerspace_signals', (object)['sessionid' => $this->groupsession->id,
            'frompeerkey' => str_repeat('a', 32), 'topeerkey' => str_repeat('b', 32), 'fromuserid' => $this->alice->id,
            'payload' => '{"type":"description"}', 'timecreated' => time()]);
        $DB->insert_record('vrmakerspace_signals', (object)['sessionid' => $this->groupsession->id,
            'frompeerkey' => str_repeat('b', 32), 'topeerkey' => str_repeat('c', 32), 'fromuserid' => $this->bob->id,
            'payload' => '{"type":"candidates"}', 'timecreated' => time()]);
    }

    /**
     * A live connection to the group's piece.
     *
     * @param \stdClass $user the user
     * @param string $char the character the peer key repeats
     * @param string $role host or guest
     * @return void
     */
    private function add_peer(\stdClass $user, string $char, string $role): void {
        global $DB;
        $DB->insert_record('vrmakerspace_peers', (object)['sessionid' => $this->groupsession->id, 'userid' => $user->id,
            'peerkey' => str_repeat($char, 32), 'role' => $role, 'lastseen' => time(), 'timecreated' => time()]);
    }

    /**
     * Every table is described.
     */
    public function test_get_metadata(): void {
        $collection = provider::get_metadata(new \core_privacy\local\metadata\collection('mod_vrmakerspace'));
        $names = array_map(fn($item) => $item->get_name(), $collection->get_collection());
        $this->assertEqualsCanonicalizing(
            ['vrmakerspace_sessions', 'vrmakerspace_snapshots', 'vrmakerspace_grades', 'vrmakerspace_contrib', 'vrmakerspace_peers',
                'vrmakerspace_signals', 'vrmakerspace_tutorial', 'core_files', 'core_ai', 'pairpartner', 'iceservers', 'vrroomsync',
                'speech_ollama', 'speech_openai', 'speech_elevenlabs', 'speech_google', 'browserspeech',
                'mod_vrmakerspace_speechconsent'],
            $names
        );
    }

    /**
     * Contexts: both activities for alice, the graded activity for the teacher.
     */
    public function test_get_contexts_for_userid(): void {
        $solo = \context_module::instance($this->solo->cmid);
        $team = \context_module::instance($this->team->cmid);
        $this->assertEqualsCanonicalizing(
            [$solo->id, $team->id],
            array_map('intval', provider::get_contexts_for_userid((int)$this->alice->id)->get_contextids())
        );
        $this->assertEquals(
            [$solo->id],
            array_map('intval', provider::get_contexts_for_userid((int)$this->teacher->id)->get_contextids())
        );
    }

    /**
     * Users in a context: owners, version authors, graded users and graders.
     */
    public function test_get_users_in_context(): void {
        $userlist = new userlist(\context_module::instance($this->solo->cmid), 'mod_vrmakerspace');
        provider::get_users_in_context($userlist);
        $this->assertEqualsCanonicalizing(
            [(int)$this->alice->id, (int)$this->bob->id, (int)$this->teacher->id],
            array_map('intval', $userlist->get_userids())
        );
        $userlist = new userlist(\context_module::instance($this->team->cmid), 'mod_vrmakerspace');
        provider::get_users_in_context($userlist);
        $this->assertEqualsCanonicalizing(
            [(int)$this->alice->id, (int)$this->bob->id],
            array_map('intval', $userlist->get_userids())
        );
    }

    /**
     * Export: alice's own piece with its file, only her version of the group's, and her grade.
     */
    public function test_export_user_data(): void {
        $solo = \context_module::instance($this->solo->cmid);
        $team = \context_module::instance($this->team->cmid);
        $this->export_context_data_for_user((int)$this->alice->id, $solo, 'mod_vrmakerspace');
        $this->export_context_data_for_user((int)$this->alice->id, $team, 'mod_vrmakerspace');

        $data = writer::with_context($solo)->get_data();
        $this->assertCount(1, $data->pieces);
        $this->assertSame((int)$this->alicesession->id, $data->pieces[0]->piece);
        $this->assertEquals('60.00', $data->grade);
        $path = [get_string('privacy:path:sculpture', 'mod_vrmakerspace', (int)$this->alicesession->id)];
        $this->assertNotEmpty(writer::with_context($solo)->get_files($path));

        $data = writer::with_context($team)->get_data();
        $this->assertCount(1, $data->pieces);
        $this->assertCount(1, $data->pieces[0]->versions);
        $this->assertSame(1, $data->pieces[0]->versions[0]->version);
        $this->assertSame(12, $data->pieces[0]->contribution->operations);
        $this->assertCount(1, $data->pieces[0]->connections);
        $this->assertSame('host', $data->pieces[0]->connections[0]->role);
        $this->assertCount(1, $data->pieces[0]->connectionmessages);
        $this->assertSame('{"type":"description"}', $data->pieces[0]->connectionmessages[0]->message);
    }

    /**
     * A user whose only data is a share or a connection is still found and exported.
     */
    public function test_live_data_only_user(): void {
        global $DB;
        $carol = $this->getDataGenerator()->create_and_enrol($this->course, 'student');
        $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace')
            ->create_contribution($this->groupsession, (int)$carol->id, 1, 1.0, 0.0);
        $team = \context_module::instance($this->team->cmid);

        $this->assertEquals([$team->id], array_map('intval', provider::get_contexts_for_userid((int)$carol->id)->get_contextids()));
        $userlist = new userlist($team, 'mod_vrmakerspace');
        provider::get_users_in_context($userlist);
        $this->assertContains((int)$carol->id, array_map('intval', $userlist->get_userids()));

        $this->export_context_data_for_user((int)$carol->id, $team, 'mod_vrmakerspace');
        $data = writer::with_context($team)->get_data();
        $this->assertSame([], $data->pieces[0]->versions);
        $this->assertSame(1, $data->pieces[0]->contribution->operations);
        $DB->delete_records('vrmakerspace_contrib', ['userid' => $carol->id]);
        $this->assertSame([], provider::get_contexts_for_userid((int)$carol->id)->get_contextids());
    }

    /**
     * Deleting alice takes her mesh selection out of the group's saved version, and leaves bob's.
     */
    public function test_delete_removes_selection_from_group_versions(): void {
        $team = \context_module::instance($this->team->cmid);
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $alice = 'u' . $this->alice->id;
        $bob = 'u' . $this->bob->id;
        $data = $maker->snapshot_data('selections', 9);
        $selections = '"s":[["' . $alice . '","f",[1]],["' . $bob . '","f",[2]]]';
        $data = str_replace('"s":[]', $selections, $data);
        $data = substr_replace($data, pack('V', strlen($data) - 48), 44, 4);
        $snapshot = session_manager::save_snapshot($this->groupsession, $team, (int)$this->bob->id, $data);

        provider::delete_data_for_user(new approved_contextlist($this->alice, 'mod_vrmakerspace', [$team->id]));

        $content = session_manager::get_snapshot_file($snapshot, $team)->get_content();
        $this->assertStringNotContainsString($alice, $content);
        $this->assertStringContainsString($bob, $content);
        session_manager::validate_snapshot($content);
    }

    /**
     * A version of the group's piece, saved by bob, holding selections under some author ids.
     *
     * @param string[] $authors author ids, one selection row each
     * @return \stdClass the snapshot row
     */
    private function group_version_with_selections(array $authors): \stdClass {
        $team = \context_module::instance($this->team->cmid);
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $rows = array_map(fn($author, $i) => '["' . $author . '","f",[' . ($i + 1) . ']]', $authors, array_keys($authors));
        $data = $maker->snapshot_data('selections' . count($authors), 9);
        $data = str_replace('"s":[]', '"s":[' . implode(',', $rows) . ']', $data);
        $data = substr_replace($data, pack('V', strlen($data) - 48), 44, 4);
        return session_manager::save_snapshot($this->groupsession, $team, (int)$this->bob->id, $data);
    }

    /**
     * Group work through the companion keeps a selection under the member's peer id in that piece: it is exported for
     * them, and deleting them (one user, or several in a context) takes it out, with their user-id selection.
     */
    public function test_companion_peer_selection(): void {
        if (!\mod_vrmakerspace\local\companion_manager::is_installed()) {
            $this->markTestSkipped('The companion plugin (vrroomruntime_companion) is not installed.');
        }
        $team = \context_module::instance($this->team->cmid);
        $alicepeer = \mod_vrmakerspace\local\companion_manager::peer_id((int)$this->alice->id, (int)$this->groupsession->id);
        $bobpeer = \mod_vrmakerspace\local\companion_manager::peer_id((int)$this->bob->id, (int)$this->groupsession->id);
        $this->assertContains($alicepeer, session_manager::author_ids((int)$this->alice->id, (int)$this->groupsession->id));
        $snapshot = $this->group_version_with_selections([$alicepeer, 'u' . $this->alice->id, $bobpeer]);

        // Export: alice's two selections in that version, not bob's.
        $this->export_context_data_for_user((int)$this->alice->id, $team, 'mod_vrmakerspace');
        $data = writer::with_context($team)->get_data();
        $this->assertSame([['f', [1]], ['f', [2]]], $data->pieces[0]->yourselections[(int)$snapshot->version]);

        // Deleting several users in the context (alice only here) removes both of hers, and leaves bob's.
        provider::delete_data_for_users(new \core_privacy\local\request\approved_userlist(
            $team,
            'mod_vrmakerspace',
            [(int)$this->alice->id]
        ));
        $content = session_manager::get_snapshot_file($snapshot, $team)->get_content();
        $this->assertStringNotContainsString($alicepeer, $content);
        $this->assertStringNotContainsString('"u' . $this->alice->id . '"', $content);
        $this->assertStringContainsString($bobpeer, $content);
        session_manager::validate_snapshot($content);

        // Deleting one user (bob) takes his peer-id selection out too.
        $this->setUser($this->bob);
        provider::delete_data_for_user(new approved_contextlist($this->bob, 'mod_vrmakerspace', [$team->id]));
        $content = session_manager::get_snapshot_file(
            session_manager::get_snapshot_by_version((int)$this->groupsession->id, (int)$snapshot->version),
            $team
        )->get_content();
        $this->assertStringNotContainsString($bobpeer, $content);
    }

    /**
     * Without the companion, a member's selections are found under their user id only; they are exported for them.
     */
    public function test_selection_export_user_id(): void {
        $team = \context_module::instance($this->team->cmid);
        $snapshot = $this->group_version_with_selections(['u' . $this->alice->id, 'u' . $this->bob->id]);
        $this->assertSame(
            [['f', [1]]],
            session_manager::author_selections(
                session_manager::get_snapshot_file($snapshot, $team)->get_content(),
                ['u' . $this->alice->id]
            )
        );
        $this->export_context_data_for_user((int)$this->alice->id, $team, 'mod_vrmakerspace');
        $data = writer::with_context($team)->get_data();
        $this->assertSame([['f', [1]]], $data->pieces[0]->yourselections[(int)$snapshot->version]);
    }

    /**
     * A version whose mesh part cannot be read stops neither an export nor a deletion: its mesh part is emptied, and the
     * person's selection is taken out of the other versions.
     */
    public function test_unreadable_version_does_not_stop_requests(): void {
        $team = \context_module::instance($this->team->cmid);
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $alice = 'u' . $this->alice->id;
        $versions = array_values(session_manager::get_snapshots((int)$this->groupsession->id));
        $maker->replace_file(
            $versions[0],
            $team,
            $maker->snapshot_data_with_mesh($maker->overfull_mesh($alice), 'deflate-raw')
        );
        $maker->replace_file($versions[1], $team, $maker->snapshot_data_with_mesh(
            '{"v":[],"f":[],"s":[["' . $alice . '","f",[1]],["u' . $this->bob->id . '","f",[2]]]}'
        ));

        $this->export_context_data_for_user((int)$this->alice->id, $team, 'mod_vrmakerspace');
        $data = writer::with_context($team)->get_data();
        $this->assertSame([(int)$versions[1]->version => [['f', [1]]]], $data->pieces[0]->yourselections);

        $this->expectOutputRegex('/version ' . (int)$versions[0]->version . ': .*emptied/');
        provider::delete_data_for_user(new approved_contextlist($this->alice, 'mod_vrmakerspace', [$team->id]));
        $content = session_manager::get_snapshot_file($versions[0], $team)->get_content();
        $header = session_manager::validate_snapshot($content);
        $this->assertSame('{"v":[],"f":[],"s":[]}', gzinflate(substr($content, 52 + $header['gridlength'])));
        $content = session_manager::get_snapshot_file($versions[1], $team)->get_content();
        $this->assertStringNotContainsString($alice, $content);
        $this->assertStringContainsString('u' . $this->bob->id, $content);
    }

    /**
     * A compressed mesh section is rewritten compressed.
     */
    public function test_snapshot_without_author_compressed(): void {
        $grid = str_repeat("\x7f", 512);
        $mesh = gzdeflate('{"v":[],"f":[],"s":[["u5","f",[1]],["u6","v",[2]]]}', 9);
        $payload = pack('V', strlen($grid)) . $grid . $mesh;
        $data = session_manager::SNAPSHOT_MAGIC . pack('vvvvvv', 2, 1, 8, 8, 8, 0) . pack('g', 0.004) . pack('g', 0.012)
            . pack('V', 1) . str_repeat("\0", 16) . pack('V', strlen($payload)) . $payload;

        $this->assertNull(session_manager::snapshot_without_author($data, 'u7'));
        $result = session_manager::snapshot_without_author($data, 'u5');
        $this->assertSame(strlen($result) - 48, unpack('V', $result, 44)[1]);
        $this->assertSame($grid, substr($result, 52, 512));
        $this->assertSame('{"v":[],"f":[],"s":[["u6","v",[2]]]}', gzinflate(substr($result, 564)));
    }

    /**
     * Deleting alice: her own piece and grade go, her group versions are anonymised, bob's stay.
     */
    public function test_delete_data_for_user(): void {
        global $DB;
        $solo = \context_module::instance($this->solo->cmid);
        $team = \context_module::instance($this->team->cmid);
        provider::delete_data_for_user(new approved_contextlist($this->alice, 'mod_vrmakerspace', [$solo->id, $team->id]));

        $this->assertFalse($DB->record_exists('vrmakerspace_sessions', ['id' => $this->alicesession->id]));
        $this->assertFalse($DB->record_exists('vrmakerspace_grades', ['userid' => $this->alice->id]));
        $this->assertSame(0, $DB->count_records('vrmakerspace_snapshots', ['userid' => $this->alice->id]));
        $this->assertSame(2, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $this->groupsession->id]));
        $bobs = ['vrmakerspaceid' => $this->solo->id, 'userid' => $this->bob->id];
        $this->assertTrue($DB->record_exists('vrmakerspace_sessions', $bobs));
        $this->assertFalse($DB->record_exists('vrmakerspace_contrib', ['userid' => $this->alice->id]));
        $this->assertFalse($DB->record_exists('vrmakerspace_peers', ['userid' => $this->alice->id]));
        $this->assertFalse($DB->record_exists('vrmakerspace_signals', ['fromuserid' => $this->alice->id]));
        $this->assertTrue($DB->record_exists('vrmakerspace_contrib', ['userid' => $this->bob->id]));
        $this->assertTrue($DB->record_exists('vrmakerspace_peers', ['userid' => $this->bob->id]));
        $this->assertTrue($DB->record_exists('vrmakerspace_signals', ['fromuserid' => $this->bob->id]));
        $itemids = array_map(
            fn($f) => (int)$f->get_itemid(),
            get_file_storage()->get_area_files($solo->id, 'mod_vrmakerspace', 'snapshots', false, 'id', false)
        );
        $this->assertCount(1, $itemids);
    }

    /**
     * Tutorial progress: found, exported and deleted by each delete path (one user, a list of users, everyone).
     */
    public function test_tutorial_progress(): void {
        global $DB;
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $carol = $this->getDataGenerator()->create_and_enrol($this->course, 'student');
        $dave = $this->getDataGenerator()->create_and_enrol($this->course, 'student');
        $solo = \context_module::instance($this->solo->cmid);
        $team = \context_module::instance($this->team->cmid);
        $maker->create_tutorial_progress($this->solo, (int)$carol->id, ['welcome', 'orbit'], ['zoom'], 1800000000, 'pan');
        $maker->create_tutorial_progress($this->solo, (int)$dave->id, ['welcome']);
        $maker->create_tutorial_progress($this->team, (int)$carol->id, ['welcome']);

        // Found by user and by context.
        $this->assertEqualsCanonicalizing(
            [$solo->id, $team->id],
            array_map('intval', provider::get_contexts_for_userid((int)$carol->id)->get_contextids())
        );
        $userlist = new userlist($solo, 'mod_vrmakerspace');
        provider::get_users_in_context($userlist);
        $this->assertContains((int)$carol->id, array_map('intval', $userlist->get_userids()));
        $this->assertContains((int)$dave->id, array_map('intval', $userlist->get_userids()));

        // Exported.
        $this->export_context_data_for_user((int)$carol->id, $solo, 'mod_vrmakerspace');
        $data = writer::with_context($solo)->get_data();
        $this->assertSame(['welcome', 'orbit'], $data->tutorial->stepsdone);
        $this->assertSame(['zoom'], $data->tutorial->stepsskipped);
        $this->assertSame('pan', $data->tutorial->laststep);
        $this->assertNotNull($data->tutorial->timecompleted);

        // One user in one context.
        provider::delete_data_for_user(new approved_contextlist($carol, 'mod_vrmakerspace', [$solo->id]));
        $this->assertNull(\mod_vrmakerspace\local\tutorial::get_progress((int)$this->solo->id, (int)$carol->id));
        $this->assertNotNull(\mod_vrmakerspace\local\tutorial::get_progress((int)$this->team->id, (int)$carol->id));
        $this->assertTrue($DB->record_exists('vrmakerspace_tutorial', ['userid' => $dave->id]));

        // A list of users.
        provider::delete_data_for_users(new approved_userlist($team, 'mod_vrmakerspace', [(int)$carol->id]));
        $this->assertFalse($DB->record_exists('vrmakerspace_tutorial', ['userid' => $carol->id]));

        // Everyone in a context.
        provider::delete_data_for_all_users_in_context($solo);
        $this->assertSame(0, $DB->count_records('vrmakerspace_tutorial'));
    }

    /**
     * The answer to the cloud speech recognition question is exported when set, and nothing when it is not.
     */
    public function test_export_speech_consent(): void {
        $carol = $this->getDataGenerator()->create_user();
        set_user_preference(\mod_vrmakerspace\local\tutorial::CONSENT_PREFERENCE, 1, $carol);
        provider::export_user_preferences((int)$carol->id);
        $prefs = writer::with_context(\context_system::instance())->get_user_preferences('mod_vrmakerspace');
        $this->assertSame(get_string('yes'), $prefs->mod_vrmakerspace_speechconsent->value);
        $this->assertSame(
            get_string('privacy:preference:speechconsent', 'vrmakerspace'),
            $prefs->mod_vrmakerspace_speechconsent->description
        );

        writer::reset();
        $dave = $this->getDataGenerator()->create_user();
        provider::export_user_preferences((int)$dave->id);
        $prefs = writer::with_context(\context_system::instance())->get_user_preferences('mod_vrmakerspace');
        $this->assertObjectNotHasProperty('mod_vrmakerspace_speechconsent', $prefs);
    }

    /**
     * Deleting a list of users (the teacher) clears the grader without deleting the grade.
     */
    public function test_delete_data_for_users_grader(): void {
        global $DB;
        $solo = \context_module::instance($this->solo->cmid);
        provider::delete_data_for_users(new approved_userlist($solo, 'mod_vrmakerspace', [(int)$this->teacher->id]));
        $grade = $DB->get_record('vrmakerspace_grades', ['userid' => $this->alice->id], '*', MUST_EXIST);
        $this->assertSame(0, (int)$grade->grader);
    }

    /**
     * Deleting everyone in a context leaves the other activity alone.
     */
    public function test_delete_data_for_all_users_in_context(): void {
        global $DB;
        $solo = \context_module::instance($this->solo->cmid);
        provider::delete_data_for_all_users_in_context($solo);
        $this->assertSame(0, $DB->count_records('vrmakerspace_sessions', ['vrmakerspaceid' => $this->solo->id]));
        $this->assertSame(0, $DB->count_records('vrmakerspace_grades', ['vrmakerspaceid' => $this->solo->id]));
        $this->assertSame([], get_file_storage()->get_area_files($solo->id, 'mod_vrmakerspace', 'snapshots', false, 'id', false));
        $this->assertSame(2, $DB->count_records('vrmakerspace_snapshots', ['sessionid' => $this->groupsession->id]));
        $this->assertSame(2, $DB->count_records('vrmakerspace_contrib'));

        $team = \context_module::instance($this->team->cmid);
        provider::delete_data_for_all_users_in_context($team);
        foreach (['vrmakerspace_contrib', 'vrmakerspace_peers', 'vrmakerspace_signals', 'vrmakerspace_sessions'] as $table) {
            $this->assertSame(0, $DB->count_records($table), $table);
        }
    }

    /**
     * Reading aloud with the browser's own voice is declared: with an online voice the browser sends the text it reads
     * (the tutor's answers to the student's questions) to its vendor.
     */
    public function test_metadata_browser_read_aloud(): void {
        $collection = provider::get_metadata(new \core_privacy\local\metadata\collection('mod_vrmakerspace'));
        $items = [];
        foreach ($collection->get_collection() as $item) {
            $items[$item->get_name()] = $item;
        }
        $this->assertArrayHasKey('readaloud', $items['browserspeech']->get_privacy_fields());
    }

    /**
     * A partner whose only trace is a selection in a version somebody else saved is found, exported and deleted.
     */
    public function test_partner_known_by_selection_only(): void {
        global $DB;
        $team = \context_module::instance($this->team->cmid);
        $gen = $this->getDataGenerator();
        $dora = $gen->create_and_enrol(get_course($this->team->course), 'student');
        $gen->create_group_member(['groupid' => $this->groupsession->groupid, 'userid' => $dora->id]);
        $stranger = $gen->create_user();
        $this->assertSame([], provider::get_contexts_for_userid((int)$dora->id)->get_contextids());
        $snapshot = $this->group_version_with_selections(['u' . $dora->id, 'u' . $stranger->id]);

        $this->assertEquals([$team->id], provider::get_contexts_for_userid((int)$dora->id)->get_contextids());
        $this->assertSame([], provider::get_contexts_for_userid((int)$stranger->id)->get_contextids());
        $userlist = new \core_privacy\local\request\userlist($team, 'mod_vrmakerspace');
        provider::get_users_in_context($userlist);
        $this->assertContains((int)$dora->id, array_map('intval', $userlist->get_userids()));
        // Nobody is shown a share of nothing.
        $shares = \mod_vrmakerspace\local\contribution_manager::summary((int)$this->groupsession->id);
        $this->assertNotContains((int)$dora->id, array_column($shares, 'userid'));

        provider::delete_data_for_user(new approved_contextlist($dora, 'mod_vrmakerspace', [$team->id]));
        $content = session_manager::get_snapshot_file($snapshot, $team)->get_content();
        $this->assertStringNotContainsString('"u' . $dora->id . '"', $content);
        $this->assertSame([], provider::get_contexts_for_userid((int)$dora->id)->get_contextids());

        // Versions saved before this was noted: the task after the upgrade finds their people.
        $this->group_version_with_selections(['u' . $dora->id]);
        $DB->delete_records('vrmakerspace_contrib', ['userid' => $dora->id]);
        (new \mod_vrmakerspace\task\note_selections())->execute();
        $this->assertEquals([$team->id], provider::get_contexts_for_userid((int)$dora->id)->get_contextids());
    }

    /**
     * Once a member's data are deleted, the file of a version they saved for the group does not name them either: not one
     * saved now, one saved again a moment later, or one from which their selection is taken.
     */
    public function test_files_of_kept_versions_name_nobody(): void {
        $team = \context_module::instance($this->team->cmid);
        $maker = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $save = fn(string $tag, int $seq) => session_manager::save_snapshot(
            $this->groupsession,
            $team,
            (int)$this->alice->id,
            $maker->snapshot_data($tag, $seq)
        );
        $first = $save('new', 20);
        $this->assertEquals($first->id, $save('again', 21)->id, 'the same version, saved again');
        $data = str_replace('"s":[]', '"s":[["u' . $this->alice->id . '","f",[1]]]', $maker->snapshot_data('mine', 22));
        $data = substr_replace($data, pack('V', strlen($data) - 48), 44, 4);
        session_manager::save_snapshot($this->groupsession, $team, (int)$this->bob->id, $data);

        provider::delete_data_for_user(new approved_contextlist($this->alice, 'mod_vrmakerspace', [$team->id]));

        $files = get_file_storage()->get_area_files($team->id, 'mod_vrmakerspace', 'snapshots', false, 'id', false);
        $this->assertCount(4, $files);
        foreach ($files as $file) {
            $this->assertEmpty($file->get_userid(), $file->get_filename());
        }
    }

    /**
     * The upgrade takes the names off the files of versions saved before.
     */
    public function test_upgrade_takes_names_off_files(): void {
        global $CFG, $DB;
        require_once($CFG->libdir . '/upgradelib.php');
        require_once($CFG->dirroot . '/mod/vrmakerspace/db/upgrade.php');
        $files = ['component' => 'mod_vrmakerspace', 'filearea' => 'snapshots'];
        $DB->set_field('files', 'userid', $this->alice->id, $files);
        set_config('version', 2026122500, 'mod_vrmakerspace');
        xmldb_vrmakerspace_upgrade(2026122500);
        $this->assertSame(0, $DB->count_records('files', $files + ['userid' => $this->alice->id]));
    }
}
