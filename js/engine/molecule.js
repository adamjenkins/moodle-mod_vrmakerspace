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
 * The chemistry of the molecule builder: elements, valence, the Hill formula, the deterministic layout of a
 * molecule from its graph, the task match, the ChemJax notation and the printable solid.
 *
 * A molecule lives in the mesh layer's document (polymesh.js): `doc.atoms` maps an id to a frozen
 * [el, x, y, z] and `doc.bonds` maps edgeKey(lo, hi) to a frozen [order]. Every function here only reads
 * those two Maps, so it also accepts a plain {atoms, bonds} object. Positions are derived: each connected
 * component is laid out from its smallest atom id, which sits at its stored position, by a tree pass on
 * VSEPR templates and a fixed number of relaxation steps, so every client draws the same picture.
 *
 * Deterministic engine maths only: + − × ÷ and Math.sqrt/min/max/abs/floor/ceil/round, no trigonometry
 * (the template constants are square roots), Maps iterated in insertion order, ties broken by id.
 *
 * This module imports no sibling that imports polymesh.js, so polymesh.js can import it.
 * Dependency-free apart from its engine siblings: it runs in a module Web Worker and in Node (node --test).
 *
 * @module     mod_vrmakerspace/engine/molecule
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {R5} from './mathx.js';
import {meshManifold} from './tetmesh.js';

/** The elements of the tray. */
export const ELEMENTS = Object.freeze(['H', 'C', 'N', 'O', 'F', 'Cl', 'Br', 'I', 'S', 'P']);

/** Most atoms one piece can hold. */
export const MAX_ATOMS = 120;

/** Metres per ångström: model-kit size, C–C ≈ 6.2 cm. */
export const MOL_SCALE = 0.04;

/** Relaxation steps of the layout. */
export const LAYOUT_ITERATIONS = 120;

/** Thinnest stick of the print solid, in metres. */
export const PRINT_MIN_STICK = 0.0025;

/** A ball's radius in ball-and-stick, as a share of the van der Waals radius. */
export const BALL_SHARE = 0.25;

/** A stick's radius in metres (0.12 Å). */
export const STICK_RADIUS = 0.12 * MOL_SCALE;

/**
 * Per element: CPK colour, covalent radius (Å, single bond), van der Waals radius (Å), normal valences
 * (ascending), max valence and valence electrons.
 */
export const ELEMENT_DATA = Object.freeze({
    H: Object.freeze({color: 0xffffff, cov: 0.31, vdw: 1.2, valences: Object.freeze([1]), max: 1, ve: 1}),
    C: Object.freeze({color: 0x404040, cov: 0.76, vdw: 1.7, valences: Object.freeze([4]), max: 4, ve: 4}),
    N: Object.freeze({color: 0x3050f8, cov: 0.71, vdw: 1.55, valences: Object.freeze([3]), max: 3, ve: 5}),
    O: Object.freeze({color: 0xff0d0d, cov: 0.66, vdw: 1.52, valences: Object.freeze([2]), max: 2, ve: 6}),
    F: Object.freeze({color: 0x90e050, cov: 0.57, vdw: 1.47, valences: Object.freeze([1]), max: 1, ve: 7}),
    Cl: Object.freeze({color: 0x1ff01f, cov: 1.02, vdw: 1.75, valences: Object.freeze([1]), max: 1, ve: 7}),
    Br: Object.freeze({color: 0xa62929, cov: 1.2, vdw: 1.85, valences: Object.freeze([1]), max: 1, ve: 7}),
    I: Object.freeze({color: 0x940094, cov: 1.39, vdw: 1.98, valences: Object.freeze([1]), max: 1, ve: 7}),
    S: Object.freeze({color: 0xffff30, cov: 1.05, vdw: 1.8, valences: Object.freeze([2, 4, 6]), max: 6, ve: 6}),
    P: Object.freeze({color: 0xff8000, cov: 1.07, vdw: 1.8, valences: Object.freeze([3, 5]), max: 5, ve: 5}),
});

/** Elements whose one bond leaves no room for lone pairs in the template (they are ends). */
const MONOVALENT = Object.freeze(['H', 'F', 'Cl', 'Br', 'I']);

/** Bond length factor per order 1, 2, 3. */
const ORDER_FACTOR = Object.freeze([1, 0.87, 0.78]);

/** Bond length factor of a bond in an alternating (Kekulé) ring: between single and double. */
const AROMATIC_FACTOR = (1 + 0.87) / 2;

/** Thickness of a print stick per order 1, 2, 3. */
const ORDER_THICKNESS = Object.freeze([1, 1.4, 1.7]);

/** Atoms three or more bonds apart are pushed apart when closer than this (metres). */
const REPEL_DISTANCE = 1.5 * MOL_SCALE;

/** A layout is trapped when a bond is off by more than this share of its length … */
const TRAPPED_BOND = 0.12;

/** … or two atoms three or more bonds apart are closer than this share of REPEL_DISTANCE. */
const TRAPPED_NEAR = 0.93;

/** A trapped layout is tried again from this many shaken starts, with this many times the steps. */
const RETRIES = 10;
const RETRY_STEPS = 1;

/** pull()'s swing in the tries. */
const SWING = 0.85;

/** The steps and the swing in which the kept result settles. */
const SETTLE_STEPS = 1500;
const SETTLE_SWING = 0.95;

/** How far a start is shaken, at the most, along each axis (metres). */
const SHAKE = 1.2 * MOL_SCALE;

/** The most spring steps all the tries together may take: a big molecule gets fewer tries, never a slow page. */
const RETRY_BUDGET = 3e6;

/** Another start must be better by this much to be taken: near enough equal, the first stands. */
const BETTER = 0.9;

/** Bonds looked along, at the most, for the ring that two bonds of a flat atom share. */
const MAX_FLAT_RING = 7;

/** Share of the summed correction an atom moves per relaxation step. */
const STEP = 0.25;

/** Weight of a bond spring. */
const BOND_WEIGHT = 1;

/** Weight of an angle (1-3) spring. */
const ANGLE_WEIGHT = 0.5;

/** Weight of the push between atoms three or more bonds apart. */
const REPEL_WEIGHT = 0.5;

/** Weight of the push between neighbours of a centre with more than four directions. */
const CROWD_WEIGHT = 0.25;

/** sin 120° (and cos 30°). */
const SIN120 = Math.sqrt(3) / 2;

/** The tetrahedral cosine. */
const COS_TET = -1 / 3;

/** The tetrahedral sine, √8 / 3. */
const SIN_TET = Math.sqrt(8) / 3;

/** Rings up to this size have an angle of their own at a flat atom; a bigger one can bend. */
const MAX_TIGHT_RING = 6;

/** The cosine of the ideal angle per steric number 2, 3 and 4. */
const IDEAL_COS = Object.freeze([0, 0, -1, -0.5, COS_TET]);

/**
 * The directions of each steric number, as coefficients of (a, u, v): a the first direction, u and v
 * perpendicular to it and to each other. Index 0 is unused.
 */
