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

namespace mod_vrmakerspace\speech;

/**
 * Per-user limit on calls to the speech server.
 *
 * The speak and transcribe services call the admin-configured speech server
 * directly, outside core_ai and its optional rate limit, so each user gets a
 * budget per service for the last minute, hour and day. The limits sit above what
 * a student needs (one transcription per question, a few spoken chunks per
 * reply or step); those of the hour and the day bound what one user can cost. The counts live in an application
 * cache keyed on the user id, so they hold across sessions and browsers.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class rate_limiter {
    /** Length of the sliding window, in seconds. */
    const WINDOW = 60;

    /** Most calls per user and window, by service. */
    const LIMITS = [
        'speak'      => 60,
        'transcribe' => 30,
    ];

    /** Most calls per user in an hour and in a day, by service. The day is the longest time the cache keeps (db/caches.php). */
    const LONG_LIMITS = [
        'speak'      => [HOURSECS => 240, DAYSECS => 600],
        'transcribe' => [HOURSECS => 60, DAYSECS => 150],
    ];

    /**
     * Records one call, or refuses it when the user has used up a budget.
     *
     * @param string $service A key of self::LIMITS
     * @param int $userid
     * @param int|null $now The current time, for tests
     * @throws \moodle_exception error_speechratelimit when the limit is reached
     */
    public static function check(string $service, int $userid, ?int $now = null): void {
        if (!isset(self::LIMITS[$service])) {
            throw new \coding_exception('Unknown speech service ' . $service);
        }
        $now = $now ?? time();
        $key = $service . '_' . $userid;
        // Counted and recorded under a lock, so that calls sent at once cannot all pass the count.
        $lock = \core\lock\lock_config::get_lock_factory('mod_vrmakerspace_speech')->get_lock($key, 10);
        if (!$lock) {
            throw new \moodle_exception('error_speechratelimit', 'mod_vrmakerspace');
        }
        try {
            $cache = \cache::make('mod_vrmakerspace', 'speechrate');
            $stamps = $cache->get($key);
            $stamps = is_array($stamps) ? $stamps : [];
            $stamps = array_values(array_filter($stamps, fn($t) => (int) $t > $now - DAYSECS));
            foreach ([self::WINDOW => self::LIMITS[$service]] + self::LONG_LIMITS[$service] as $window => $limit) {
                if (count(array_filter($stamps, fn($t) => (int) $t > $now - $window)) >= $limit) {
                    throw new \moodle_exception('error_speechratelimit', 'mod_vrmakerspace');
                }
            }
            $stamps[] = $now;
            $cache->set($key, $stamps);
        } finally {
            $lock->release();
        }
    }
}
