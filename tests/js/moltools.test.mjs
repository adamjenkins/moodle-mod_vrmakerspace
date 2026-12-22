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
 * Tests of the molecule tools (amd/src/moltools-lazy.js) with a stub session and stub tools: the ops they send, the
 * bond cycle, delete and fill, local refusals, and the formula helpers.
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMolTools, formulaLabel, formulaParts, hillFormula, parseFormula, targetStatus}
    from '../../amd/src/moltools-lazy.js';
import {applyMeshOp, cleanMeshOp} from '../../js/engine/polyops.js';
import {PolyDoc} from '../../js/engine/polymesh.js';
import {moleculeData} from '../../js/engine/molecule.js';

/**
 * Molecule data as the engine posts it.
 *
 * @param {Array[]} atoms [[id, el]].
 * @param {Array[]} bonds [[lo, hi, order]].
 * @param {Object} [extra] Other fields.
 * @returns {Object}
 */
const molecule = (atoms, bonds, extra = {}) => Object.assign({
    atoms: atoms.map(([id, el], n) => [id, el, n * 0.05, 0, 0]),
    bonds: bonds,
    formula: '',
    complete: false,
    components: atoms.length ? 1 : 0,
    free: 0,
    notation: null,
}, extra);

/**
 * Molecule tools wired to stubs that record what they are given.
 *
 * @returns {Object} {mol, sent, stack, refused, messages}
 */
const rig = () => {
    const r = {sent: [], stack: [], refused: [], messages: []};
    let stroke = 0;
    const session = {
        author: () => 'u1',
        submit: (op) => {
            r.sent.push(op);
            return true;
        },
    };
    const tools = {
        allocStroke: () => ++stroke,
        recordStroke: (s) => r.stack.push(s),
    };
    r.mol = createMolTools({
        session,
        tools,
        onRefused: (name) => r.refused.push(name),
        onMessage: (key, a) => r.messages.push([key, a]),
        now: () => 0,
    });
    return r;
};

test('addAtom sends a well-formed qadd as one stroke: the op, its end, and the stroke on the undo stack', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C']], []));
    assert.equal(r.mol.addAtom('O', 1, null), true);
    assert.deepEqual(r.sent, [{k: 'qadd', sh: 'O', ids: [1], n: 1, s: 1}, {k: 'end', s: 1}]);
    assert.deepEqual(r.stack, [1]);

    // A free atom: no anchor, a rounded point within reach.
    r.mol.addAtom('N', null, [0.0123456789, -1, 0.2]);
    assert.deepEqual(r.sent.slice(2), [{k: 'qadd', sh: 'N', ids: [], p: [0.01235, -0.4, 0.2], s: 2}, {k: 'end', s: 2}]);
    assert.deepEqual(r.stack, [1, 2]);

    // The chosen order goes with the next atom.
    r.mol.setOrder(2);
    r.mol.addAtom('O', 1, null);
    assert.equal(r.sent[4].n, 2);
    assert.deepEqual(r.refused, []);
});

test('a local valence refusal calls onRefused(valence) and sends nothing', () => {
    const r = rig();
    // H already has its one bond: nothing more can bond to it.
    r.mol.update(molecule([[1, 'C'], [2, 'H']], [[1, 2, 1]]));
    assert.equal(r.mol.addAtom('H', 2, null), false);
    assert.deepEqual(r.refused, ['valence']);
    assert.deepEqual(r.sent, []);
    assert.deepEqual(r.stack, []);

    // A double bond to a new hydrogen is refused for the new atom's sake.
    const s = rig();
    s.mol.update(molecule([[1, 'C']], []));
    s.mol.setOrder(2);
    assert.equal(s.mol.addAtom('H', 1, null), false);
    assert.deepEqual(s.refused, ['valence']);
    assert.deepEqual(s.sent, []);
});