const TEMPLATES = Object.freeze([
    null,
    [[1, 0, 0]],
    [[1, 0, 0], [-1, 0, 0]],
    [[1, 0, 0], [-0.5, SIN120, 0], [-0.5, -SIN120, 0]],
    [[1, 0, 0], [COS_TET, SIN_TET, 0], [COS_TET, -SIN_TET / 2, SIN_TET * SIN120], [COS_TET, -SIN_TET / 2, -SIN_TET * SIN120]],
    [[1, 0, 0], [0, 1, 0], [0, -0.5, SIN120], [0, -0.5, -SIN120], [-1, 0, 0]],
    [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, -1, 0], [0, 0, -1], [-1, 0, 0]],
]);

/** Smallest voxel of the print grid in metres (snapshot.MIN_VOXEL; not imported, to keep polymesh.js free of cycles). */
const MIN_VOXEL = 0.0005;

/** The print grid has a voxel of at least its extent divided by this. */
const GRID_SPAN = 240;

/**
 * About how many triangles a print solid should have. Marching tetrahedra makes about PRINT_TRIANGLES_PER_AREA
 * triangles per voxel² of surface, so the voxel is chosen from the parts' surface to come near this: ethanol at the
 * finest grid was 504,000 triangles (25 MB of STL), far more than a printer can show at 0.04 m per ångström.
 */
export const PRINT_TRIANGLES = 50000;

/** Triangles marching tetrahedra makes per voxel² of surface (measured on ethanol, water and benzene). */
const PRINT_TRIANGLES_PER_AREA = 6.7;

/** The voxel is never coarser than the thinnest stick's diameter divided by this, so a stick stays round. */
const PRINT_STICK_VOXELS = 4;

/** Most grid points per edge of the print grid. */
const MAX_GRID = 256;

/** Empty voxels round the print solid on every side. */
const GRID_MARGIN = 3;

/** The print grid's value far from every part (outside), in metres. */
const FAR = 1;

/** A length below this is no length (metres). */
const TINY = 1e-12;

/**
 * The key of the bond between two atoms, as polymesh.edgeKey makes it.
 *
 * @param {number} a An atom id.
 * @param {number} b The other atom id.
 * @returns {string} `${lo}_${hi}` with lo < hi.
 */
function bondKey(a, b) {
    return a < b ? `${a}_${b}` : `${b}_${a}`;
}

/**
 * The two atoms of a bond key.
 *
 * @param {string} key The key.
 * @returns {number[]} [lo, hi].
 */
function bondEnds(key) {
    const at = key.indexOf('_');
    return [Number(key.slice(0, at)), Number(key.slice(at + 1))];
}

/**
 * The length of a bond.
 *
 * @param {string} elA An element.
 * @param {string} elB The other element.
 * @param {number} order 1, 2 or 3.
 * @returns {number} (covA + covB) × [1, 0.87, 0.78][order − 1] × MOL_SCALE, in metres.
 */
export function bondLength(elA, elB, order) {
    return (ELEMENT_DATA[elA].cov + ELEMENT_DATA[elB].cov) * ORDER_FACTOR[order - 1] * MOL_SCALE;
}

/**
 * The valence an atom uses.
 *
 * @param {{bonds: Map<string, number[]>}} doc The document.
 * @param {number} id The atom id.
 * @returns {number} The sum of the orders of its bonds.
 */
export function usedValence(doc, id) {
    let used = 0;
    for (const [key, bond] of doc.bonds) {
        const ends = bondEnds(key);
        if (ends[0] === id || ends[1] === id) {
            used += bond[0];
        }
    }
    return used;
}

/**
 * The bonds an atom still needs to reach a normal valence.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @param {number} id The atom id.
 * @returns {number} The lowest normal valence at or above the used one, minus the used one; 0 when none fits
 *     or there is no such atom.
 */
export function freeValence(doc, id) {
    const atom = doc.atoms.get(id);
    if (!atom) {
        return 0;
    }
    const used = usedValence(doc, id);
    const valences = ELEMENT_DATA[atom[0]].valences;
    for (let n = 0; n < valences.length; n++) {
        if (valences[n] >= used) {
            return valences[n] - used;
        }
    }
    return 0;
}

/**
 * Whether an atom can take a bond of an order more.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @param {number} id The atom id.
 * @param {number} order The order of the new bond.
 * @returns {boolean} True when the atom exists and used + order ≤ max.
 */
export function canAdd(doc, id, order) {
    const atom = doc.atoms.get(id);
    return !!atom && usedValence(doc, id) + order <= ELEMENT_DATA[atom[0]].max;
}

/**
 * Compares two strings by code unit, the same everywhere (no locale).
 *
 * @param {string} a A string.
 * @param {string} b Another string.
 * @returns {number} −1, 0 or 1.
 */
function compareText(a, b) {
    return a < b ? -1 : (a > b ? 1 : 0);
}

/**
 * The Hill formula of element counts: C first and H second when there is carbon, then the rest in
 * alphabetical order; with no carbon, everything alphabetical. A count of 1 is not written.
 *
 * @param {Map<string, number>|Object<string, number>} counts Element → count; counts below 1 are left out.
 * @returns {string} For example 'C2H6O'; '' when nothing counts.
 */
export function hillFormula(counts) {
    const entries = counts instanceof Map ? Array.from(counts) : Object.keys(counts).map((el) => [el, counts[el]]);
    const have = new Map();
    entries.forEach(([el, count]) => {
        if (Number.isInteger(count) && count > 0) {
            have.set(el, (have.get(el) || 0) + count);
        }
    });
    const symbols = Array.from(have.keys()).sort(compareText);
    let order = symbols;
    if (have.has('C')) {
        order = ['C'].concat(have.has('H') ? ['H'] : [], symbols.filter((el) => el !== 'C' && el !== 'H'));
    }
    return order.map((el) => el + (have.get(el) > 1 ? String(have.get(el)) : '')).join('');
}

/**
 * Reads a molecular formula: element symbols of ELEMENTS, each followed by an optional count. White space
 * anywhere is ignored, and the same element twice adds up.
 *
 * Grammar (after removing white space): ( [A-Z][a-z]? [0-9]{0,3} )+, symbols case-sensitive and in ELEMENTS, no
 * count of 0 (a leading zero is read as decimal: C02 is C2), and at most MAX_ATOMS atoms in all. The PHP mirror is
 * classes/local/molecule.php parse_formula: keep the two in step.
 *
 * @param {*} text The formula, for example 'C2H6O' or 'C2 H5 OH'.
 * @returns {?Map<string, number>} Element → count in first-seen order, or null when malformed, empty, too
 *     large or naming an element not on the tray.
 */
