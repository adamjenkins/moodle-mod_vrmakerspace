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
 * Web service functions of mod_vrmakerspace.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

$functions = [
    'mod_vrmakerspace_get_session_state' => [
        'classname' => \mod_vrmakerspace\external\get_session_state::class,
        'description' => 'The state of a session: its starting model and latest saved version.',
        'type' => 'read',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:view',
    ],
    'mod_vrmakerspace_save_snapshot' => [
        'classname' => \mod_vrmakerspace\external\save_snapshot::class,
        'description' => 'Save the current piece of a session as a new version.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_pair_join' => [
        'classname' => \mod_vrmakerspace\external\pair_join::class,
        'description' => 'Join a group piece to work on it with one partner, browser to browser.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_pair_signal' => [
        'classname' => \mod_vrmakerspace\external\pair_signal::class,
        'description' => 'Send a connection message to the partner\'s browser.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_pair_poll' => [
        'classname' => \mod_vrmakerspace\external\pair_poll::class,
        'description' => 'Stay connected to a group piece and fetch the partner\'s connection messages.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_pair_leave' => [
        'classname' => \mod_vrmakerspace\external\pair_leave::class,
        'description' => 'Leave a group piece of pair work.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_companion_join' => [
        'classname' => \mod_vrmakerspace\external\companion_join::class,
        'description' => 'A short-lived token to work on a group piece over the companion service.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_report_contribution' => [
        'classname' => \mod_vrmakerspace\external\report_contribution::class,
        'description' => 'Add to the caller\'s recorded share of a group piece.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_set_session_status' => [
        'classname' => \mod_vrmakerspace\external\set_session_status::class,
        'description' => 'Close or reopen a piece.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:managesessions',
    ],
    'mod_vrmakerspace_save_tutorial_progress' => [
        'classname' => \mod_vrmakerspace\external\save_tutorial_progress::class,
        'description' => 'Record the tutorial steps the user has done or skipped, and the step they are on.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:view, mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_ask_tutor' => [
        'classname' => \mod_vrmakerspace\external\ask_tutor::class,
        'description' => 'Ask the tutorial\'s tutor a question about using the studio (answered through the AI subsystem).',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:view, mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_tutor_speak' => [
        'classname' => \mod_vrmakerspace\external\tutor_speak::class,
        'description' => 'One sentence of a tutorial step or of the tutor\'s latest answer, as audio (speech services).',
        'type' => 'read',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:view, mod/vrmakerspace:make',
    ],
    'mod_vrmakerspace_tutor_transcribe' => [
        'classname' => \mod_vrmakerspace\external\tutor_transcribe::class,
        'description' => 'Turn a spoken question to the tutor into text with the site\'s speech services.',
        'type' => 'write',
        'ajax' => true,
        'capabilities' => 'mod/vrmakerspace:view, mod/vrmakerspace:make',
    ],
];