test('cycleBond goes single, double, triple and back, skipping an order valence would refuse', () => {
    // C=C with nothing else: single → double → triple → single.
    const r = rig();
    r.mol.update(molecule([[1, 'C'], [2, 'C']], [[1, 2, 1]]));
    r.mol.cycleBond(1, 2);
    assert.deepEqual(r.sent[0], {k: 'qbond', ids: [1, 2], n: 2, s: 1});
    r.mol.update(molecule([[1, 'C'], [2, 'C']], [[1, 2, 3]]));
    r.mol.cycleBond(2, 1);
    assert.deepEqual(r.sent[2], {k: 'qbond', ids: [2, 1], n: 1, s: 2});

    // C–O where the C has two more bonds: a triple would give C five, so double goes straight back to single.
    const s = rig();
    s.mol.update(molecule([[1, 'C'], [2, 'O'], [3, 'H'], [4, 'H']], [[1, 2, 2], [1, 3, 1], [1, 4, 1]]));
    s.mol.cycleBond(1, 2);
    assert.deepEqual(s.sent[0], {k: 'qbond', ids: [1, 2], n: 1, s: 1});
    assert.deepEqual(s.refused, []);

    // O–H: no other order fits, so nothing is sent and the refusal is told.
    const t = rig();
    t.mol.update(molecule([[1, 'O'], [2, 'H']], [[1, 2, 1]]));
    assert.equal(t.mol.cycleBond(1, 2), false);
    assert.deepEqual(t.sent, []);
    assert.deepEqual(t.refused, ['valence']);
});

test('remove sends qdel with the atoms and the bond, and lets go of a removed pick', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C'], [2, 'O']], [[1, 2, 1]]));
    r.mol.select(2);
    assert.equal(r.mol.selected, 2);
    r.mol.remove({atoms: [2], bond: null});
    assert.deepEqual(r.sent, [{k: 'qdel', ids: [2], s: 1}, {k: 'end', s: 1}]);
    assert.equal(r.mol.selected, null);
    r.mol.remove({atoms: [], bond: [1, 2]});
    assert.deepEqual(r.sent[2], {k: 'qdel', ids: [], e: [1, 2], s: 2});
    // Nothing named: nothing sent.
    assert.equal(r.mol.remove({atoms: [], bond: null}), false);
    assert.equal(r.sent.length, 4);
    assert.deepEqual(r.stack, [1, 2]);
});

test('fill sends qfill for every atom or the ones named, and says when there is nothing to fill', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C'], [2, 'O']], [[1, 2, 1]]));
    r.mol.fill();
    assert.deepEqual(r.sent, [{k: 'qfill', s: 1}, {k: 'end', s: 1}]);
    r.mol.fill([2]);
    assert.deepEqual(r.sent[2], {k: 'qfill', ids: [2], s: 2});

    const s = rig();
    s.mol.update(molecule([[1, 'O'], [2, 'H'], [3, 'H']], [[1, 2, 1], [1, 3, 1]]));
    assert.equal(s.mol.fill(), false);
    assert.deepEqual(s.sent, []);
    assert.deepEqual(s.messages, [['meshrefused_empty', undefined]]);
});

test('atom() reports free bonds by the lowest normal valence still reachable', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'S'], [2, 'O'], [3, 'O'], [4, 'C']], [[1, 2, 2], [1, 3, 1], [1, 4, 1]]));
    // S uses 4: its next normal valence is 4, so none free; C uses 1 of 4.
    assert.equal(r.mol.atom(1).free, 0);
    assert.equal(r.mol.atom(4).free, 3);
    assert.equal(r.mol.atom(3).el, 'O');
    assert.equal(r.mol.atom(99), null);
});

test('formula helpers: Hill order, parsing, parts, ChemJax label and the task status', () => {
    assert.equal(hillFormula(new Map([['O', 1], ['H', 6], ['C', 2]])), 'C2H6O');
    assert.equal(hillFormula({O: 1, H: 2}), 'H2O');
    assert.equal(hillFormula({Cl: 1, Br: 1}), 'BrCl');
    assert.deepEqual(Array.from(parseFormula(' C2 H5 O H ')), [['C', 2], ['H', 6], ['O', 1]]);
    assert.equal(parseFormula('C2X'), null);
    assert.equal(parseFormula('2C'), null);
    assert.deepEqual(formulaParts('C2H6O'), [{text: 'C', sub: false}, {text: '2', sub: true}, {text: 'H', sub: false},
        {text: '6', sub: true}, {text: 'O', sub: false}]);
    assert.equal(formulaLabel('C12H22O11'), 'C_{12}H_{22}O_{11}');
    assert.equal(formulaLabel('C2H6O'), 'C_2H_6O');
    const done = {formula: 'C2H6O', complete: true, components: 1, free: 0};
    assert.equal(targetStatus(done, 'C2H5OH').match, true);
    assert.equal(targetStatus(Object.assign({}, done, {components: 2}), 'C2H6O').match, false);
    assert.equal(targetStatus(Object.assign({}, done, {complete: false}), 'C2H6O').match, false);
    assert.equal(targetStatus(done, '').target, null);
});

