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
 * Tests of the engine's worker as the studio talks to it: a molecule exported as SDF (node --test).
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';

const waiting = [];
let hear = null;
globalThis.self = {
    location: {search: ''},
    addEventListener: (type, listener) => {
        hear = listener;
    },
    postMessage: (message) => waiting.splice(0).forEach((take) => take(message)),
};
await import('../../js/engine/worker.js');

/**
 * Sends a message and waits for an answer.
 *
 * @param {object} message The message.
 * @param {function(object): boolean} wanted Whether a message of the worker is the answer.
 * @returns {Promise<object>} The answer.
 */
function ask(message, wanted) {
    return new Promise((resolve) => {
        const take = (answer) => (wanted(answer) ? resolve(answer) : waiting.push(take));
        waiting.push(take);
        hear({data: message});
    });
}

test('the worker exports the molecule alone as SDF, with the name given, and refuses a piece without one', async() => {
    await ask({type: 'init', dims: 32, voxel: 0.016, model: 'sphere', upload: null, snapshot: null}, (m) => m.type === 'ready');
    const clay = await ask({type: 'export', id: 1, format: 'sdf', name: 'Clay'}, (m) => m.id === 1);
    assert.equal(clay.type, 'error');
    assert.match(clay.message, /no molecule/);
    [{k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]}, {k: 'qfill'}].forEach((op, n) => {
        hear({data: {type: 'local', op: Object.assign({a: 'u1', s: n + 1, i: n + 1}, op)}});
    });
    const file = await ask({type: 'export', id: 2, format: 'sdf', print: {base: false}, name: 'Marsh gas'}, (m) => m.id === 2);
    assert.equal(file.type, 'exported');
    assert.equal(file.report, null);
    const lines = new TextDecoder().decode(file.bytes).split('\n');
    assert.deepEqual([lines[0], lines[2], lines[3].slice(0, 6)], ['Marsh gas', 'CH4', '  5  4']);
});