export function parseFormula(text) {
    if (typeof text !== 'string') {
        return null;
    }
    const s = text.replace(/\s+/g, '');
    if (s === '' || !/^(?:[A-Z][a-z]?[0-9]*)+$/.test(s)) {
        return null;
    }
    const counts = new Map();
    let total = 0;
    const re = /([A-Z][a-z]?)([0-9]*)/g;
    let m = re.exec(s);
    while (m !== null) {
        if (ELEMENTS.indexOf(m[1]) === -1 || m[2].length > 3) {
            return null;
        }
        const count = m[2] === '' ? 1 : Number(m[2]);
        total += count;
        if (count < 1 || total > MAX_ATOMS) {
            return null;
        }
        counts.set(m[1], (counts.get(m[1]) || 0) + count);
        m = re.exec(s);
    }
    return counts;
}

/**
 * The bond graph of a document, with ring and alternating-ring marks.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @returns {{ids: number[], el: string[], index: Map<number, number>, adj: Array<Array<{to: number, bond: object}>>,
 *     bonds: Array<{a: number, b: number, order: number, ring: boolean, aromatic: boolean}>, used: number[]}} Atoms by
 *     index in document order; each neighbour list in ascending id order.
 */
function buildGraph(doc) {
    const ids = [];
    const el = [];
    const index = new Map();
    for (const [id, atom] of doc.atoms) {
        index.set(id, ids.length);
        ids.push(id);
        el.push(atom[0]);
    }
    const adj = ids.map(() => []);
    const bonds = [];
    for (const [key, value] of doc.bonds) {
        const ends = bondEnds(key);
        const a = index.get(ends[0]);
        const b = index.get(ends[1]);
        if (a === undefined || b === undefined) {
            continue;
        }
        const bond = {a, b, order: value[0], ring: false, aromatic: false};
        bonds.push(bond);
        adj[a].push({to: b, bond});
        adj[b].push({to: a, bond});
    }
    adj.forEach((list) => list.sort((p, q) => ids[p.to] - ids[q.to]));
    const used = adj.map((list) => list.reduce((sum, e) => sum + e.bond.order, 0));
    const graph = {ids, el, index, adj, bonds, used};
    markRings(graph);
    return graph;
}

/**
 * The shortest path between the two atoms of a bond that does not use the bond itself.
 *
 * @param {object} g The graph.
 * @param {object} skip The bond.
 * @returns {?object[]} The bonds of the path from skip.a to skip.b, or null when the bond is in no ring.
 */
function pathAround(g, skip) {
    const via = new Map();
    via.set(skip.a, null);
    const queue = [skip.a];
    for (let head = 0; head < queue.length; head++) {
        const i = queue[head];
        if (i === skip.b) {
            const path = [];
            let at = i;
            while (via.get(at)) {
                const bond = via.get(at);
                path.push(bond);
                at = bond.a === at ? bond.b : bond.a;
            }
            return path.reverse();
        }
        for (const e of g.adj[i]) {
            if (e.bond !== skip && !via.has(e.to)) {
                via.set(e.to, e.bond);
                queue.push(e.to);
            }
        }
    }
    return null;
}

/**
 * Marks the bonds that lie in a ring, and those whose smallest ring alternates single and double bonds all
 * round (a Kekulé ring such as benzene's): those are drawn at one length, between single and double.
 *
 * @param {object} g The graph.
 * @returns {void}
 */
function markRings(g) {
    g.bonds.forEach((bond) => {
        const path = pathAround(g, bond);
        if (!path) {
            return;
        }
        bond.ring = true;
        const cycle = path.concat([bond]);
        let alternating = cycle.length % 2 === 0;
        for (let n = 0; n < cycle.length && alternating; n++) {
            const here = cycle[n].order;
            const next = cycle[(n + 1) % cycle.length].order;
            alternating = (here === 1 && next === 2) || (here === 2 && next === 1);
        }
        bond.aromatic = alternating;
    });
}

/**
 * The drawn length of a bond of the graph.
 *
 * @param {object} g The graph.
 * @param {object} bond The bond.
 * @returns {number} Metres.
 */
function lengthOf(g, bond) {
    if (bond.aromatic) {
        return (ELEMENT_DATA[g.el[bond.a]].cov + ELEMENT_DATA[g.el[bond.b]].cov) * AROMATIC_FACTOR * MOL_SCALE;
    }
    return bondLength(g.el[bond.a], g.el[bond.b], bond.order);
}

/**
 * The places round an atom: its neighbours, the bonds it still has free (each will take a hydrogen or another atom, so the
 * skeleton has the shape it keeps when they come) and its lone pairs. A monovalent atom with its one bond, and anything over
 * 4, count only the neighbours.
 *
 * A nitrogen with single bonds only, beside a carbon or nitrogen with a double or triple bond, shares its lone pair with
 * that bond: it lies flat, as in an amide, in pyrrole and in caffeine.
 *
 * @param {object} g The graph.
 * @param {number} i The atom's index.
 * @returns {number} 0..6.
 */
function stericNumber(g, i) {
    const nb = g.adj[i].length;
    const data = ELEMENT_DATA[g.el[i]];
    if (nb === 1 && MONOVALENT.indexOf(g.el[i]) !== -1) {
        return 1;
    }
    const valence = data.valences.find((v) => v >= g.used[i]);
    const free = nb && valence !== undefined ? valence - g.used[i] : 0;
    const lone = Math.max(0, Math.floor((data.ve - g.used[i] - free) / 2));
    const sn = nb + free + lone;
    if (sn > 4) {
        return Math.min(nb, 6);
    }
    return sn === 4 && g.el[i] === 'N' && g.adj[i].some((e) => sharesPi(g, e.to)) ? 3 : sn;
}

/**
 * Whether an atom is a carbon or nitrogen with a double or triple bond.
 *
 * @param {object} g The graph.
 * @param {number} i The atom's index.
 * @returns {boolean}
 */
function sharesPi(g, i) {
    return (g.el[i] === 'C' || g.el[i] === 'N') && g.adj[i].some((e) => e.bond.order > 1);
}

/**
 * The unit part of a vector perpendicular to a unit axis.
 *
 * @param {number[]} t The vector.
 * @param {number[]} a The unit axis.
 * @returns {?number[]} The unit vector, or null when t is (nearly) along a.
 */
function perpUnit(t, a) {
    const k = t[0] * a[0] + t[1] * a[1] + t[2] * a[2];
    const w0 = t[0] - k * a[0];
    const w1 = t[1] - k * a[1];
    const w2 = t[2] - k * a[2];
    const tl = Math.sqrt(t[0] * t[0] + t[1] * t[1] + t[2] * t[2]);
    const wl = Math.sqrt(w0 * w0 + w1 * w1 + w2 * w2);
    if (!(wl > 1e-6 * tl) || wl < TINY) {
        return null;
    }
    return [w0 / wl, w1 / wl, w2 / wl];
}

/**
 * How many bonds lead from one atom to another without passing some atoms.
 *
 * @param {object} g The graph.
 * @param {number} from The one.
 * @param {number} to The other.
 * @param {number[]} avoid Atoms not to pass.
 * @param {number} most Look no further than this.
 * @returns {number} Infinity when there is no way that short.
 */
