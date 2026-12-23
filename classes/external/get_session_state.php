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

namespace mod_vrmakerspace\external;

use core_external\external_api;
use core_external\external_function_parameters;
use core_external\external_single_structure;
use core_external\external_value;
use mod_vrmakerspace\local\session_manager;

/**
 * The state of a session, for the studio and late joiners.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class get_session_state extends external_api {
    /**
     * Parameters.
     *
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([
            'cmid' => new external_value(PARAM_INT, 'Course module id'),
            'sessionid' => new external_value(PARAM_INT, 'Session id'),
            'before' => new external_value(
                PARAM_INT,
                'Give the newest version before this one, when this one cannot be read; 0 for the newest of all',
                VALUE_DEFAULT,
                0
            ),
        ]);
    }

    /**
     * Return the state.
     *
     * @param int $cmid course module id
     * @param int $sessionid session id
     * @param int $before a version: the state names the newest one before it; 0 for the newest of all
     * @return array
     */
    public static function execute(int $cmid, int $sessionid, int $before = 0): array {
        global $USER;
        ['cmid' => $cmid, 'sessionid' => $sessionid, 'before' => $before] = self::validate_parameters(
            self::execute_parameters(),
            ['cmid' => $cmid, 'sessionid' => $sessionid, 'before' => $before]
        );
        [$vrmakerspace, , $context, $session] = helper::load($cmid, $sessionid);
        require_capability('mod/vrmakerspace:view', $context);
        if (!session_manager::can_view($session, $context, (int)$USER->id)) {
            throw new \required_capability_exception($context, 'mod/vrmakerspace:viewallsubmissions', 'nopermissions', '');
        }
        return helper::state($vrmakerspace, $session, $context, (int)$USER->id, $before);
    }

    /**
     * Return structure.
     *
     * @return external_single_structure
     */
    public static function execute_returns(): external_single_structure {
        return helper::state_structure();
    }
}
