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
    matchesTarget, moleculeData, moleculeSDF, parseFormula, usedValence,
} from '../../js/engine/molecule.js';
import {PolyDoc} from '../../js/engine/polymesh.js';
import {PUBCHEM} from './pubchem-shapes.mjs';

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

/**
 * How far some points lie from the plane through three of them that fits best.
 *
 * @param {number[][]} points [x, y, z] each.
 * @returns {number} The distance of the point furthest from it.
 */
function offPlane(points) {
    let best = Infinity;
    points.forEach((p, i) => points.slice(i + 1).forEach((q, j) => points.slice(i + j + 2).forEach((r) => {
        const [u, v] = [q, r].map((e) => e.map((c, k) => c - p[k]));
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...n);
        if (l > 1e-6) {
            const off = (e) => Math.abs(e.reduce((sum, c, k) => sum + (c - p[k]) * n[k], 0)) / l;
            best = Math.min(best, Math.max(...points.map(off)));
        }
    })));
    return best;
}

test('layout: a nitrogen beside a double bond lies flat, with the angles PubChem has', () => {
    Object.entries(PUBCHEM).forEach(([name, {atoms, bonds}]) => {
        const at = layoutMolecule(molecule(atoms.map(([el], n) => [n + 1, el]), bonds));
        const real = new Map(atoms.map(([, x, y, z], n) => [n + 1, [x, y, z]]));
        const heavy = atoms.map(([el], n) => (el === 'H' ? 0 : n + 1)).filter(Boolean);
        assert.ok(offPlane(heavy.map((id) => at.get(id))) < 0.05 * MOL_SCALE, name + ' is flat but for hydrogens');
        // Hydrogens on the nitrogens lie in the plane too.
        atoms.forEach(([el], n) => {
            const round = bonds.filter(([a, b]) => a === n + 1 || b === n + 1).map(([a, b]) => (a === n + 1 ? b : a));
            if (el === 'N' && round.length === 3) {
                assert.ok(offPlane([n + 1].concat(round).map((id) => at.get(id))) < 0.05 * MOL_SCALE, name + ' N ' + (n + 1));
            }
            if (el !== 'H') {
                // The furthest off is the crowded N-CH3 between caffeine's two C=O: 116.5 degrees here, 126.7 in PubChem.
                round.forEach((a, i) => round.slice(i + 1).forEach((b) => {
                    near(angle(at, a, n + 1, b), angle(real, a, n + 1, b), 11, `${name} ${a}-${n + 1}-${b}`);
                }));
            }
        });
    });
});

test('layout: a nitrogen with single bonds only round it stays a pyramid', () => {
    // Methylamine, and N beside a C=O two bonds away (aminoacetone's N).
    const h = hydrogens(10, [[1, 3], [2, 2]]);
    const at = layoutMolecule(molecule([[1, 'C'], [2, 'N']].concat(h.atoms), [[1, 2, 1]].concat(h.bonds)));
    near(angle(at, 1, 2, 13), 109.47, 1, 'C-N-H');
    const k = hydrogens(10, [[1, 2], [2, 2], [5, 3]]);
    const far = layoutMolecule(molecule([[1, 'N'], [2, 'C'], [3, 'C'], [4, 'O'], [5, 'C']].concat(k.atoms),
        [[1, 2, 1], [2, 3, 1], [3, 4, 2], [3, 5, 1]].concat(k.bonds)));
    near(angle(far, 10, 1, 11), 109.47, 1, 'H-N-H');
});

