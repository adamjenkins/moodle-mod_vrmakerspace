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
 * The activity form: when the teacher picks ways of making that the chosen starting model does not suit, a starting
 * model that does is selected (modelling only: the polygon cube). Without JavaScript the form's validation says what
 * to change.
 *
 * @module     mod_vrmakerspace/startmodel-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Watch the form's Ways of making.
 *
 * @param {Object} allowed Ways of making → the starting models that suit them.
 * @param {Object} fallback Ways of making → the starting model selected instead of one that does not.
 */
export const init = (allowed, fallback) => {
    const methods = document.getElementById('id_methods');
    const start = document.getElementById('id_startmodel');
    if (!methods || !start) {
        return;
    }
    methods.addEventListener('change', () => {
        if (!(allowed[methods.value] || []).includes(start.value)) {
            start.value = fallback[methods.value];
            start.dispatchEvent(new Event('change', {bubbles: true}));
        }
    });
};