function stepsBetween(g, from, to, avoid, most) {
    let edge = [from];
    const seen = new Set(avoid.concat([from]));
    for (let steps = 1; steps <= most; steps++) {
        const next = [];
        for (const i of edge) {
            for (const e of g.adj[i]) {
                if (e.to === to) {
                    return steps;
                }
                if (!seen.has(e.to)) {
                    seen.add(e.to);
                    next.push(e.to);
                }
            }
        }
        edge = next;
    }
    return Infinity;
}

/**
 * The atom whose side decides how an atom's template is turned about its bond to its parent. For a ring
 * bond it is a ring neighbour of the parent, and the first child goes on its side (syn), so a ring curls
 * shut; otherwise the first child goes opposite it (anti), so a chain zigzags.
 *
 * @param {object} g The graph.
 * @param {Map<number, number>} parent Atom → parent (−1 for the root).
 * @param {Uint8Array} placed Which atoms have a position.
 * @param {number} p The parent.
 * @param {number} i The atom.
 * @param {boolean} ring Whether the bond p–i lies in a ring.
 * @param {boolean} flat Whether both atoms are flat: then the ring neighbour is the one in the smallest ring with them.
 * @returns {number} The atom's index, or −1.
 */
function referenceAtom(g, parent, placed, p, i, ring, flat) {
    const candidates = [];
    const up = parent.get(p);
    if (up >= 0) {
        const e = g.adj[p].find((n) => n.to === up);
        candidates.push(e);
    }
    g.adj[p].forEach((e) => {
        if (e.to !== i && e.to !== up && placed[e.to]) {
            candidates.push(e);
        }
    });
    if (!candidates.length) {
        return -1;
    }
    if (ring) {
        const inring = candidates.filter((e) => e.bond.ring);
        if (inring.length) {
            const far = inring.map((e) => (flat ? stepsBetween(g, e.to, i, [p], MAX_FLAT_RING) : 0));
            return inring[far.indexOf(Math.min(...far))].to;
        }
    }
    return candidates[0].to;
}

/**
 * The second axis u of an atom's template frame, perpendicular to the first axis a.
 *
 * @param {object} g The graph.
 * @param {Float64Array[]} pos [x, y, z] arrays.
 * @param {Map<number, number>} parent Atom → parent (−1 for the root).
 * @param {Map<number, number[]>} frames Atom → its u, for those done.
 * @param {Uint8Array} placed Which atoms have a position.
 * @param {number} i The atom.
 * @param {number[]} a Its first axis.
 * @param {Int32Array} sn Steric numbers.
 * @returns {{u: number[], ref: number}} The unit vector u, and the ring neighbour of the parent on whose side it points, or -1.
 */
function frameOf(g, pos, parent, frames, placed, i, a, sn) {
    const [x, y, z] = pos;
    const p = parent.get(i);
    let ref = -1;
    const tries = [];
    if (p >= 0) {
        const bond = g.adj[i].find((e) => e.to === p).bond;
        const r = referenceAtom(g, parent, placed, p, i, bond.ring, sn[p] === 3 && sn[i] === 3);
        if (r >= 0) {
            ref = bond.ring ? r : -1;
            const s = bond.ring ? 1 : -1;
            tries.push([s * (x[r] - x[p]), s * (y[r] - y[p]), s * (z[r] - z[p])]);
        }
        tries.push(frames.get(p));
    }
    tries.push([0, 1, 0], [0, 0, 1]);
    for (const t of tries) {
        const u = t ? perpUnit(t, a) : null;
        if (u) {
            return {u, ref};
        }
    }
    return {u: [0, 0, 1], ref: -1};
}

/**
 * The tree pass: lays a component out from its root by breadth-first search, each atom's neighbours on the
 * directions of its template, one direction pointing back at its parent. Ring neighbours take the first
 * directions; a neighbour already placed (a ring closing) keeps its place but uses up its direction.
 *
 * @param {object} g The graph.
 * @param {{atoms: Map<number, Array>}} doc The document, for the root's stored position.
 * @param {number} root The root's index.
 * @param {Float64Array[]} pos [x, y, z] arrays, written.
 * @param {Uint8Array} placed Which atoms have a position, written.
 * @param {Int32Array} sn Steric numbers.
 * @returns {number[]} The component's atoms in search order, root first.
 */
function placeTree(g, doc, root, pos, placed, sn) {
    const [x, y, z] = pos;
    const stored = doc.atoms.get(g.ids[root]);
    x[root] = stored[1];
    y[root] = stored[2];
    z[root] = stored[3];
    placed[root] = 1;
    const parent = new Map([[root, -1]]);
    const frames = new Map();
    const members = [root];
    for (let head = 0; head < members.length; head++) {
        const i = members[head];
        const p = parent.get(i);
        let a = [1, 0, 0];
        if (p >= 0) {
            const dx = x[p] - x[i];
            const dy = y[p] - y[i];
            const dz = z[p] - z[i];
            const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
            a = l > TINY ? [dx / l, dy / l, dz / l] : [-1, 0, 0];
        }
        const {u, ref} = frameOf(g, pos, parent, frames, placed, i, a, sn);
        frames.set(i, u);
        const v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
        const dirs = TEMPLATES[Math.max(1, Math.min(6, sn[i]))];
        const others = g.adj[i].filter((e) => e.to !== p);
        const inring = others.filter((e) => e.bond.ring);
        if (ref >= 0 && sn[i] === 3 && inring.length > 1) {
            // Where two rings meet, the first direction goes on round the ring that led here.
            const far = new Map(inring.map((e) => [e, stepsBetween(g, e.to, ref, [i, p], MAX_FLAT_RING)]));
            inring.sort((one, two) => (far.get(one) === far.get(two) ? 0 : far.get(one) - far.get(two)));
        }
        const order = inring.concat(others.filter((e) => !e.bond.ring));
        let slot = p >= 0 ? 1 : 0;
        for (const e of order) {
            const d = slot < dirs.length ? dirs[slot] : [-1, 0, 0];
            slot++;
            if (placed[e.to]) {
                continue;
            }
            const l = lengthOf(g, e.bond);
            x[e.to] = x[i] + l * (d[0] * a[0] + d[1] * u[0] + d[2] * v[0]);
            y[e.to] = y[i] + l * (d[0] * a[1] + d[1] * u[1] + d[2] * v[1]);
            z[e.to] = z[i] + l * (d[0] * a[2] + d[1] * u[2] + d[2] * v[2]);
            placed[e.to] = 1;
            parent.set(e.to, i);
            members.push(e.to);
        }
    }
    return members;
}

/**
 * The cosines of the angles at a flat atom (three places), pair by pair of its neighbours as springsOf() goes through them: in a
 * ring of three to five atoms the angle the ring needs, outside it what is left of the full turn, else 120 degrees. Asked for 120
 * degrees everywhere, a flat ring of five would buckle.
 *
 * @param {object} g The graph.
 * @param {number} c The atom.
 * @returns {number[]}
 */