test('layout: a skeleton without its hydrogens has the shape it keeps when they come', () => {
    const ring = [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1]];
    const carbons = [1, 2, 3, 4, 5, 6].map((id) => [id, 'C']);
    const bare = layoutMolecule(molecule(carbons, ring));
    for (let c = 1; c <= 6; c++) {
        near(dist(bare, c, c % 6 + 1), 1.52 * 0.935 * MOL_SCALE, 0.002, 'C-C of a bare ring at ' + c);
        near(angle(bare, (c + 4) % 6 + 1, c, c % 6 + 1), 120, 1, 'C-C-C of a bare ring at ' + c);
    }
    // Before the ring is closed, and with some of its hydrogens.
    const open = layoutMolecule(molecule(carbons, ring.slice(0, 5)));
    for (let c = 2; c <= 5; c++) {
        near(angle(open, c - 1, c, c + 1), 120, 1, 'C-C-C of the open chain at ' + c);
    }
    const one = layoutMolecule(molecule(carbons.concat([[7, 'H']]), ring.concat([[1, 7, 1]])));
    for (let c = 1; c <= 6; c++) {
        near(dist(one, c, c % 6 + 1), 1.52 * 0.935 * MOL_SCALE, 0.002, 'C-C with one H at ' + c);
    }
    // Propane's three carbons, water's and ammonia's kind of angle in ethers and amines with places free.
    near(angle(layoutMolecule(molecule([[1, 'C'], [2, 'C'], [3, 'C']], [[1, 2, 1], [2, 3, 1]])), 1, 2, 3), 109.47, 1, 'C-C-C');
    near(angle(layoutMolecule(molecule([[1, 'C'], [2, 'N'], [3, 'C']], [[1, 2, 1], [2, 3, 1]])), 1, 2, 3), 109.47, 1, 'C-N-C');
});

