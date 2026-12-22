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
 * Show me how on a molecule task (owner, 2026-12-22: "when I click it, nothing happens"): the studio's panel has steps
 * for Molecules, and styles.css shows them in Molecules instead of hiding the whole panel there.
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const here = new URL('../../', import.meta.url);
const css = readFileSync(new URL('styles.css', here), 'utf8');
const template = readFileSync(new URL('templates/studio.mustache', here), 'utf8');
const strings = readFileSync(new URL('lang/en/vrmakerspace.php', here), 'utf8');

/**
 * The CSS rules (selectors and body) whose body hides something.
 *
 * @returns {Array<{selectors: string[], body: string}>}
 */
const hidingRules = () => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({selectors: m[1].split(',').map((x) => x.trim()), body: m[2]}))
    .filter((rule) => /display\s*:\s*none/.test(rule.body));

test('in Molecules the Show me how panel itself is not hidden, so the button opens something', () => {
    const hidden = hidingRules().flatMap((rule) => rule.selectors)
        .filter((selector) => /method-molecule/.test(selector) && /\.mod_vrmakerspace-showme\s*$/.test(selector));
    assert.deepEqual(hidden, []);
});

test('the panel has Molecules steps, shown in Molecules and hidden in Clay and Shapes', () => {
    const list = template.match(/<ol[^>]*mod_vrmakerspace-showme-molecule[^>]*>([\s\S]*?)<\/ol>/);
    assert.ok(list, 'a Molecules list in the Show me how panel');
    const keys = [...list[1].matchAll(/\{\{#str\}\}\s*(showme_molecule_\d+),/g)].map((m) => m[1]);
    assert.ok(keys.length >= 5, 'steps: ' + keys.join(', '));
    keys.forEach((key) => assert.match(strings, new RegExp("\\$string\\['" + key + "'\\]"), key + ' in lang/en'));
    const selectors = hidingRules().flatMap((rule) => rule.selectors);
    assert.ok(selectors.some((s) => /method-sculpt\s+\.mod_vrmakerspace-showme-molecule$/.test(s)), 'hidden in Clay');
    assert.ok(selectors.some((s) => /method-model\s+\.mod_vrmakerspace-showme-molecule$/.test(s)), 'hidden in Shapes');
    assert.ok(selectors.some((s) => /method-molecule\s+\.mod_vrmakerspace-showme-sculpt$/.test(s)), 'Clay steps hidden');
    assert.ok(selectors.some((s) => /method-molecule\s+\.mod_vrmakerspace-showme-model$/.test(s)), 'Shapes steps hidden');
});
