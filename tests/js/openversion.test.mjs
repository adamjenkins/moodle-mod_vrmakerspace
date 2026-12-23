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
 * Page tests of opening a piece whose newest version cannot be read (amd/src/net/openversion-lazy.js), and of the writer
 * keeping within what can be read again (js/engine/polymesh.js).
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {openNewest} from '../../amd/src/net/openversion-lazy.js';
import {MAX_DOC_AUTHORS, MAX_DOC_BYTES, PolyDoc, parseDoc, serializeDoc} from '../../js/engine/polymesh.js';

/**
 * A piece with some versions, of which some cannot be read.
 *
 * @param {number} newest The newest version.
 * @param {number[]} bad The versions that cannot be read.
 * @param {string} reason The error's code.
 * @returns {Promise<{result: object, opened: string[]}>} What openNewest() gave and the addresses tried.
 */
async function openPiece(newest, bad, reason = 'snapshotinvalid:mesh') {
    const opened = [];
    const state = (version) => ({version, url: version ? 'v' + version : ''});
    const result = await openNewest(state(newest), async(url) => {
        opened.push(url);
        if (bad.includes(Number(url.slice(1)))) {
            throw new Error(reason);
        }
    }, async(before) => state(before - 1));
    return {result, opened};
}

test('the newest version opens, and nothing else is asked for', async() => {
    assert.deepEqual(await openPiece(3, []), {result: {version: 3, skipped: false}, opened: ['v3']});
    assert.deepEqual(await openPiece(0, []), {result: {version: 0, skipped: false}, opened: ['']});
});

test('a newest version that cannot be read does not lock a group out: the one before opens', async() => {
    assert.deepEqual(await openPiece(5, [5, 4]), {result: {version: 3, skipped: true}, opened: ['v5', 'v4', 'v3']});
    assert.deepEqual(await openPiece(2, [2, 1]), {result: {version: 0, skipped: true}, opened: ['v2', 'v1', '']});
});

test('no connection, an old browser and a newer format are not damaged versions: nothing older is opened', async() => {
    for (const reason of ['network', 'http:403', 'snapshotinvalid:nodecompression', 'snapshotinvalid:version:3']) {
        await assert.rejects(openPiece(5, [5], reason), {message: reason});
    }
});

/**
 * A piece of one face with everything selected by many people.
 *
 * @param {number} people How many.
 * @param {number} items How many ids each has selected.
 * @returns {PolyDoc} The document.
 */
function crowded(people, items) {
    const doc = new PolyDoc();
    [1, 2, 3].forEach((id) => doc.addVert(id, [0, 0, id / 100]));
    doc.addFace(4, [1, 2, 3]);
    const ids = Array.from({length: items}, (none, n) => 9007199254000000 + n);
    for (let n = 0; n < people; n++) {
        doc.sel.set('u' + n, {md: 'v', items: ids});
    }
    return doc;
}

test('what the writer writes can be read again: selections are left out before the limit, the piece never', () => {
    const bytes = serializeDoc(crowded(60, 80000));
    assert.ok(bytes.length <= MAX_DOC_BYTES, bytes.length + ' bytes');
    const back = parseDoc(bytes);
    assert.equal(back.verts.size, 3);
    assert.equal(back.faces.size, 1);
    assert.ok(back.sel.size > 40 && back.sel.size < 60, back.sel.size + ' selections');
    assert.equal(parseDoc(serializeDoc(crowded(MAX_DOC_AUTHORS + 5, 1))).sel.size, MAX_DOC_AUTHORS);
});

test('a file can be written without any selection', () => {
    const back = parseDoc(serializeDoc(crowded(3, 5), {selections: false}));
    assert.deepEqual([back.sel.size, back.verts.size], [0, 3]);
});