test('C armed, C pressed again (as the owner did), then a click on a carbon bonds a new carbon to it (2026-12-22)', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C']], []));
    r.mol.pressElement('C');
    r.mol.pressElement('C');
    assert.equal(r.mol.armed, true);
    r.mol.clickAtom(1);
    assert.deepEqual(r.sent, [{k: 'qadd', sh: 'C', ids: [1], n: 1, s: 1}, {k: 'end', s: 1}]);
});

test('with an atom picked, a tray element bonds a new atom to it instead of arming a loose one', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C']], []));
    r.mol.clickAtom(1);
    assert.equal(r.mol.selected, 1);
    r.mol.pressElement('O');
    assert.deepEqual(r.sent, [{k: 'qadd', sh: 'O', ids: [1], n: 1, s: 1}, {k: 'end', s: 1}]);
});

test('clicking an atom, then an atom of another piece, bonds the two: the owner\'s CH2-OH and CH3 (2026-12-22)', () => {
    const r = rig();
    // CH2-OH: C1 with H2, H3 and O4 (O4-H5); CH3: C6 with H7, H8, H9. Two pieces, each carbon one bond short.
    r.mol.update(molecule([[1, 'C'], [2, 'H'], [3, 'H'], [4, 'O'], [5, 'H'], [6, 'C'], [7, 'H'], [8, 'H'], [9, 'H']],
        [[1, 2, 1], [1, 3, 1], [1, 4, 1], [4, 5, 1], [6, 7, 1], [6, 8, 1], [6, 9, 1]], {components: 2}));
    r.mol.clickAtom(1);
    r.mol.clickAtom(6);
    assert.deepEqual(r.sent, [{k: 'qbond', ids: [1, 6], n: 1, s: 1}, {k: 'end', s: 1}]);
    assert.deepEqual(r.stack, [1]);
    assert.equal(r.mol.selected, null);
    assert.deepEqual(r.refused, []);
});

test('joining two full atoms takes a hydrogen off each, in the same stroke, as a chemist would', () => {
    const r = rig();
    // Two methanes: C1 with H2..H5, C6 with H7..H10. Neither carbon has a free bond.
    r.mol.update(molecule([[1, 'C'], [2, 'H'], [3, 'H'], [4, 'H'], [5, 'H'], [6, 'C'], [7, 'H'], [8, 'H'], [9, 'H'],
        [10, 'H']], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1], [6, 7, 1], [6, 8, 1], [6, 9, 1], [6, 10, 1]],
    {components: 2}));
    r.mol.clickAtom(1);
    r.mol.clickAtom(6);
    assert.deepEqual(r.sent, [{k: 'qdel', ids: [5, 10], s: 1}, {k: 'qbond', ids: [1, 6], n: 1, s: 1}, {k: 'end', s: 1}]);
    assert.deepEqual(r.stack, [1]);
    assert.deepEqual(r.refused, []);
});

test('a join with no free bond and no hydrogen to give up is refused with the valence message, nothing sent', () => {
    const r = rig();
    // Two CF4: full, and no hydrogen to replace.
    r.mol.update(molecule([[1, 'C'], [2, 'F'], [3, 'F'], [4, 'F'], [5, 'F'], [6, 'C'], [7, 'F'], [8, 'F'], [9, 'F'],
        [10, 'F']], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1], [6, 7, 1], [6, 8, 1], [6, 9, 1], [6, 10, 1]],
    {components: 2}));
    r.mol.clickAtom(1);
    r.mol.clickAtom(6);
    assert.deepEqual(r.sent, []);
    assert.deepEqual(r.refused, ['valence']);
    assert.equal(r.mol.selected, null);
});