function flatCosines(g, c) {
    const list = g.adj[c];
    const angles = [];
    for (let p = 0; p < list.length; p++) {
        for (let q = p + 1; q < list.length; q++) {
            const size = stepsBetween(g, list[p].to, list[q].to, [c], MAX_TIGHT_RING - 2) + 2;
            angles.push(size <= MAX_TIGHT_RING ? Math.PI * (1 - 2 / size) : 0);
        }
    }
    const inside = angles.filter((a) => a > 0);
    const rest = list.length === 3 && inside.length && inside.length < 3
        ? (2 * Math.PI - inside.reduce((sum, a) => sum + a, 0)) / (3 - inside.length) : 2 * Math.PI / 3;
    return angles.map((a) => Math.cos(a || rest));
}

/**
 * The springs of a component's relaxation: bonds, 1-3 pairs and the push between atoms three or more bonds
 * apart.
 *
 * @param {object} g The graph.
 * @param {number[]} members The component's atoms.
 * @param {Int32Array} sn Steric numbers.
 * @returns {Array<Array<number|boolean>>} [i, j, target length, weight, push only].
 */
function springsOf(g, members, sn) {
    const springs = [];
    members.forEach((i) => g.adj[i].forEach((e) => {
        if (i < e.to) {
            springs.push([i, e.to, lengthOf(g, e.bond), BOND_WEIGHT, false]);
        }
    }));
    members.forEach((c) => {
        const list = g.adj[c];
        const s = sn[c];
        const flat = s === 3 ? flatCosines(g, c) : null;
        let pair = 0;
        for (let p = 0; p < list.length; p++) {
            for (let q = p + 1; q < list.length; q++) {
                const la = lengthOf(g, list[p].bond);
                const lb = lengthOf(g, list[q].bond);
                if (s >= 2 && s <= 4) {
                    const cosine = flat ? flat[pair++] : IDEAL_COS[s];
                    const d = Math.sqrt(Math.max(0, la * la + lb * lb - 2 * la * lb * cosine));
                    springs.push([list[p].to, list[q].to, d, ANGLE_WEIGHT, false]);
                } else if (s > 4) {
                    springs.push([list[p].to, list[q].to, Math.sqrt(la * la + lb * lb), CROWD_WEIGHT, true]);
                }
            }
        }
    });
    const near = members.map((i) => {
        const set = new Set([i]);
        g.adj[i].forEach((e) => {
            set.add(e.to);
            g.adj[e.to].forEach((f) => set.add(f.to));
        });
        return set;
    });
    for (let m = 0; m < members.length; m++) {
        for (let k = m + 1; k < members.length; k++) {
            if (!near[m].has(members[k])) {
                springs.push([members[m], members[k], REPEL_DISTANCE, REPEL_WEIGHT, true]);
            }
        }
    }
    return springs;
}

/**
 * Lets a component's springs pull for some steps, the root pinned.
 *
 * @param {number} n How many atoms the graph has.
 * @param {number[]} members The component's atoms, root first.
 * @param {Float64Array[]} pos [x, y, z] arrays, updated.
 * @param {Array<Array<number|boolean>>} springs springsOf().
 * @param {number} steps How many.
 * @param {number} [swing] The share of its last move an atom goes on with: soft shapes settle many times sooner.
 * @returns {void}
 */
function pull(n, members, pos, springs, steps, swing = 0) {
    const [x, y, z] = pos;
    const gone = pos.map(() => new Float64Array(n));
    const cx = new Float64Array(n);
    const cy = new Float64Array(n);
    const cz = new Float64Array(n);
    for (let it = 0; it < steps; it++) {
        members.forEach((m) => {
            cx[m] = 0;
            cy[m] = 0;
            cz[m] = 0;
        });
        for (const s of springs) {
            const i = s[0];
            const j = s[1];
            let dx = x[j] - x[i];
            let dy = y[j] - y[i];
            let dz = z[j] - z[i];
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (s[4] && d >= s[2]) {
                continue;
            }
            if (d > TINY) {
                dx /= d;
                dy /= d;
                dz /= d;
            } else {
                dx = 1;
                dy = 0;
                dz = 0;
            }
            const f = s[3] * 0.5 * (d - s[2]);
            cx[i] += f * dx;
            cy[i] += f * dy;
            cz[i] += f * dz;
            cx[j] -= f * dx;
            cy[j] -= f * dy;
            cz[j] -= f * dz;
        }
        for (let k = 1; k < members.length; k++) {
            const m = members[k];
            gone[0][m] = STEP * cx[m] + swing * gone[0][m];
            gone[1][m] = STEP * cy[m] + swing * gone[1][m];
            gone[2][m] = STEP * cz[m] + swing * gone[2][m];
            x[m] += gone[0][m];
            y[m] += gone[1][m];
            z[m] += gone[2][m];
        }
    }
}

/**
 * How a component's springs stand.
 *
 * @param {Float64Array[]} pos [x, y, z] arrays.
 * @param {Array<Array<number|boolean>>} springs springsOf().
 * @returns {{strain: number, trapped: boolean}} The energy left in them, and whether a bond or two atoms are plainly wrong.
 */
function standing(pos, springs) {
    const [x, y, z] = pos;
    let strain = 0;
    let trapped = false;
    springs.forEach(([i, j, target, weight, push]) => {
        const off = Math.sqrt((x[j] - x[i]) ** 2 + (y[j] - y[i]) ** 2 + (z[j] - z[i]) ** 2) - target;
        if (push && off >= 0) {
            return;
        }
        strain += weight * off * off;
        trapped = trapped || (weight === BOND_WEIGHT && Math.abs(off) > TRAPPED_BOND * target)
            || (push && target === REPEL_DISTANCE && target + off < TRAPPED_NEAR * target);
    });
    return {strain, trapped};
}

/**
 * The relax pass: LAYOUT_ITERATIONS steps of springs over the whole component, the root pinned. It closes
 * rings and eases strain.
 *
 * Rings joined to rings can end trapped: in a flat molecule an atom that began on the wrong side cannot pass the others.
 * Then the start is shaken in space, the same way on every computer, and the least strained of the results is kept.
 *
 * @param {object} g The graph.
 * @param {number[]} members The component's atoms, root first.
 * @param {Float64Array[]} pos [x, y, z] arrays, updated.
 * @param {Int32Array} sn Steric numbers.
 * @returns {void}
 */
function relax(g, members, pos, sn) {
    if (members.length < 2) {
        return;
    }
    const n = g.ids.length;
    const springs = springsOf(g, members, sn);
    pull(n, members, pos, springs, LAYOUT_ITERATIONS);
    let best = standing(pos, springs);
    if (!best.trapped) {
        return;
    }
    const steps = LAYOUT_ITERATIONS * RETRY_STEPS;
    const tries = Math.min(RETRIES, Math.floor(RETRY_BUDGET / (springs.length * steps)));
    const first = pos.map((axis) => Float64Array.from(axis));
    // A plain generator of whole numbers (Park and Miller): no Math.random, the layout must be the same everywhere.
    let seed = 1;
    const shaken = () => {
        seed = seed * 48271 % 2147483647;
        return (seed / 2147483647 * 2 - 1) * SHAKE;
    };
    for (let k = 0; k < tries; k++) {
        const again = first.map((axis) => Float64Array.from(axis));
        members.slice(1).forEach((m) => again.forEach((axis) => {
            axis[m] += shaken();
        }));
        pull(n, members, again, springs, steps, SWING);
        const now = standing(again, springs);
        if (now.strain < best.strain * BETTER) {
            best = now;
            again.forEach((axis, a) => pos[a].set(axis));
        }
    }
    // What was kept settles: a long flat molecule loses its last gentle bow slowly.
    pull(n, members, pos, springs, Math.min(SETTLE_STEPS, Math.floor(RETRY_BUDGET / springs.length)), SETTLE_SWING);
}

