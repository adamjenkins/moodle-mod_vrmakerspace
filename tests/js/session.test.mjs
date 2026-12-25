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
 * Tests of the locks a session keeps of the others in the piece (amd/src/net/session-lazy.js). Moodle's own modules and VR
 * room's are replaced by empty ones: nothing here is sent or drawn.
 *
 * Run from the repository root: node --test tests/js/session.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const EMPTY = 'data:text/javascript,' + encodeURIComponent(
    'const none = () => null; export default {debug: none, call: none}; ' +
    'export {none as getStrings, none as encode, none as decode};'
);

registerHooks({
    resolve(name, context, next) {
        if (name.startsWith('mod_vrmakerspace/')) {
            return next(new URL('../../amd/src/' + name.slice(17) + '.js', import.meta.url).href, context);
        }
        return /^(core|vrroomruntime_builtin)\//.test(name) ? {url: EMPTY, shortCircuit: true} : next(name, context);
    },
});

const {createSession} = await import('../../amd/src/net/session-lazy.js');

/**
 * A session of user 1 in which others are known by name.
 *
 * @returns {object} The session.
 */
function session() {
    const mine = createSession({mode: 'solo', user: {id: 1, name: 'Me'}, engine: {confirmed: () => null}});
    mine.names.set('u2', 'Bea');
    mine.names.set('u3', 'Cem');
    return mine;
}

test('a lock without a place hides nobody else\'s lock', () => {
    const mine = session();
    mine.afterConfirmed({k: 'lock', a: 'u2', i: 1}, 1);
    mine.afterConfirmed({k: 'lock', a: 'u3', i: 1, p: [0.1, 0, 0], r: 0.05}, 2);
    assert.equal(mine.lockOwner([0.1, 0, 0], 0.02), 'Cem');
    assert.equal(mine.lockOwner([-0.2, 0, 0], 0.02), null);
});

test('a lock larger than a lock can be does not lock the whole piece; the largest one counts', () => {
    const mine = session();
    mine.afterConfirmed({k: 'lock', a: 'u2', i: 1, p: [0, 0, 0], r: 1e300}, 1);
    assert.equal(mine.lockOwner([0.3, 0.3, 0.3], 0.02), null);
    mine.afterConfirmed({k: 'lock', a: 'u2', i: 2, p: [0, 0, 0], r: 0.2}, 2);
    assert.equal(mine.lockOwner([0.1, 0, 0], 0.02), 'Bea');
    mine.afterConfirmed({k: 'unlock', a: 'u2', i: 3}, 3);
    assert.equal(mine.lockOwner([0.1, 0, 0], 0.02), null);
});