test('layout: rings joined to rings are flat and whole, in whatever order they were built', () => {
    const systems = {
        naphthalene: [10, [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1], [5, 7, 1], [7, 8, 2], [8, 9, 1],
            [9, 10, 2], [10, 6, 1]]],
        anthracene: [14, [[1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 6, 2], [6, 1, 1], [5, 7, 1], [7, 8, 2], [8, 9, 1],
            [9, 10, 2], [10, 6, 1], [9, 11, 1], [11, 12, 2], [12, 13, 1], [13, 14, 2], [14, 10, 1]]],
    };
    Object.entries(systems).forEach(([name, [count, bonds]]) => {
        // Six orders of building: the numbers of the atoms go round in steps that visit each of them.
        [1, 3, 5, 9, 11, 13].forEach((step) => {
            const size = count + 1;
            const id = (n) => (step % size && size % step ? n * step % size || size : n);
            const own = new Set(Array.from({length: count}, (_, n) => id(n + 1)));
            if (own.size < count) {
                return;
            }
            const free = Array.from({length: count}, (_, n) => [id(n + 1),
                4 - bonds.reduce((sum, [a, b, o]) => sum + (a === n + 1 || b === n + 1 ? o : 0), 0)]);
            const h = hydrogens(100, free);
            const at = layoutMolecule(molecule(Array.from(own, (n) => [n, 'C']).sort((a, b) => a[0] - b[0]).concat(h.atoms),
                bonds.map(([a, b, o]) => [id(a), id(b), o]).concat(h.bonds)));
            assert.ok(offPlane(Array.from(own, (n) => at.get(n))) < 0.05 * MOL_SCALE, `${name} ${step} is flat`);
            bonds.forEach(([a, b]) => near(dist(at, id(a), id(b)), 1.42 * MOL_SCALE, 0.12 * MOL_SCALE, `${name} ${step} ${a}-${b}`));
            const all = Array.from(at.keys());
            all.forEach((a, n) => all.slice(n + 1).forEach((b) => {
                assert.ok(dist(at, a, b) > MOL_SCALE, `${name} ${step} ${a} on ${b}`);
            }));
        });
    });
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

/**
 * Reads an SDF file by the columns the V2000 format fixes, and refuses anything out of its column.
 *
 * @param {string} text The file.
 * @returns {{title: string, program: string, comment: string, atoms: Array<Array>, bonds: number[][]}} atoms
 *     [el, x, y, z, charge, valence], bonds [a, b, order] with the first atom as 1.
 */
function readV2000(text) {
    const lines = text.split('\n');
    const [atoms, bonds] = [Number(lines[3].slice(0, 3)), Number(lines[3].slice(3, 6))];
    assert.equal(lines[3].length, 39);
    assert.equal(lines[3].slice(33), ' V2000');
    assert.deepEqual(lines.slice(4 + atoms + bonds), ['M  END', '$$$$', '']);
    return {
        title: lines[0],
        program: lines[1],
        comment: lines[2],
        atoms: lines.slice(4, 4 + atoms).map((line) => {
            assert.match(line, /^( *-?\d+\.\d{4}){3} [A-Z][a-z ] ( \d|\d\d)(  \d| \d\d){11}$/);
            return [line.slice(31, 34).trim(), Number(line.slice(0, 10)), Number(line.slice(10, 20)), Number(line.slice(20, 30)),
                Number(line.slice(36, 39)), Number(line.slice(48, 51))];
        }),
        bonds: lines.slice(4 + atoms, 4 + atoms + bonds).map((line) => {
            assert.equal(line.length, 21);
            return [0, 3, 6].map((at) => Number(line.slice(at, at + 3)));
        }),
    };
}

test('an SDF file holds the atoms, the bonds and the shape as drawn, in ångström', () => {
    const doc = ethanol();
    doc.addAtom(1, 'C', [0.31, -0.2, 0.17]);
    const data = moleculeData(doc);
    const file = readV2000(moleculeSDF(doc, 'My\n piece:  エタノール'));
    assert.equal(file.title, 'My piece: エタノール');
    assert.equal(file.program.length, 22);
    assert.equal(file.program.slice(20), '3D');
    assert.equal(file.comment, 'C2H6O');
    assert.deepEqual(file.atoms.map((a) => a[0]), data.atoms.map((a) => a[1]));
    const ids = data.atoms.map((a) => a[0]);
    assert.deepEqual(file.bonds, data.bonds.map(([a, b, order]) => [ids.indexOf(a) + 1, ids.indexOf(b) + 1, order]));
    // The same distances between any two, and not a mirror image: only moved, so that its middle is at 0.
    const move = [1, 2, 3].map((k) => data.atoms[0][k + 1] / MOL_SCALE - file.atoms[0][k]);
    data.atoms.forEach((atom, n) => [1, 2, 3].forEach((k) => {
        assert.ok(Math.abs(atom[k + 1] / MOL_SCALE - move[k - 1] - file.atoms[n][k]) < 2e-4);
    }));
    [1, 2, 3].forEach((k) => assert.ok(Math.abs(file.atoms.reduce((sum, a) => sum + a[k], 0)) < 1e-2));
    const [c, o] = [file.atoms[1], file.atoms[2]];
    assert.ok(Math.abs(Math.hypot(c[1] - o[1], c[2] - o[2], c[3] - o[3]) - 1.42) < 0.05);
});

test('an SDF file has no charges, and only open bonds are marked, so that no program fills them with hydrogens', () => {
    readV2000(moleculeSDF(ethanol(), '')).atoms.forEach((a) => assert.deepEqual(a.slice(4), [0, 0]));
    // C=O with nothing else, an oxygen on its own, and sulfur with three bonds.
    const open = molecule([[1, 'C'], [2, 'O'], [3, 'O'], [4, 'S'], [5, 'O'], [6, 'H']], [[1, 2, 2], [4, 5, 2], [4, 6, 1]]);
    assert.deepEqual(readV2000(moleculeSDF(open, '')).atoms.map((a) => a[5]), [2, 0, 15, 3, 0, 0]);
});

test('an SDF file keeps all the molecules of a piece in one record, each with its formula', () => {
    const doc = ethanol();
    [[30, 'O'], [31, 'H'], [32, 'H']].forEach(([id, el]) => doc.addAtom(id, el, [0.4, 0, 0]));
    doc.setBond(30, 31, 1);
    doc.setBond(30, 32, 1);
    const text = moleculeSDF(doc, 'Mixture');
    const file = readV2000(text);
    assert.equal(file.comment, 'C2H6O.H2O');
    assert.equal(file.atoms.length, 12);
    assert.equal(file.bonds.length, 10);
    assert.equal(text.split('$$$$').length, 2);
});

test('an SDF file of the largest piece keeps its columns, and a piece without atoms has none', () => {
    const doc = molecule(Array.from({length: MAX_ATOMS}, (_, n) => [n + 1, 'I']), []);
    doc.addAtom(1, 'I', [-9, 9, -9]);
    assert.equal(readV2000(moleculeSDF(doc, 'x'.repeat(200))).atoms.length, MAX_ATOMS);
    assert.equal(moleculeSDF(doc, 'x'.repeat(200)).split('\n')[0].length, 80);
    assert.ok(moleculeSDF(doc, '').split('\n')[2].length <= 80);
    assert.equal(moleculeSDF(new PolyDoc(), 'Clay'), null);
});

test('a title cannot end the record early or start a second one', () => {
    ['$$$$', 'M  END', '\r\n$$$$\r\n'].forEach((title) => {
        assert.equal(readV2000(moleculeSDF(water(), title)).atoms.length, 3);
        assert.ok(!/^\$\$\$\$/.test(moleculeSDF(water(), title)));
    });
});
