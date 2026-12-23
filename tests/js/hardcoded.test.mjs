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
 * What a review of the plugin found by reading (GitHub issues 1 and 2), kept from coming back: no sentence is written into an
 * error of the scripts (a person may be shown it, in English whatever the site's language), and no JavaScript is written
 * into PHP.
 *
 * Run from the repository root: node --test tests/js/hardcoded.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The plugin's own files of a kind.
 *
 * @param {string} dir A directory of the plugin, '' for all of it.
 * @param {string} extension Such as '.js'.
 * @returns {string[]} Paths from the root.
 */
const files = (dir, extension) => readdirSync(ROOT + dir, {recursive: true})
    .map((name) => (dir ? dir + '/' : '') + String(name).split('\\').join('/'))
    .filter((name) => name.endsWith(extension) && !/(^|\/)(node_modules|thirdparty|build|\.git|tests)\//.test(name));

/**
 * A file without its comments, the line numbers kept.
 *
 * @param {string} name Path from the root.
 * @returns {string}
 */
const code = (name) => readFileSync(ROOT + name, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ''))
    .replace(/^[ \t]*\/\/.*$/gm, '');

/** Where an error gets its text: up to the end of the statement, or of the line for a property. */
const ERRORS = /(?:new\s+\w*Error\(|\binvalid\(|\.fail\()[^;]{0,300};|\bmessage:.*$/gm;

/** A quoted text of two words or more. */
const SENTENCE = /'[^'\n]*[A-Za-z]{2,},? \(?[A-Za-z]{2,}[^'\n]*'|'[A-Z][A-Za-z]* '|`[^`]*[A-Za-z]{2,} [A-Za-z]{2,}[^`]*`/;

test('no error of the scripts carries a sentence: a short code, and the words come from the language file', () => {
    const found = [];
    [...files('amd/src', '.js'), ...files('js', '.js')].forEach((name) => {
        const text = code(name);
        for (const match of text.matchAll(ERRORS)) {
            const sentence = match[0].match(SENTENCE);
            if (sentence) {
                found.push(`${name}:${text.slice(0, match.index).split('\n').length} ${sentence[0]}`);
            }
        }
    });
    assert.deepEqual(found, []);
});

test('no JavaScript is written into PHP: modules of amd/src, started with js_call_amd', () => {
    const found = files('', '.php').filter((name) => /js_amd_inline|js_init_code|<script/.test(code(name)));
    assert.deepEqual(found, []);
});
