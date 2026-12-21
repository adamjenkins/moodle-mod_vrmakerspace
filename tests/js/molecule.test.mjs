// This file is part of Moodle - https://moodle.org/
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
// along with Moodle.  If not, see <https://www.gnu.org/licenses/>.

/**
 * Tests of the molecule builder's chemistry (js/engine/molecule.js): the Hill formula and its parser, valence,
 * the layout's angles and determinism, the task match and the ChemJax notation.
 *
 * Run from the repository root: node --test tests/js/molecule.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
    ELEMENTS, ELEMENT_DATA, MAX_ATOMS, MOL_SCALE, bondLength, canAdd, cjxNotation, freeValence, hillFormula, layoutMolecule,
    matchesTarget, moleculeData, parseFormula, usedValence,
} from '../../js/engine/molecule.js';
import {PolyDoc} from '../../js/engine/polymesh.js';

/**
 * A document holding a molecule.
 *
 * @param {Array<Array>} atoms [id, el] each; all stored at the origin (only each molecule's root's place counts).
 * @param {number[][]} bonds [a, b, order] each.
 * @returns {PolyDoc} The document.
 */
function molecule(atoms, bonds) {
    const doc = new PolyDoc();
    atoms.forEach(([id, el]) => doc.addAtom(id, el, [0, 0, 0]));
    bonds.forEach(([a, b, order]) => doc.setBond(a, b, order));
    return doc;
}

/**
 * Hydrogens on atoms: [id, 'H'] rows and their bonds, ids counting up from a start.
 *
 * @param {number} start The first H id.
 * @param {Array<Array<number>>} on [atom id, how many H] each.
 * @returns {{atoms: Array<Array>, bonds: number[][]}} The rows.
 */
function hydrogens(start, on) {
    const atoms = [];
    const bonds = [];
    let id = start;
    on.forEach(([atom, count]) => {
        for (let k = 0; k < count; k++) {
            atoms.push([id, 'H']);
            bonds.push([atom, id, 1]);
            id++;
        }
    });
    return {atoms, bonds};
}

/**
 * Ethanol, CH3-CH2-OH: C 1, C 2, O 3, then H.
 *
 * @returns {PolyDoc} The document.
 */
function ethanol() {
    const h = hydrogens(10, [[1, 3], [2, 2], [3, 1]]);
    return molecule([[1, 'C'], [2, 'C'], [3, 'O']].concat(h.atoms), [[1, 2, 1], [2, 3, 1]].concat(h.bonds));
}

/**
 * Dimethyl ether, CH3-O-CH3: C 1, O 2, C 3, then H.
 *
 * @returns {PolyDoc} The document.
 */
function dimethylEther() {
    const h = hydrogens(10, [[1, 3], [3, 3]]);
    return molecule([[1, 'C'], [2, 'O'], [3, 'C']].concat(h.atoms), [[1, 2, 1], [2, 3, 1]].concat(h.bonds));
}

/**
 * Water: O 1, H 2 and 3.
 *
 * @returns {PolyDoc} The document.
 */
function water() {
    return molecule([[1, 'O'], [2, 'H'], [3, 'H']], [[1, 2, 1], [1, 3, 1]]);
}

/**
 * Benzene in its Kekulé form: C 1..6 with alternating double bonds, H 7..12 (H c + 6 on C c).
 *
 * @returns {PolyDoc} The document.
 */
function benzene() {
    const atoms = [];
    const bonds = [];
    for (let c = 1; c <= 6; c++) {
        atoms.push([c, 'C']);
        bonds.push([c, c % 6 + 1, c % 2 ? 2 : 1]);
    }
    const h = hydrogens(7, [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]);
    return molecule(atoms.concat(h.atoms), bonds.concat(h.bonds));
}

/**
 * The distance between two laid-out atoms.
 *
 * @param {Map<number, number[]>} at The layout.
 * @param {number} a An atom.
 * @param {number} b Another atom.
 * @returns {number} Metres.
 */