/**
 * Lays out every component of a graph.
 *
 * @param {object} g The graph.
 * @param {{atoms: Map<number, Array>}} doc The document.
 * @returns {Float64Array[]} [x, y, z] by atom index, unrounded.
 */
function layoutGraph(g, doc) {
    const n = g.ids.length;
    const pos = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    const placed = new Uint8Array(n);
    const sn = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        sn[i] = stericNumber(g, i);
    }
    const byId = g.ids.map((id, i) => i).sort((p, q) => g.ids[p] - g.ids[q]);
    for (const root of byId) {
        if (!placed[root]) {
            relax(g, placeTree(g, doc, root, pos, placed, sn), pos, sn);
        }
    }
    return pos;
}

/**
 * The positions of every atom, derived from the graph: each component's smallest id at its stored position,
 * the rest by the tree pass and the relax pass. The same document gives the same numbers on every client.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @returns {Map<number, number[]>} Atom id → [x, y, z] in piece-local metres, rounded R5, in atom Map order.
 */
export function layoutMolecule(doc) {
    const g = buildGraph(doc);
    const [x, y, z] = layoutGraph(g, doc);
    const out = new Map();
    g.ids.forEach((id, i) => out.set(id, [R5(x[i]), R5(y[i]), R5(z[i])]));
    return out;
}

/**
 * The connected components: the separate molecules.
 *
 * @param {object} g The graph.
 * @returns {number[][]} The atoms' places in the graph, one list a molecule; [] with no atoms.
 */
function componentsOf(g) {
    const seen = new Uint8Array(g.ids.length);
    const found = [];
    for (let s = 0; s < g.ids.length; s++) {
        if (seen[s]) {
            continue;
        }
        seen[s] = 1;
        const queue = [s];
        for (let head = 0; head < queue.length; head++) {
            g.adj[queue[head]].forEach((e) => {
                if (!seen[e.to]) {
                    seen[e.to] = 1;
                    queue.push(e.to);
                }
            });
        }
        found.push(queue);
    }
    return found;
}

/**
 * A formula as a ChemJax label: counts as subscripts.
 *
 * @param {string} formula For example 'H2O'.
 * @returns {string} For example 'H_2O'.
 */
function formulaLabel(formula) {
    return formula.replace(/([0-9]+)/g, '_$1');
}

/**
 * The element counts of a graph, in atom order.
 *
 * @param {object} g The graph.
 * @returns {Map<string, number>} Element → count.
 */
function countsOf(g) {
    const counts = new Map();
    g.el.forEach((el) => counts.set(el, (counts.get(el) || 0) + 1));
    return counts;
}

/**
 * The heavy atom farthest from another along heavy-atom bonds; ties go to the first found, neighbours in
 * ascending id order.
 *
 * @param {object} g The graph.
 * @param {number} from The start.
 * @returns {number} The farthest atom.
 */
function farthestHeavy(g, from) {
    const seen = new Set([from]);
    const queue = [from];
    let last = from;
    for (let head = 0; head < queue.length; head++) {
        const i = queue[head];
        last = i;
        g.adj[i].forEach((e) => {
            if (g.el[e.to] !== 'H' && !seen.has(e.to)) {
                seen.add(e.to);
                queue.push(e.to);
            }
        });
    }
    return last;
}

/**
 * The number of heavy atoms on the longest heavy path down from an atom, away from another.
 *
 * @param {object} g The graph.
 * @param {number} i The atom.
 * @param {number} from The atom it is reached from, or −1.
 * @returns {number} At least 1.
 */
function heavyDepth(g, i, from) {
    let best = 0;
    g.adj[i].forEach((e) => {
        if (e.to !== from && g.el[e.to] !== 'H') {
            best = Math.max(best, heavyDepth(g, e.to, i));
        }
    });
    return best + 1;
}

/**
 * A heavy atom's ChemJax label with its hydrogens: CH_3, OH, NH_2.
 *
 * @param {object} g The graph.
 * @param {number} i The atom.
 * @returns {string} The label.
 */
function atomLabel(g, i) {
    let h = 0;
    g.adj[i].forEach((e) => {
        if (g.el[e.to] === 'H') {
            h++;
        }
    });
    return g.el[i] + (h ? 'H' + (h > 1 ? '_' + h : '') : '');
}

/**
 * The ChemJax bond of an order.
 *
 * @param {number} order 1, 2 or 3.
 * @returns {string} '-', '=' or '#'.
 */
function bondText(order) {
    return order === 3 ? '#' : (order === 2 ? '=' : '-');
}

/**
 * The ChemJax text of the heavy chain from an atom: its label, its side branches, then the main chain
 * (the deepest branch) written on.
 *
 * @param {object} g The graph.
 * @param {number} i The atom.
 * @param {number} from The atom it is reached from, or −1.
 * @param {{up: boolean}} state Which way the next side branch goes; flipped by each.
 * @returns {string} The text.
 */
function chainText(g, i, from, state) {
    let text = atomLabel(g, i);
    const kids = g.adj[i].filter((e) => e.to !== from && g.el[e.to] !== 'H');
    if (!kids.length) {
        return text;
    }
    let main = kids[0];
    let deepest = heavyDepth(g, main.to, i);
    for (let k = 1; k < kids.length; k++) {
        const d = heavyDepth(g, kids[k].to, i);
        if (d > deepest) {
            deepest = d;
            main = kids[k];
        }
    }
    kids.forEach((e) => {
        if (e === main) {
            return;
        }
        const angle = state.up ? '[2]' : '[6]';
        state.up = !state.up;
        text += ' (' + bondText(e.bond.order) + angle + chainText(g, e.to, i, state) + ')';
    });
    return text + ' ' + bondText(main.bond.order) + chainText(g, main.to, i, state);
}

/**
 * The ChemJax notation of a graph.
 *
 * @param {object} g The graph.
 * @returns {?string} The notation, or null.
 */
