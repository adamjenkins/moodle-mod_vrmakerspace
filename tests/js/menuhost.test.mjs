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
 * Tests of where the export menu goes while it is open (amd/src/menuhost-lazy.js): out of the docked tool bar to the
 * page's body, but inside the studio when the studio fills the screen, where anything outside it is hidden or under it.
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liftMenu} from '../../amd/src/menuhost-lazy.js';

/**
 * A stand-in element with just what the module uses.
 *
 * @param {string} name A name for messages.
 * @param {object|null} parent The parent, or null.
 * @param {string[]} classes Its classes.
 * @returns {object}
 */
const el = (name, parent = null, classes = []) => {
    const e = {
        name,
        parentNode: null,
        children: [],
        classList: {contains: (c) => classes.includes(c)},
        appendChild(child) {
            if (child.parentNode) {
                child.parentNode.children = child.parentNode.children.filter((x) => x !== child);
            }
            child.parentNode = this;
            this.children.push(child);
            return child;
        },
        contains(other) {
            for (let n = other; n; n = n.parentNode) {
                if (n === this) {
                    return true;
                }
            }
            return false;
        },
        closest(selector) {
            const cls = selector.replace(/^\./, '');
            for (let n = this; n; n = n.parentNode) {
                if (n.classList.contains(cls)) {
                    return n;
                }
            }
            return null;
        },
    };
    if (parent) {
        parent.appendChild(e);
    }
    return e;
};

/**
 * A page with a studio, its tool bar and the export menu in it.
 *
 * @param {string[]} studioclasses The studio's classes.
 * @returns {object}
 */
const page = (studioclasses = []) => {
    const body = el('body');
    const root = el('studio', el('main', body), ['mod_vrmakerspace-studio', ...studioclasses]);
    const home = el('toolbar-group', el('toolbar', root));
    const menu = el('exportmenu', home);
    return {doc: {body, fullscreenElement: null}, root, home, menu};
};

test('on the docked tool bar the open menu goes to the page body (3d86716 keeps working)', () => {
    const {doc, root, menu} = page();
    liftMenu(menu, root, doc);
    assert.equal(menu.parentNode.name, 'body');
});

test('in the full-window studio the open menu stays inside the studio, above the 3D view', () => {
    const {doc, root, menu} = page(['mod_vrmakerspace-fullscreen']);
    liftMenu(menu, root, doc);
    assert.equal(menu.parentNode.name, 'studio');
});

test('in browser full screen the open menu goes into the full screen element, the only part shown', () => {
    const {doc, root, menu} = page();
    doc.fullscreenElement = root;
    liftMenu(menu, root, doc);
    assert.equal(menu.parentNode.name, 'studio');
});

test('another element in full screen leaves the menu to the page body', () => {
    const {doc, root, menu} = page();
    doc.fullscreenElement = el('video', doc.body);
    liftMenu(menu, root, doc);
    assert.equal(menu.parentNode.name, 'body');
});