test('clicking an atom already bonded to the picked one only moves the pick', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C'], [2, 'O']], [[1, 2, 1]]));
    r.mol.clickAtom(1);
    r.mol.clickAtom(2);
    assert.deepEqual(r.sent, []);
    assert.equal(r.mol.selected, 2);
});

/**
 * Molecule tools wired to the real engine: each op is cleaned and applied to a document, and after each stroke the
 * tools get the document's molecule data, as the studio's engine client gives it.
 *
 * @returns {Object} {mol, doc, refused}
 */
const engineRig = () => {
    const r = {doc: new PolyDoc(), refused: []};
    let stroke = 0;
    let index = 0;
    const session = {
        author: () => 'u1',
        submit: (op) => {
            if (op.k === 'end') {
                r.mol.update(moleculeData(r.doc));
                return true;
            }
            index++;
            const clean = cleanMeshOp(Object.assign({a: 'u1', i: index}, op));
            assert.ok(clean, 'clean: ' + JSON.stringify(op));
            const result = applyMeshOp(r.doc, clean);
            assert.equal(result.ok, true, JSON.stringify(op) + ' refused ' + result.reason);
            return true;
        },
    };
    r.mol = createMolTools({
        session,
        tools: {allocStroke: () => ++stroke, recordStroke: () => undefined},
        onRefused: (name) => r.refused.push(name),
        now: () => 0,
    });
    r.mol.update(moleculeData(r.doc));
    return r;
};

test('ethanol the owner\'s way: C-C, Add hydrogens, pick an H, press O, Add hydrogens (2026-12-22)', () => {
    const r = engineRig();
    r.mol.pressElement('C');
    assert.equal(r.mol.addAtom('C', null, [0, 0, 0]), true);
    const c1 = r.mol.data.atoms[0][0];
    r.mol.clickAtom(c1);
    assert.equal(r.mol.atom(c1).el, 'C');
    r.mol.fill();
    assert.equal(r.mol.data.formula, 'C2H6');

    // Pick one hydrogen (armed C would bond to it: Escape first, as the studio does) and press O.
    r.mol.setArmed(false);
    const h = r.mol.data.atoms.find((row) => row[1] === 'H')[0];
    r.mol.clickAtom(h);
    assert.equal(r.mol.selected, h);
    assert.equal(r.mol.pressElement('O'), true);
    assert.equal(r.mol.data.formula, 'C2H5O');
    // The pick moved to the new oxygen, which sits on a carbon where the hydrogen was.
    const o = r.mol.selected;
    assert.equal(r.mol.atom(o).el, 'O');
    const carbonOf = r.mol.data.bonds.find((b) => b.includes(o));
    assert.ok(carbonOf, 'the O is bonded');
    assert.equal(r.mol.atom(carbonOf[0] === o ? carbonOf[1] : carbonOf[0]).el, 'C');
    assert.equal(r.mol.atom(h), null, 'the hydrogen is gone');

    r.mol.fill();
    assert.equal(r.mol.data.formula, 'C2H6O');
    assert.equal(r.mol.data.complete, true);
    assert.equal(r.mol.data.components, 1);
    const onO = r.mol.data.bonds.filter((b) => b.includes(o)).map((b) => (b[0] === o ? b[1] : b[0]));
    assert.deepEqual(onO.map((id) => r.mol.atom(id).el).sort(), ['C', 'H']);
    assert.deepEqual(r.refused, []);
});

test('replacing a hydrogen is one stroke, and with a carbon picked an element still bonds a new atom to it', () => {
    const r = rig();
    r.mol.update(molecule([[1, 'C'], [2, 'H']], [[1, 2, 1]]));
    r.mol.clickAtom(2);
    r.mol.pressElement('N');
    assert.deepEqual(r.sent, [{k: 'qdel', ids: [2], s: 1}, {k: 'qadd', sh: 'N', ids: [1], n: 1, s: 1}, {k: 'end', s: 1}]);
    assert.deepEqual(r.stack, [1]);

    const s = rig();
    s.mol.update(molecule([[1, 'C'], [2, 'H']], [[1, 2, 1]]));
    s.mol.clickAtom(1);
    s.mol.pressElement('O');
    assert.deepEqual(s.sent, [{k: 'qadd', sh: 'O', ids: [1], n: 1, s: 1}, {k: 'end', s: 1}]);
});