function notationOf(g) {
    const n = g.ids.length;
    if (!n || g.bonds.length !== n - 1 || componentsOf(g).length !== 1) {
        return null;
    }
    const heavy = [];
    for (let i = 0; i < n; i++) {
        if (g.el[i] !== 'H') {
            heavy.push(i);
        }
    }
    if (!heavy.length) {
        return g.el.join('-');
    }
    if (heavy.length === 1) {
        return formulaLabel(hillFormula(countsOf(g)));
    }
    const first = heavy.reduce((best, i) => (g.ids[i] < g.ids[best] ? i : best), heavy[0]);
    const endA = farthestHeavy(g, first);
    const endB = farthestHeavy(g, endA);
    let start = g.ids[endA] < g.ids[endB] ? endA : endB;
    if (g.el[endA] === 'C' && g.el[endB] !== 'C') {
        start = endA;
    } else if (g.el[endB] === 'C' && g.el[endA] !== 'C') {
        start = endB;
    }
    return chainText(g, start, -1, {up: true});
}

/**
 * The ChemJax condensed notation of a molecule, for one acyclic component: the main chain is the longest
 * heavy-atom path, written from its end (a carbon end when only one end is carbon, else the end with the
 * smaller id), each heavy atom with its hydrogens in its label (CH_3, OH, NH_2), bonds '-', '=' or '#', side
 * branches as (-[2]…) and (-[6]…) in turn. One heavy atom with only hydrogens is its formula label (H_2O).
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @returns {?string} For example 'CH_3 -CH_2 -OH'; null with no atoms, several components or a ring.
 */
export function cjxNotation(doc) {
    return notationOf(buildGraph(doc));
}

/**
 * The render and task summary of the molecule, posted with every polymesh message.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @returns {{atoms: Array<Array>, bonds: number[][], formula: string, complete: boolean, components: number,
 *     free: number, notation: ?string}} atoms [id, el, x, y, z] at their laid-out positions in atom Map order;
 *     bonds [lo, hi, order] in bond Map order; the Hill formula of every atom ('' with none); complete when
 *     there is an atom and every atom's used valence is one of its normal valences; the number of separate
 *     molecules; the number of atoms with free valence; the ChemJax notation or null.
 */
export function moleculeData(doc) {
    const g = buildGraph(doc);
    const [x, y, z] = layoutGraph(g, doc);
    const atoms = g.ids.map((id, i) => [id, g.el[i], R5(x[i]), R5(y[i]), R5(z[i])]);
    const bonds = [];
    for (const [key, value] of doc.bonds) {
        const ends = bondEnds(key);
        if (g.index.has(ends[0]) && g.index.has(ends[1])) {
            bonds.push([ends[0], ends[1], value[0]]);
        }
    }
    let complete = g.ids.length > 0;
    let free = 0;
    g.ids.forEach((id, i) => {
        const valences = ELEMENT_DATA[g.el[i]].valences;
        if (valences.indexOf(g.used[i]) === -1) {
            complete = false;
        }
        const fit = valences.find((v) => v >= g.used[i]);
        if (fit !== undefined && fit > g.used[i]) {
            free++;
        }
    });
    return {
        atoms,
        bonds,
        formula: g.ids.length ? hillFormula(countsOf(g)) : '',
        complete,
        components: componentsOf(g).length,
        free,
        notation: notationOf(g),
    };
}

/**
 * The molecule as an SDF file (V2000), which chemistry programs read: the atoms and bonds in ångström as they are
 * drawn, moved so that their middle is at 0. All the molecules of a piece are one record.
 *
 * An atom with open bonds gets its valence written: without it, a program would fill the open bonds with hydrogens
 * that nobody has built. There are no charges, as the builder has none.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @param {string} name What the file's first line says, such as the piece's name.
 * @returns {?string} The file, or null with no atoms.
 */
export function moleculeSDF(doc, name) {
    const g = buildGraph(doc);
    const count = g.ids.length;
    if (!count) {
        return null;
    }
    const cell = (value, width) => String(value).padStart(width);
    const at = layoutGraph(g, doc).map((axis) => {
        const middle = axis.reduce((sum, v) => sum + v, 0) / count;
        return Array.from(axis, (v) => cell((Math.round((v - middle) / MOL_SCALE * 10000) / 10000 + 0).toFixed(4), 10));
    });
    // A line of 80 at most; the end mark of a record may not stand at the start of a title.
    const title = Array.from(String(name || '').replace(/\s+/g, ' ').trim().replace(/^\$+/, '')).slice(0, 80).join('');
    const formulas = componentsOf(g).map((part) => hillFormula(countsOf({el: part.map((i) => g.el[i])}))).join('.');
    const atoms = g.ids.map((id, i) => {
        const valence = freeValence(doc, id) > 0 ? (g.used[i] || 15) : 0;
        return at.map((axis) => axis[i]).join('') + ' ' + g.el[i].padEnd(3) + ' 0' + '  0'.repeat(4) + cell(valence, 3)
            + '  0'.repeat(6);
    });
    const bonds = [];
    for (const [key, value] of doc.bonds) {
        const ends = bondEnds(key);
        if (g.index.has(ends[0]) && g.index.has(ends[1])) {
            bonds.push(cell(g.index.get(ends[0]) + 1, 3) + cell(g.index.get(ends[1]) + 1, 3) + cell(value[0], 3) + '  0'.repeat(4));
        }
    }
    return [
        title,
        // Two for the user's initials, eight for the program, ten for the date, then the dimensions.
        '  VRMakers' + ' '.repeat(10) + '3D',
        formulas.length <= 80 ? formulas : hillFormula(countsOf(g)),
        cell(count, 3) + cell(bonds.length, 3) + '  0'.repeat(8) + '999 V2000',
    ].concat(atoms, bonds, ['M  END', '$$$$', '']).join('\n');
}

/**
 * Whether a molecule is the one a task asks for: one component, every valence filled, and the same Hill
 * formula as the target, so every isomer counts.
 *
 * @param {?{formula: string, complete: boolean, components: number}} data The molecule data (moleculeData).
 * @param {*} target The target formula as the teacher wrote it.
 * @returns {{target: ?string, match: boolean}} The target in Hill order (null when it is not a valid formula)
 *     and whether it matches.
 */
export function matchesTarget(data, target) {
    const counts = parseFormula(target);
    const hill = counts ? hillFormula(counts) : null;
    const match = !!(hill && data && data.components === 1 && data.complete === true && data.formula === hill);
    return {target: hill, match};
}

/**
 * Writes the union of a ball into a distance grid.
 *
 * @param {object} grid {nx, ny, nz, voxel, data, ox, oy, oz}: ox oy oz the position of grid point 0.
 * @param {number[]} c The centre.
 * @param {number} r The radius.
 * @returns {void}
 */
function fillBall(grid, c, r) {
    const {nx, ny, nz, voxel, data, ox, oy, oz} = grid;
    const reach = r + 2 * voxel;
    const i0 = Math.max(0, Math.floor((c[0] - reach - ox) / voxel));
    const i1 = Math.min(nx - 1, Math.ceil((c[0] + reach - ox) / voxel));
    const j0 = Math.max(0, Math.floor((c[1] - reach - oy) / voxel));
    const j1 = Math.min(ny - 1, Math.ceil((c[1] + reach - oy) / voxel));
    const k0 = Math.max(0, Math.floor((c[2] - reach - oz) / voxel));
    const k1 = Math.min(nz - 1, Math.ceil((c[2] + reach - oz) / voxel));
    for (let k = k0; k <= k1; k++) {
        const dz = oz + k * voxel - c[2];
        for (let j = j0; j <= j1; j++) {
            const dy = oy + j * voxel - c[1];
            const row = (k * ny + j) * nx;
            for (let i = i0; i <= i1; i++) {
                const dx = ox + i * voxel - c[0];
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
                if (d < data[row + i]) {
                    data[row + i] = d;
                }
            }
        }
    }
}