function dist(at, a, b) {
    const p = at.get(a);
    const q = at.get(b);
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/**
 * The angle a-b-c of a layout.
 *
 * @param {Map<number, number[]>} at The layout.
 * @param {number} a An outer atom.
 * @param {number} b The centre.
 * @param {number} c The other outer atom.
 * @returns {number} Degrees.
 */
function angle(at, a, b, c) {
    const p = at.get(a);
    const q = at.get(b);
    const r = at.get(c);
    const u = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    const v = [r[0] - q[0], r[1] - q[1], r[2] - q[2]];
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
    return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}

/**
 * Asserts a number is near another.
 *
 * @param {number} actual The value.
 * @param {number} expected The expected value.
 * @param {number} tolerance How far off it may be.
 * @param {string} what What it is.
 * @returns {void}
 */
function near(actual, expected, tolerance, what) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`);
}

test('the element table covers the tray', () => {
    assert.deepEqual([...ELEMENTS], ['H', 'C', 'N', 'O', 'F', 'Cl', 'Br', 'I', 'S', 'P']);
    ELEMENTS.forEach((el) => {
        const data = ELEMENT_DATA[el];
        assert.ok(data, el);
        assert.equal(data.max, data.valences[data.valences.length - 1], el + ' max is its highest valence');
    });
    assert.equal(MAX_ATOMS, 120);
    near(bondLength('C', 'C', 1), 1.52 * MOL_SCALE, 1e-12, 'C-C');
    near(bondLength('C', 'O', 2), 1.42 * 0.87 * MOL_SCALE, 1e-12, 'C=O');
    near(bondLength('C', 'C', 3), 1.52 * 0.78 * MOL_SCALE, 1e-12, 'C#C');
});

test('the Hill formula: C, then H, then alphabetical; without C all alphabetical; 1 not written', () => {
    assert.equal(hillFormula(new Map([['O', 1], ['C', 2], ['H', 6]])), 'C2H6O');
    assert.equal(hillFormula({H: 2, O: 1}), 'H2O');
    assert.equal(hillFormula(new Map([['Cl', 1], ['Br', 1], ['H', 2], ['C', 1]])), 'CH2BrCl');
    assert.equal(hillFormula({H: 1, Cl: 1}), 'ClH');
    assert.equal(hillFormula({N: 1, H: 3}), 'H3N');
    assert.equal(hillFormula({C: 1, O: 2}), 'CO2');
    assert.equal(hillFormula({C: 0, H: 0}), '');
    assert.equal(hillFormula(new Map()), '');
});

test('parseFormula reads formulas, ignores spacing and adds up repeats', () => {
    assert.deepEqual(Array.from(parseFormula('C2H6O')), [['C', 2], ['H', 6], ['O', 1]]);
    assert.deepEqual(Array.from(parseFormula(' C2 H5 OH ')), [['C', 2], ['H', 6], ['O', 1]]);
    assert.equal(hillFormula(parseFormula('CH3CH2OH')), 'C2H6O');
    assert.equal(hillFormula(parseFormula('HOCH2CH3')), 'C2H6O');
    assert.equal(hillFormula(parseFormula('CH2BrCl')), 'CH2BrCl');
    assert.equal(hillFormula(parseFormula('SF6')), 'F6S');
    assert.equal(hillFormula(parseFormula('C120')), 'C120');
    assert.equal(hillFormula(parseFormula('C02H006O')), 'C2H6O', 'leading zeros read as decimal, as the PHP mirror does');
});

test('parseFormula refuses malformed formulas, counts of 0, long counts and elements off the tray', () => {
    ['', '   ', 'c2h6o', 'C0', 'C00', 'C2H0', 'Xe', 'Na', 'Co', 'CL', 'C2H6O)', '(CH3)2O', '2C', 'C-H', 'C1000', 'C0001',
        'C121', 'C100H100', 'H'.repeat(121)].forEach((text) => {
        assert.equal(parseFormula(text), null, JSON.stringify(text));
    });
    [null, undefined, 42, ['C'], {C: 1}].forEach((value) => assert.equal(parseFormula(value), null, String(value)));
});

test('valence: used, free and what can be added', () => {
    const doc = ethanol();
    assert.equal(usedValence(doc, 1), 4);
    assert.equal(usedValence(doc, 3), 2);
    assert.equal(freeValence(doc, 1), 0);
    assert.equal(canAdd(doc, 1, 1), false);
    const bare = molecule([[1, 'C'], [2, 'O'], [3, 'S'], [4, 'P'], [5, 'H']], [[1, 2, 2]]);
    assert.equal(freeValence(bare, 1), 2, 'C=O leaves two on C');
    assert.equal(freeValence(bare, 2), 0, 'O is full');
    assert.equal(canAdd(bare, 2, 1), false);
    assert.equal(canAdd(bare, 1, 2), true);
    assert.equal(canAdd(bare, 1, 3), false);
    assert.equal(freeValence(bare, 3), 2, 'S takes 2 first');
    assert.equal(freeValence(bare, 4), 3, 'P takes 3 first');
    assert.equal(freeValence(bare, 99), 0, 'no such atom');
    assert.equal(canAdd(bare, 99, 1), false);
    bare.setBond(3, 1, 1);
    bare.addAtom(6, 'F', [0, 0, 0]);
    bare.addAtom(7, 'F', [0, 0, 0]);
    bare.setBond(3, 6, 1);
    bare.setBond(3, 7, 1);
    assert.equal(usedValence(bare, 3), 3);
    assert.equal(freeValence(bare, 3), 1, 'S with three bonds goes on to 4');
    assert.equal(canAdd(bare, 3, 3), true, 'S can reach 6');
    assert.equal(canAdd(bare, 5, 2), false, 'H takes one bond');
});

test('layout: water is bent at about 109°, with its bonds at the O-H length', () => {
    const at = layoutMolecule(water());
    near(angle(at, 2, 1, 3), 109.47, 1, 'H-O-H');
    near(dist(at, 1, 2), bondLength('O', 'H', 1), 1e-4, 'O-H');
    assert.deepEqual(at.get(1), [0, 0, 0], 'the root stays at its stored place');
});

test('layout: methane is a tetrahedron', () => {
    const h = hydrogens(2, [[1, 4]]);
    const at = layoutMolecule(molecule([[1, 'C']].concat(h.atoms), h.bonds));
    for (let a = 2; a <= 5; a++) {
        near(dist(at, 1, a), bondLength('C', 'H', 1), 1e-4, 'C-H ' + a);
        for (let b = a + 1; b <= 5; b++) {
            near(angle(at, a, 1, b), 109.47, 0.5, `H${a}-C-H${b}`);
        }
    }
});

test('layout: ammonia is pyramidal', () => {
    const h = hydrogens(2, [[1, 3]]);
    const at = layoutMolecule(molecule([[1, 'N']].concat(h.atoms), h.bonds));
    near(angle(at, 2, 1, 3), 109.47, 1, 'H-N-H');
    near(angle(at, 3, 1, 4), 109.47, 1, 'H-N-H');
});

test('layout: carbon dioxide is linear', () => {
    const at = layoutMolecule(molecule([[1, 'C'], [2, 'O'], [3, 'O']], [[1, 2, 2], [1, 3, 2]]));
    near(angle(at, 2, 1, 3), 180, 0.5, 'O=C=O');
    const rooted = layoutMolecule(molecule([[1, 'O'], [2, 'C'], [3, 'O']], [[1, 2, 2], [2, 3, 2]]));
    near(angle(rooted, 1, 2, 3), 180, 0.5, 'O=C=O laid out from an O');
});

test('layout: ethene is planar with 120° angles', () => {
    const h = hydrogens(3, [[1, 2], [2, 2]]);
    const at = layoutMolecule(molecule([[1, 'C'], [2, 'C']].concat(h.atoms), [[1, 2, 2]].concat(h.bonds)));
    at.forEach((p, id) => near(p[2], 0, 1e-5, 'z of ' + id));
    near(angle(at, 3, 1, 4), 120, 0.5, 'H-C1-H');
    near(angle(at, 3, 1, 2), 120, 0.5, 'H-C1=C');
    near(angle(at, 5, 2, 6), 120, 0.5, 'H-C2-H');
    near(angle(at, 1, 2, 5), 120, 0.5, 'C=C2-H');
    near(dist(at, 1, 2), bondLength('C', 'C', 2), 1e-4, 'C=C');
});

test('layout: benzene is a planar ring with equal C-C bonds', () => {
    const at = layoutMolecule(benzene());
    const cc = [];
    for (let c = 1; c <= 6; c++) {
        const next = c % 6 + 1;
        const prev = (c + 4) % 6 + 1;
        cc.push(dist(at, c, next));
        near(angle(at, prev, c, next), 120, 1, 'C-C-C at ' + c);
        near(angle(at, prev, c, c + 6), 120, 1, 'C-C-H at ' + c);
    }
    at.forEach((p, id) => near(p[2], 0, 1e-4, 'z of ' + id));
    const longest = Math.max(...cc);
    const shortest = Math.min(...cc);
    assert.ok(longest / shortest < 1.02, `C-C from ${shortest} to ${longest}`);
    near(shortest, 1.52 * 0.935 * MOL_SCALE, 0.002, 'C-C between single and double');
});

test('layout: the same document gives identical numbers, and a chain does not fold onto itself', () => {
    const chain = () => {
        const atoms = [];
        const bonds = [];
        for (let c = 1; c <= 8; c++) {
            atoms.push([c, 'C']);
            if (c > 1) {
                bonds.push([c - 1, c, 1]);
            }
        }
        const h = hydrogens(20, [[1, 3], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2], [8, 3]]);
        return molecule(atoms.concat(h.atoms, [[40, 'O'], [41, 'H']]), bonds.concat(h.bonds, [[40, 41, 1]]));
    };
    const one = layoutMolecule(chain());
    const two = layoutMolecule(chain());
    assert.deepEqual(Array.from(one), Array.from(two));
    assert.deepEqual(Array.from(layoutMolecule(benzene())), Array.from(layoutMolecule(benzene())));
    const ids = Array.from(one.keys()).filter((id) => id < 40);
    for (let a = 0; a < ids.length; a++) {
        for (let b = a + 1; b < ids.length; b++) {
            assert.ok(dist(one, ids[a], ids[b]) > 0.02, `${ids[a]} and ${ids[b]} overlap`);
        }
    }
    one.forEach((p) => p.forEach((c) => assert.equal(Math.round(c * 1e5) / 1e5, c, 'rounded R5')));
    assert.deepEqual(one.get(40), [0, 0, 0], 'the O-H apart is its own molecule, rooted at its stored place');
});

test('moleculeData summarises the molecule', () => {
    const data = moleculeData(ethanol());
    assert.equal(data.formula, 'C2H6O');
    assert.equal(data.complete, true);
    assert.equal(data.components, 1);
    assert.equal(data.free, 0);
    assert.equal(data.notation, 'CH_3 -CH_2 -OH');
    assert.equal(data.atoms.length, 9);
    assert.equal(data.bonds.length, 8);
    assert.deepEqual(data.atoms[0], [1, 'C', 0, 0, 0]);
    assert.deepEqual(data.bonds[0], [1, 2, 1]);
    const none = moleculeData(new PolyDoc());
    assert.deepEqual(none, {atoms: [], bonds: [], formula: '', complete: false, components: 0, free: 0, notation: null});
    const bare = moleculeData(molecule([[1, 'C'], [2, 'O']], [[1, 2, 1]]));
    assert.equal(bare.complete, false);
    assert.equal(bare.free, 2);
});

test('matchesTarget: ethanol and dimethyl ether are both C2H6O', () => {
    assert.deepEqual(matchesTarget(moleculeData(ethanol()), 'C2H6O'), {target: 'C2H6O', match: true});
    assert.deepEqual(matchesTarget(moleculeData(dimethylEther()), 'C2H6O'), {target: 'C2H6O', match: true});
    assert.deepEqual(matchesTarget(moleculeData(ethanol()), 'CH3CH2OH'), {target: 'C2H6O', match: true});
    assert.deepEqual(matchesTarget(moleculeData(ethanol()), ' C2 H6 O '), {target: 'C2H6O', match: true});
    assert.deepEqual(matchesTarget(moleculeData(water()), 'C2H6O'), {target: 'C2H6O', match: false});
});

test('matchesTarget: an incomplete molecule or two pieces do not match', () => {
    const h = hydrogens(10, [[1, 3], [2, 2]]);
    const noOH = moleculeData(molecule([[1, 'C'], [2, 'C'], [3, 'O']].concat(h.atoms), [[1, 2, 1], [2, 3, 1]].concat(h.bonds)));
    assert.equal(noOH.formula, 'C2H5O');
    assert.equal(noOH.complete, false);
    assert.deepEqual(matchesTarget(noOH, 'C2H5O'), {target: 'C2H5O', match: false});

    // Methanol and methane apart: C2H8O, every valence filled, but two molecules.
    const m = hydrogens(10, [[1, 3], [2, 1], [3, 4]]);
    const two = moleculeData(molecule([[1, 'C'], [2, 'O'], [3, 'C']].concat(m.atoms), [[1, 2, 1]].concat(m.bonds)));
    assert.equal(two.formula, 'C2H8O');
    assert.equal(two.complete, true);
    assert.equal(two.components, 2);
    assert.deepEqual(matchesTarget(two, 'C2H8O'), {target: 'C2H8O', match: false});

    assert.deepEqual(matchesTarget(moleculeData(ethanol()), 'C2H6Xx'), {target: null, match: false});
    assert.deepEqual(matchesTarget(moleculeData(ethanol()), ''), {target: null, match: false});
    assert.deepEqual(matchesTarget(null, 'C2H6O'), {target: 'C2H6O', match: false});
    assert.deepEqual(matchesTarget(moleculeData(new PolyDoc()), 'C2H6O'), {target: 'C2H6O', match: false});
});

test('cjxNotation: ethanol, dimethyl ether and water', () => {
    assert.equal(cjxNotation(ethanol()), 'CH_3 -CH_2 -OH');
    assert.equal(cjxNotation(dimethylEther()), 'CH_3 -O -CH_3');
    assert.equal(cjxNotation(water()), 'H_2O');
});

test('cjxNotation: from a carbon end whatever was built first; branches, multiple bonds and the odd cases', () => {
    // Ethanol built from the O: O 1, C 2, C 3.
    const h = hydrogens(10, [[3, 3], [2, 2], [1, 1]]);
    const fromO = molecule([[1, 'O'], [2, 'C'], [3, 'C']].concat(h.atoms), [[1, 2, 1], [2, 3, 1]].concat(h.bonds));
    assert.equal(cjxNotation(fromO), 'CH_3 -CH_2 -OH');

    // Isobutane, built from the middle: C 1 with three CH3.
    const ib = hydrogens(10, [[1, 1], [2, 3], [3, 3], [4, 3]]);
    const isobutane = molecule([[1, 'C'], [2, 'C'], [3, 'C'], [4, 'C']].concat(ib.atoms),
        [[1, 2, 1], [1, 3, 1], [1, 4, 1]].concat(ib.bonds));
    assert.equal(cjxNotation(isobutane), 'CH_3 -CH (-[2]CH_3) -CH_3');

    // Ethyne and ethene.
    const yne = hydrogens(10, [[1, 1], [2, 1]]);
    assert.equal(cjxNotation(molecule([[1, 'C'], [2, 'C']].concat(yne.atoms), [[1, 2, 3]].concat(yne.bonds))), 'CH #CH');
    const ene = hydrogens(10, [[1, 2], [2, 2]]);
    assert.equal(cjxNotation(molecule([[1, 'C'], [2, 'C']].concat(ene.atoms), [[1, 2, 2]].concat(ene.bonds))), 'CH_2 =CH_2');

    assert.equal(cjxNotation(molecule([[1, 'H'], [2, 'H']], [[1, 2, 1]])), 'H-H');
    assert.equal(cjxNotation(molecule([[1, 'H']], [])), 'H');
    assert.equal(cjxNotation(molecule([[1, 'C']], [])), 'C');
    const m = hydrogens(2, [[1, 4]]);
    assert.equal(cjxNotation(molecule([[1, 'C']].concat(m.atoms), m.bonds)), 'CH_4');
    assert.equal(cjxNotation(benzene()), null, 'a ring');
    assert.equal(cjxNotation(molecule([[1, 'C'], [2, 'O']], [])), null, 'two pieces');
    assert.equal(cjxNotation(new PolyDoc()), null, 'nothing');
});
