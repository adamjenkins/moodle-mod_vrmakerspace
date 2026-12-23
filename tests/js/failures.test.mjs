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
 * What a person is told when something goes wrong (amd/src/failures-lazy.js): every code of the scripts and the 3D engine
 * becomes a string of the language file, Moodle's own answers stay as they are, and nothing a browser or a program error
 * says in English is shown.
 *
 * Run from the repository root: node --test tests/js/failures.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FAILURE_STRING_KEYS, failure, failureText, shownFailure} from '../../amd/src/failures-lazy.js';
import {init as watchStartModel} from '../../amd/src/startmodel-lazy.js';
import {parseModel} from '../../js/engine/meshimport.js';

const LANG = readFileSync(new URL('../../lang/en/vrmakerspace.php', import.meta.url), 'utf8');

/**
 * The key and parameter instead of the string.
 *
 * @param {string} key String key.
 * @param {string} [a] Parameter.
 * @returns {string}
 */
const text = (key, a) => key + (a ? '|' + a : '');

test('every string the module asks for is in the language file', () => {
    FAILURE_STRING_KEYS.forEach((key) => assert.ok(LANG.includes(`$string['${key}'] = `), key));
});

test('a code becomes its string, with or without details for the console', () => {
    assert.equal(failureText(failure('nowebrtc'), text), 'failure_nowebrtc');
    assert.equal(failureText(failure('http:404'), text), 'failure_file|404');
    assert.equal(failureText({errorcode: 'invalidresponse', message: 'invalidresponse'}, text), 'failure_network');
    assert.equal(failureText(failure('snapshotinvalid:mesh:badvertex'), text), 'failure_snapshot|mesh:badvertex');
    assert.match(failureText(failure('snapshotinvalid:nodecompression'), text), /^failure_oldbrowser/);
});

test('an uploaded model that cannot be read says so, not "not an STL file"', () => {
    let error = null;
    try {
        parseModel(new Uint8Array(10), 'stl');
    } catch (e) {
        error = failure(e.message);
    }
    assert.match(failureText(error, text), /^failure_modelbad/);
});

test('what a browser or a program error says is never shown', () => {
    const type = new TypeError('Cannot read properties of undefined');
    assert.equal(failureText(type, text), 'failure_other');
    assert.equal(failureText(failure(type.message), text), 'failure_other');
    assert.equal(failureText({errorcode: 'network', message: 'Failed to fetch'}, text), 'failure_network');
    assert.equal(failureText(null, text), 'failure_other');
    assert.equal(failureText('NotSupportedError', text), 'failure_other');
});

test('what Moodle answers is already in the reader\'s language and stays', () => {
    assert.equal(failureText({errorcode: 'cannotsculpt', message: 'この作品は閉じられています。'}, text), 'この作品は閉じられています。');
    assert.equal(failureText(shownFailure('closed', 'Closed.'), text), 'Closed.');
});

test('the form: a starting model that does not suit the ways of making is replaced, one that does stays', () => {
    const field = (value) => {
        const made = {value, events: 0, addEventListener: (type, fn) => {
            made.change = fn;
        }, dispatchEvent: () => made.events++};
        return made;
    };
    const fields = {'id_methods': field('both'), 'id_startmodel': field('lump')};
    globalThis.document = {getElementById: (id) => fields[id] || null};
    watchStartModel({both: ['lump', 'meshcube'], model: ['meshcube', 'empty']}, {both: 'lump', model: 'meshcube'});
    fields.id_methods.value = 'model';
    fields.id_methods.change();
    assert.equal(fields.id_startmodel.value, 'meshcube');
    assert.equal(fields.id_startmodel.events, 1);
    fields.id_methods.value = 'both';
    fields.id_methods.change();
    assert.equal(fields.id_startmodel.value, 'meshcube');
    assert.equal(fields.id_startmodel.events, 1);
    delete globalThis.document;
});