/**
 * Writes the union of a capsule (a stick with round ends) into a distance grid.
 *
 * @param {object} grid {nx, ny, nz, voxel, data, ox, oy, oz}.
 * @param {number[]} a One end.
 * @param {number[]} b The other end.
 * @param {number} r The radius.
 * @returns {void}
 */
function fillCapsule(grid, a, b, r) {
    const {nx, ny, nz, voxel, data, ox, oy, oz} = grid;
    const reach = r + 2 * voxel;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const ez = b[2] - a[2];
    const ee = ex * ex + ey * ey + ez * ez;
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - ox) / voxel));
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0]) + reach - ox) / voxel));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - oy) / voxel));
    const j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], b[1]) + reach - oy) / voxel));
    const k0 = Math.max(0, Math.floor((Math.min(a[2], b[2]) - reach - oz) / voxel));
    const k1 = Math.min(nz - 1, Math.ceil((Math.max(a[2], b[2]) + reach - oz) / voxel));
    for (let k = k0; k <= k1; k++) {
        const qz = oz + k * voxel - a[2];
        for (let j = j0; j <= j1; j++) {
            const qy = oy + j * voxel - a[1];
            const row = (k * ny + j) * nx;
            for (let i = i0; i <= i1; i++) {
                const qx = ox + i * voxel - a[0];
                let t = ee > TINY ? (qx * ex + qy * ey + qz * ez) / ee : 0;
                t = t < 0 ? 0 : (t > 1 ? 1 : t);
                const dx = qx - t * ex;
                const dy = qy - t * ey;
                const dz = qz - t * ez;
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
                if (d < data[row + i]) {
                    data[row + i] = d;
                }
            }
        }
    }
}

/**
 * The printable solid of a molecule: the balls (ball-and-stick radii) and a capsule per bond (never thinner
 * than PRINT_MIN_STICK; a double or triple bond one capsule 1.4× or 1.7× as thick) unioned in a temporary
 * distance grid and meshed by marching tetrahedra, so it is one closed, manifold surface. With `base`, the
 * solid is cut flat at y = (the lowest ball's bottom) + 0.3 × (that ball's radius), so it stands on a
 * printer's bed without supports.
 *
 * @param {{atoms: Map<number, Array>, bonds: Map<string, number[]>}} doc The document.
 * @param {?Map<number, number[]>} layout Its layout (layoutMolecule), or null to compute it.
 * @param {{base: (boolean|undefined)}} [opts] Options.
 * @returns {{positions: Float32Array, normals: Float32Array, indices: Uint32Array, voxel: (number|undefined)}}
 *     Piece-local metres, and the grid's voxel (about PRINT_TRIANGLES triangles); empty arrays with no atoms.
 */
export function moleculeSolid(doc, layout, opts = {}) {
    const empty = {positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0)};
    const pos = layout || layoutMolecule(doc);
    const balls = [];
    for (const [id, atom] of doc.atoms) {
        const p = pos.get(id);
        if (p) {
            balls.push({c: p, r: BALL_SHARE * ELEMENT_DATA[atom[0]].vdw * MOL_SCALE});
        }
    }
    if (!balls.length) {
        return empty;
    }
    const sticks = [];
    const thin = Math.max(STICK_RADIUS, PRINT_MIN_STICK);
    for (const [key, value] of doc.bonds) {
        const ends = bondEnds(key);
        const a = pos.get(ends[0]);
        const b = pos.get(ends[1]);
        if (a && b) {
            sticks.push({a, b, r: thin * ORDER_THICKNESS[value[0] - 1]});
        }
    }
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    balls.forEach((ball) => {
        for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], ball.c[k] - ball.r);
            hi[k] = Math.max(hi[k], ball.c[k] + ball.r);
        }
    });
    sticks.forEach((stick) => {
        for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], stick.a[k] - stick.r, stick.b[k] - stick.r);
            hi[k] = Math.max(hi[k], stick.a[k] + stick.r, stick.b[k] + stick.r);
        }
    });
    let cut = null;
    if (opts && opts.base) {
        let lowest = balls[0];
        balls.forEach((ball) => {
            if (ball.c[1] - ball.r < lowest.c[1] - lowest.r) {
                lowest = ball;
            }
        });
        cut = lowest.c[1] - lowest.r + 0.3 * lowest.r;
        lo[1] = Math.max(lo[1], cut);
    }
    const extent = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    // The parts' surface, overlaps counted twice: the triangle budget's voxel.
    let area = 0;
    balls.forEach((ball) => {
        area += 4 * Math.PI * ball.r * ball.r;
    });
    sticks.forEach((stick) => {
        area += 2 * Math.PI * stick.r * Math.hypot(stick.b[0] - stick.a[0], stick.b[1] - stick.a[1], stick.b[2] - stick.a[2]);
    });
    const budget = Math.sqrt(PRINT_TRIANGLES_PER_AREA * area / PRINT_TRIANGLES);
    const voxel = Math.max(MIN_VOXEL, extent / GRID_SPAN, Math.min(budget, 2 * thin / PRINT_STICK_VOXELS));
    const dims = [0, 1, 2].map((k) => Math.min(MAX_GRID, Math.ceil((hi[k] - lo[k]) / voxel) + 2 * GRID_MARGIN + 1));
    const centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
    const [nx, ny, nz] = dims;
    const data = new Float32Array(nx * ny * nz).fill(FAR);
    const grid = {
        nx, ny, nz, voxel, data,
        ox: centre[0] - (nx - 1) / 2 * voxel,
        oy: centre[1] - (ny - 1) / 2 * voxel,
        oz: centre[2] - (nz - 1) / 2 * voxel,
    };
    balls.forEach((ball) => fillBall(grid, ball.c, ball.r));
    sticks.forEach((stick) => fillCapsule(grid, stick.a, stick.b, stick.r));
    if (cut !== null) {
        for (let k = 0; k < nz; k++) {
            for (let j = 0; j < ny; j++) {
                const below = cut - (grid.oy + j * voxel);
                const row = (k * ny + j) * nx;
                for (let i = 0; i < nx; i++) {
                    if (below > data[row + i]) {
                        data[row + i] = below;
                    }
                }
            }
        }
    }
    const mesh = meshManifold(grid);
    const positions = mesh.positions;
    for (let v = 0; v < positions.length; v += 3) {
        positions[v] += centre[0];
        positions[v + 1] += centre[1];
        positions[v + 2] += centre[2];
    }
    return {positions, normals: mesh.normals, indices: mesh.indices, voxel};
}
