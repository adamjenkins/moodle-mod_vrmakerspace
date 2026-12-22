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
 * Molecules built by key presses alone, through the real engine, and what is said (owner, 2026-12-22: "Yeah, that'd be
 * cool").
 *
 * Run from the repository root: node --test tests/js/molkeys.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMolKeys, freeSpot} from '../../amd/src/molkeys-lazy.js';
import {createMolTools} from '../../amd/src/moltools-lazy.js';
import {applyMeshOp, cleanMeshOp} from '../../js/engine/polyops.js';
import {PolyDoc} from '../../js/engine/polymesh.js';
import {moleculeData} from '../../js/engine/molecule.js';

const strings = Object.fromEntries([...readFileSync(new URL('../../lang/en/vrmakerspace.php', import.meta.url), 'utf8')
    .matchAll(/^\$string\['([^']+)'\] = '((?:\\.|[^'\\])*)';$/gm)].map((match) => [match[1], match[2]]));

/**
 * The keyboard on the molecule tools on the real engine.
 *
 * @param {boolean} [slow] Whether the engine answers only when answer() is called, as in the browser.
 * @returns {Object}
 */
const rig = (slow = false) => {
    const r = {undo: () => false, doc: new PolyDoc(), said: [], refused: [], shakes: 0, view: [], timers: [], unanswered: 0};
    let stroke = 0;
    let index = 0;
    r.answer = () => {
        r.unanswered = 0;
        r.mol.update(moleculeData(r.doc));
        r.keys.data();
    };
    const session = {
        author: () => 'u1',
        submit: (op) => {
            if (op.k === 'end') {
                r.unanswered++;
                if (!slow) {
                    r.answer();
                }
                return true;
            }
            const clean = cleanMeshOp(Object.assign({a: 'u1', i: ++index}, op));
            assert.ok(clean, JSON.stringify(op));
            assert.equal(applyMeshOp(r.doc, clean).ok, true, JSON.stringify(op));
            return true;
        },
    };
    r.mol = createMolTools({session, tools: {allocStroke: () => ++stroke, recordStroke: () => undefined},
        onRefused: (name) => r.refused.push(name), now: () => 0});
    r.keys = createMolKeys({
        mol: r.mol, strings, lang: 'en',
        // Looking along z, 1000 px to the metre.
        screen: (p) => [p[0] * 1000, -p[1] * 1000],
        spot: () => freeSpot((r.mol.data.atoms || []).map((row) => row.slice(2)), [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]),
        state: () => r.mol.data.formula,
        say: (text) => r.said.push(text),
        here: () => true,
        shake: () => r.shakes++,
        undo: (again) => r.undo(again),
        slide: (x, y) => r.view.push(['slide', x, y]),
        zoom: (times) => r.view.push(['zoom', times]),
        later: (fn) => r.timers.push(fn),
    });
    r.mol.update(moleculeData(r.doc));
    r.type = (...names) => names.forEach((name) => assert.equal(r.keys.press(name, false), true, name));
    r.last = () => r.said[r.said.length - 1];
    r.formula = () => [r.mol.data.formula, r.mol.data.complete, r.mol.data.components];
    r.elements = () => r.mol.data.atoms.map((row) => row[1]).join('');
    return r;
};

test('C C O H is ethanol, and each step is said', () => {
    const r = rig();
    r.type('c');
    assert.equal(r.last(), 'Carbon 1, 4 places free. C');
    r.type('c');
    assert.equal(r.last(), 'Carbon 2, joined to Carbon 1, 3 places free. C2');
    r.type('O');
    assert.equal(r.last(), 'Oxygen 3, joined to Carbon 2, 1 place free. C2O');
    r.type('h');
    assert.deepEqual(r.formula(), ['C2H6O', true, 1]);
    assert.equal(r.last(), 'Oxygen 3, joined to Carbon 2 and 1 hydrogen. C2H6O');
    assert.equal(r.mol.armed, false);
    assert.deepEqual(r.refused, []);
});

test('typed faster than the engine answers, no key is lost', () => {
    const r = rig(true);
    r.type('c', 'c', 'o', 'h');
    for (let n = 0; n < 10 && r.unanswered; n++) {
        r.answer();
    }
    assert.deepEqual(r.formula(), ['C2H6O', true, 1]);
});

test('an engine that never answers holds the keys up for a while only', () => {
    const r = rig(true);
    r.type('c', 'End');
    assert.equal(r.said.length, 0);
    r.timers.shift()();
    assert.equal(r.mol.settling, false);
    assert.equal(r.said.length, 1);
});

test('C 2 C H is ethene: 2 is for the next atom only', () => {
    const r = rig();
    r.type('c', '2');
    assert.equal(r.last(), 'Double bond');
    r.type('c');
    assert.equal(r.mol.order, 1);
    assert.equal(r.last(), 'Carbon 2, joined to Carbon 1 (Double bond), 2 places free. C2');
    r.type('h');
    assert.deepEqual(r.formula(), ['C2H4', true, 1]);
});

test('acetic acid: a double bond, back to the carbon, a branch', () => {
    const r = rig();
    r.type('c', 'c', '2', 'o', 'PageUp', 'PageUp');
    assert.equal(r.last(), 'Carbon 2, joined to Carbon 1 and Oxygen 3 (Double bond), 1 place free');
    r.type('o', 'h');
    assert.deepEqual(r.formula(), ['C2H4O2', true, 1]);
});

test('arrows go atom, bond, atom, the way they point on the screen, and leave the view alone', () => {
    const r = rig();
    r.type('c', 'c');
    const [a, b] = r.mol.data.atoms.map((row) => row.slice(2));
    const way = [b[0] - a[0], a[1] - b[1]];
    const across = Math.abs(way[0]) >= Math.abs(way[1]);
    const names = across ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const [back, on] = way[across ? 0 : 1] > 0 ? names : names.slice().reverse();
    r.type(back);
    assert.equal(r.last(), 'Single bond, between Carbon 1 and Carbon 2');
    r.type(back);
    assert.equal(r.last(), 'Carbon 1, joined to Carbon 2, 3 places free');
    r.type(on, on);
    assert.equal(r.last(), 'Carbon 2, joined to Carbon 1, 3 places free');
    assert.deepEqual(r.view, []);
    assert.equal(r.keys.press('ArrowRight', true), true);
    r.type('+');
    assert.deepEqual(r.view, [['slide', 1, -0], ['zoom', 0.9]]);
});

test('on a bond, 2 makes it double and Delete takes it away', () => {
    const r = rig();
    r.type('c', 'c', 'PageUp', '2');
    assert.equal(r.mol.data.bonds[0][2], 2);
    assert.equal(r.last(), 'Double bond, between Carbon 1 and Carbon 2. C2');
    r.type('Delete');
    assert.deepEqual(r.mol.data.bonds, []);
    assert.equal(r.last(), 'Carbon 1, 4 places free. C2');
});

test('Escape and a letter start a new piece; Space on an atom of each joins them', () => {
    const r = rig();
    r.type('c', 'Escape');
    assert.equal(r.last(), 'Nothing chosen');
    r.type('o');
    assert.equal(r.formula()[2], 2);
    r.type(' ');
    assert.equal(r.last(), 'Oxygen 2, 2 places free, ready to join');
    r.type('Home', ' ', 'h');
    assert.deepEqual(r.formula(), ['CH4O', true, 1]);
    assert.equal(r.mol.held, null);
});

test('every hydrogen can be reached, and a letter there replaces it: ethane to ethanol', () => {
    const r = rig();
    r.type('c', 'c', 'h', 'Home');
    const seen = new Set([r.mol.selected]);
    for (let n = 0; n < 8; n++) {
        r.type('PageDown');
        seen.add(r.mol.selected);
    }
    assert.equal([...seen].filter((id) => id !== null).length, 8);
    assert.equal(r.last(), 'Hydrogen, on Carbon 2');
    r.type('o', 'h');
    assert.deepEqual(r.formula(), ['C2H6O', true, 1]);
});

test('Delete, or an undo, goes to the atom beside it, so the next letter still goes on the molecule', () => {
    const r = rig();
    r.type('c', 'c', 'o', 'Delete');
    assert.equal(r.last(), 'Carbon 2, joined to Carbon 1, 3 places free. C2');
    const without = moleculeData(r.doc);
    r.type('n');
    r.undo = () => {
        r.mol.update(without);
        r.keys.data();
        return true;
    };
    assert.equal(r.keys.press('z', true), true);
    assert.equal(r.last(), 'Carbon 2, joined to Carbon 1, 3 places free. C2');
});

test('a letter with no place free sends nothing, says why and shakes the ring', () => {
    const r = rig();
    r.type('c', 'f', 'c');
    assert.equal(r.elements(), 'CF');
    assert.deepEqual(r.refused, ['valence']);
    assert.equal(r.shakes, 1);
});

test('a key held down moves on but does not go on adding, and other keys are left to the browser', () => {
    const r = rig();
    r.type('c');
    assert.equal(r.keys.press('c', false, true), true);
    assert.equal(r.elements(), 'C');
    ['Tab', 'F5', '?', 'a', 'Enter'].forEach((name) => assert.equal(r.keys.press(name, false), false, name));
    ['c', 'v', 'n', 's'].forEach((name) => assert.equal(r.keys.press(name, true), false, 'Ctrl+' + name));
});

test('a new piece starts beside the molecule and inside the work area', () => {
    const sides = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
    assert.deepEqual(freeSpot([], sides), [0, 0, 0]);
    const long = Array.from({length: 13}, (all, n) => [(n - 6) * 0.06, 0, 0]);
    const spot = freeSpot(long, sides);
    assert.ok(spot.every((v) => Math.abs(v) <= 0.4));
    assert.ok(long.every((p) => Math.hypot(...p.map((v, k) => v - spot[k])) > 0.09));
});

test('undo waits its turn behind the keys typed before it', () => {
    const r = rig(true);
    const asked = [];
    r.undo = () => asked.push(r.elements());
    r.type('c', 'o');
    r.keys.press('z', true);
    assert.deepEqual(asked, []);
    r.answer();
    r.answer();
    assert.deepEqual(asked, ['CO']);
});

test('after Delete on what the mouse picked nothing is picked, and a click after the keyboard starts anew', () => {
    const r = rig();
    r.type('c', 'c', 'c');
    r.keys.click();
    assert.equal(r.mol.selected, null);
    const [first, , last] = r.mol.data.atoms.map((row) => row[0]);
    r.mol.clickAtom(last);
    r.type('Delete');
    assert.equal(r.mol.selected, null);
    r.keys.click();
    r.mol.clickAtom(first);
    assert.equal(r.mol.selected, first);
    assert.equal(r.mol.data.bonds.length, 1);
    // A bond the keyboard picked is let go of too.
    r.type('Home', 'PageDown');
    assert.ok(r.mol.bondPicked);
    r.keys.click();
    assert.equal(r.mol.bondPicked, null);
});

test('a change the engine refuses frees the keyboard at once', () => {
    const r = rig(true);
    r.type('c', 'c');
    r.keys.refused();
    assert.equal(r.mol.settling, false);
    assert.equal(r.shakes, 1);
    r.type('Home');
    assert.equal(r.said.length, 1);
});

test('data that changes nothing in the molecule says nothing and lets no waiting key go', () => {
    const r = rig();
    r.type('c', 'c');
    const said = r.said.length;
    r.keys.data();
    assert.equal(r.said.length, said);
});

test('someone else\'s new atom is not taken for one\'s own', () => {
    const r = rig(true);
    r.type('c');
    const mine = moleculeData(r.doc);
    r.mol.update(Object.assign({}, mine, {atoms: [[99, 'C', 0.2, 0, 0]]}));
    r.keys.data();
    assert.equal(r.mol.selected, null);
    r.answer();
    assert.equal(r.mol.selected, mine.atoms[0][0]);
});

test('2 is used up by a join as well', () => {
    const r = rig();
    r.type('c', 'Escape', 'c', '2', ' ', 'Home', ' ');
    assert.equal(r.mol.data.bonds[0][2], 2);
    assert.equal(r.mol.order, 1);
});

test('Tab is never taken on the 3D view', () => {
    const studio = readFileSync(new URL('../../amd/src/studio-lazy.js', import.meta.url), 'utf8');
    assert.doesNotMatch(studio, /'Tab'/);
});
