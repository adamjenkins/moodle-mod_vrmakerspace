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
 * Where the tool bar's export menu goes while it is open.
 *
 * On the docked tool bar, backdrop-filter makes the bar the containing block of the menu's fixed position and the
 * bar's overflow cuts the menu off, so the open menu is lifted out of the bar and put back when it closes.
 *
 * When the studio fills the screen the menu stays inside it: in the browser's full screen only the full screen
 * element is shown, and the full-window studio (z-index 1050) covers the page body, where the menu would open behind
 * the 3D view and the canvas would take its clicks.
 *
 * No Moodle imports, so it runs in Node (tests/js/menuhost.test.mjs).
 *
 * @module     mod_vrmakerspace/menuhost-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * The element the open menu goes into: the full screen element when it holds the studio, else the full-window
 * studio, else the page body.
 *
 * @param {HTMLElement} root The studio.
 * @param {Document} doc The page.
 * @returns {HTMLElement}
 */
export const menuHost = (root, doc) => {
    const full = doc.fullscreenElement;
    if (full && (full === root || full.contains(root))) {
        return full;
    }
    return root.closest('.mod_vrmakerspace-fullscreen') || doc.body;
};

/**
 * Lift the menu into its host as it opens.
 *
 * @param {HTMLElement} menu The menu.
 * @param {HTMLElement} root The studio.
 * @param {Document} doc The page.
 * @returns {HTMLElement} The host.
 */
export const liftMenu = (menu, root, doc) => {
    const host = menuHost(root, doc);
    if (menu.parentNode !== host) {
        host.appendChild(menu);
    }
    return host;
};
