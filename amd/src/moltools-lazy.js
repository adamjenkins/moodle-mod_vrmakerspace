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
 * The molecule tools: turn what a person does with the mouse, a finger or a VR controller into the molecule ops of the
 * wire format (qadd, qbond, qdel, qfill) and hand them to the session. The desktop and touch input
 * (mod_vrmakerspace/molinput-lazy) and VR (mod_vrmakerspace/xrstudio-lazy) both work through this module.
 *
 * What it knows of the molecule is the summary the engine posts with every polymesh message (moleculeData, contract §5).
 * The document lives in the worker and decides: a check here only spares a person an op that would be refused anyway,
 * and says why at once (onRefused('valence'), onRefused('molfull')).
 *
 * Each edit is one stroke: tools.allocStroke(), the op with its stroke id, the trailing end, then tools.recordStroke(),
 * as mod_vrmakerspace/modeltools-lazy does, so Undo and Redo cover molecules with the other methods in time order.
 *
 * No Moodle or three.js imports, so it runs in Node (tests/js/moltools.test.mjs).
 *
 * @module     mod_vrmakerspace/moltools-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/** The elements of the tray, in tray order (js/engine/molecule.js ELEMENTS, contract §2). */
export const ELEMENTS = Object.freeze(['H', 'C', 'N', 'O', 'F', 'Cl', 'Br', 'I', 'S', 'P']);

/** Most atoms in one piece (js/engine/molecule.js MAX_ATOMS). */
export const MAX_ATOMS = 120;

/** Metres per ångström (js/engine/molecule.js MOL_SCALE). */
export const MOL_SCALE = 0.04;

/**
 * Per element: CPK colour, covalent and van der Waals radii (Å), normal valences, max valence, valence electrons.
 * A copy of js/engine/molecule.js ELEMENT_DATA (contract §2): the AMD modules cannot import the worker's modules.
 */
export const ELEMENT_DATA = Object.freeze({
    H: Object.freeze({color: 0xffffff, cov: 0.31, vdw: 1.20, valences: Object.freeze([1]), max: 1, ve: 1}),
    C: Object.freeze({color: 0x404040, cov: 0.76, vdw: 1.70, valences: Object.freeze([4]), max: 4, ve: 4}),
    N: Object.freeze({color: 0x3050f8, cov: 0.71, vdw: 1.55, valences: Object.freeze([3]), max: 3, ve: 5}),
    O: Object.freeze({color: 0xff0d0d, cov: 0.66, vdw: 1.52, valences: Object.freeze([2]), max: 2, ve: 6}),
    F: Object.freeze({color: 0x90e050, cov: 0.57, vdw: 1.47, valences: Object.freeze([1]), max: 1, ve: 7}),
    Cl: Object.freeze({color: 0x1ff01f, cov: 1.02, vdw: 1.75, valences: Object.freeze([1]), max: 1, ve: 7}),
    Br: Object.freeze({color: 0xa62929, cov: 1.20, vdw: 1.85, valences: Object.freeze([1]), max: 1, ve: 7}),
    I: Object.freeze({color: 0x940094, cov: 1.39, vdw: 1.98, valences: Object.freeze([1]), max: 1, ve: 7}),
    S: Object.freeze({color: 0xffff30, cov: 1.05, vdw: 1.80, valences: Object.freeze([2, 4, 6]), max: 6, ve: 6}),
    P: Object.freeze({color: 0xff8000, cov: 1.07, vdw: 1.80, valences: Object.freeze([3, 5]), max: 5, ve: 5}),
});

/** Largest coordinate of a stored atom position (m), as polymesh MAX_COORD_MESH. */
const MAX_COORD = 0.4;

/** The same refusal or message is not repeated within this time (ms). */
const MESSAGE_GAP = 1000;

/** How far from where it was put a new free atom may be found (m). */
const NEW_ATOM_REACH = 0.002;

/**
 * Round to 5 decimals (never -0).
 *
 * @param {number} v The value.
 * @returns {number}
 */
const r5 = (v) => {
    const r = Math.round(v * 100000) / 100000;
    return r === 0 ? 0 : r;
};

/**
 * The lowest normal valence an atom can still reach, minus what it uses: its free bonds.
 *
 * @param {string} el Element symbol.
 * @param {number} used Sum of the orders of its bonds.
 * @returns {number}
 */
export const freeBonds = (el, used) => {
    const info = ELEMENT_DATA[el];
    if (!info) {
        return 0;
    }
    const next = info.valences.find((v) => v >= used);
    return next === undefined ? 0 : next - used;
};

/**
 * A formula in Hill order: C first, H second, then alphabetical; with no C, all alphabetical. A count of 1 is not
 * written.
 *
 * @param {Map<string, number>|Object} counts Element → count.
 * @returns {string} For example 'C2H6O'; '' for none.
 */
export const hillFormula = (counts) => {
    const entries = counts instanceof Map ? Array.from(counts.entries())
        : Object.keys(counts || {}).map((k) => [k, counts[k]]);
    const map = new Map();
    entries.forEach(([el, n]) => {
        if (Number(n) > 0) {
            map.set(el, (map.get(el) || 0) + Number(n));
        }
    });
    const term = (el) => el + (map.get(el) === 1 ? '' : String(map.get(el)));
    const order = [];
    const rest = Array.from(map.keys());
    if (map.has('C')) {
        order.push('C');
        if (map.has('H')) {
            order.push('H');
        }
    }
    // The default sort is by code unit, which is alphabetical for element symbols.
    rest.filter((el) => !order.includes(el)).sort().forEach((el) => order.push(el));
    return order.map(term).join('');
};

/**
 * Read a molecular formula such as 'C2H6O'.
 *
 * @param {string} text The formula; spaces are ignored and an element written twice adds up.
 * @returns {Map<string, number>|null} Element → count, or null when it is malformed or names an element not in the tray.
 */
export const parseFormula = (text) => {
    const source = String(text === null || text === undefined ? '' : text).replace(/\s+/g, '');
    if (source === '' || !/^([A-Z][a-z]?\d*)+$/.test(source)) {
        return null;
    }
    const counts = new Map();
    const re = /([A-Z][a-z]?)(\d*)/g;
    let m;
    while ((m = re.exec(source)) !== null) {
        if (!ELEMENTS.includes(m[1])) {
            return null;
        }
        const n = m[2] === '' ? 1 : Number(m[2]);
        if (!Number.isInteger(n) || n < 1) {
            return null;
        }
        counts.set(m[1], (counts.get(m[1]) || 0) + n);
    }
    return counts;
};

/**
 * A formula cut into what is written on the line and what is written below it (the counts).
 *
 * @param {string} formula For example 'C2H6O'.
 * @returns {{text: string, sub: boolean}[]} [{text: 'C'}, {text: '2', sub: true}, ...]
 */
export const formulaParts = (formula) => {
    const parts = [];
    String(formula || '').split(/(\d+)/).forEach((piece) => {
        if (piece !== '') {
            parts.push({text: piece, sub: /^\d+$/.test(piece)});
        }
    });
    return parts;
};

/**
 * The ChemJax source of a formula label: digits as subscripts, 'C2H6O' → 'C_2H_6O', 'C12' → 'C_{12}'.
 *
 * @param {string} formula The formula.
 * @returns {string}
 */
export const formulaLabel = (formula) => String(formula || '').replace(/\d+/g, (d) => (d.length > 1 ? `_{${d}}` : `_${d}`));

/**
 * How the molecule stands against the teacher's target.
 *
 * It matches when the piece holds exactly one molecule, its Hill formula is the target's and every atom has a normal
 * valence filled (contract §1).
 *
 * @param {Object|null} data The engine's molecule data.
 * @param {string} target The target formula (config.moltarget).
 * @returns {{target: string|null, formula: string, match: boolean, components: number, free: number}} target is the
 *     target in Hill order, or null when there is none or it cannot be read.
 */
export const targetStatus = (data, target) => {
    const counts = parseFormula(target);
    const hill = counts ? hillFormula(counts) : null;
    const formula = data && typeof data.formula === 'string' ? data.formula : '';
    const components = data ? Number(data.components) || 0 : 0;
    const free = data ? Number(data.free) || 0 : 0;
    const match = !!hill && components === 1 && !!(data && data.complete) && formula === hill;
    return {target: hill, formula, match, components, free};
};

/**
 * Create the molecule tools.
 *
 * @param {Object} options {session, tools, onRefused(name), onMessage(stringkey, a), onChange(), log(e), now()}.
 *     onRefused gets the reason of a local refusal ('valence', 'molfull'), whose string is meshrefused_<reason>.
 *     onChange (optional) is called when the element, order, armed state, selection or data changes. log and now are
 *     optional: where errors go, and the clock in ms.
 * @returns {Object} {element, setElement, order, setOrder, armed, setArmed, selected, select, pressElement, clickAtom,
 *     pick, join, replaceHydrogen, typeElement, settling, bondPicked, selectBond, held, hold, removePicked, addAtom, bond,
 *     cycleBond,
 *     remove, fill, update, data, atom, bondOrder, count, dispose}
 */
export const createMolTools = (options) => {
    const session = options.session;
    const tools = options.tools;
    const onRefused = typeof options.onRefused === 'function' ? options.onRefused : () => undefined;
    const onMessage = typeof options.onMessage === 'function' ? options.onMessage : () => undefined;
    const onChange = typeof options.onChange === 'function' ? options.onChange : () => undefined;
    const log = typeof options.log === 'function' ? options.log : () => undefined;
    const clock = typeof options.now === 'function' ? options.now
        : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    let element = 'C';
    let order = 1;
    let armed = false;
    /** @type {number|null} the atom picked for Delete */
    let selected = null;
    /** @type {number[]|null} the bond picked with the keyboard, [lower id, higher id]; never together with an atom */
    let pickedbond = null;
    /** @type {number|null} the atom held with the keyboard, which the next one is joined to */
    let held = null;
    /**
     * A new atom (typed, or in place of a hydrogen) that is picked once the data shows it.
     *
     * at is where a free one was put: someone else's new atom is elsewhere.
     *
     * @type {{anchor: (number|null), el: string, before: Set<number>, at: (number[]|null)}|null}
     */
    let replacing = null;
    /** @type {Object|null} the last molecule data */
    let data = null;
    /** @type {Map<number, {id: number, el: string, p: number[]}>} */
    let atoms = new Map();
    /** @type {Map<number, Map<number, number>>} atom → neighbour → order */
    let bonds = new Map();
    let lastTold = '';
    let lastToldAt = -Infinity;

    /** Tell the owner that something it shows has changed. */
    const changed = () => {
        try {
            onChange();
        } catch (e) {
            log(e);
        }
    };

    /**
     * Whether this was said a moment ago, and if not, note that it is being said now.
     *
     * @param {string} text What is being said.
     * @returns {boolean}
     */
    const repeated = (text) => {
        const now = clock();
        if (text === lastTold && now - lastToldAt < MESSAGE_GAP) {
            return true;
        }
        lastTold = text;
        lastToldAt = now;
        return false;
    };

    /**
     * Say why something was not sent.
     *
     * @param {string} reason 'valence' or 'molfull'.
     */
    const refuse = (reason) => {
        if (repeated('r' + reason)) {
            return;
        }
        try {
            onRefused(reason);
        } catch (e) {
            log(e);
        }
    };

    /**
     * Show a message by its string key.
     *
     * @param {string} key String key.
     * @param {*} [a] String argument.
     */
    const tell = (key, a) => {
        if (repeated('m' + key)) {
            return;
        }
        try {
            onMessage(key, a);
        } catch (e) {
            log(e);
        }
    };

    /**
     * Send an op to the session.
     *
     * @param {Object} op The op; the session stamps the author and the index.
     * @returns {boolean} Whether it was taken.
     */
    const submit = (op) => {
        try {
            return session.submit(op) !== false;
        } catch (e) {
            log(e);
            return false;
        }
    };

    /**
     * Send one op that is a whole stroke: the op, its end, and the stroke on the undo stack.
     *
     * @param {Object} op The op, without its stroke id.
     * @returns {boolean} Whether it was taken.
     */
    const sendStroke = (op) => {
        const s = tools.allocStroke();
        if (!submit(Object.assign({}, op, {s: s}))) {
            return false;
        }
        submit({k: 'end', s: s});
        tools.recordStroke(s);
        return true;
    };

    /**
     * The hydrogens singly bonded to an atom, other than one atom, the highest ids first.
     *
     * @param {number} id Atom id.
     * @param {number} other The atom left out.
     * @returns {number[]}
     */
    const hydrogensOf = (id, other) => [...(bonds.get(id) || new Map()).keys()]
        .filter((n) => n !== other && atoms.has(n) && atoms.get(n).el === 'H' && bondOrder(id, n) === 1)
        .sort((p, q) => q - p);

    /**
     * Send several ops as one stroke: each op, the end, and the stroke on the undo stack.
     *
     * @param {Object[]} ops The ops, without their stroke id.
     * @returns {boolean} Whether they were taken.
     */
    const sendOps = (ops) => {
        const s = tools.allocStroke();
        for (const op of ops) {
            if (!submit(Object.assign({}, op, {s: s}))) {
                return false;
            }
        }
        submit({k: 'end', s: s});
        tools.recordStroke(s);
        return true;
    };

    /**
     * Sum of the orders of an atom's bonds, as the data has them.
     *
     * @param {number} id Atom id.
     * @returns {number}
     */
    const used = (id) => {
        let sum = 0;
        const list = bonds.get(id);
        if (list) {
            list.forEach((n) => {
                sum += n;
            });
        }
        return sum;
    };

    /**
     * The order of the bond between two atoms.
     *
     * @param {number} a Atom id.
     * @param {number} b Atom id.
     * @returns {number} 0 when there is none.
     */
    const bondOrder = (a, b) => {
        const list = bonds.get(Number(a));
        return list && list.has(Number(b)) ? list.get(Number(b)) : 0;
    };

    /**
     * Whether an atom can take a bond of an order in place of the one it has to another atom.
     *
     * @param {number} id Atom id.
     * @param {number} other The atom at the other end.
     * @param {number} n The order wanted.
     * @returns {boolean} True also when the atom is not in the data: the document decides then.
     */
    const fits = (id, other, n) => {
        const atom = atoms.get(id);
        if (!atom) {
            return true;
        }
        return used(id) - bondOrder(id, other) + n <= ELEMENT_DATA[atom.el].max;
    };

    /**
     * A clean atom id list.
     *
     * @param {*} list Ids.
     * @returns {number[]}
     */
    const idList = (list) => (Array.isArray(list) ? list : []).map(Number).filter((id) => Number.isSafeInteger(id));

    /**
     * A point in the working space, rounded.
     *
     * @param {number[]} p The point.
     * @returns {number[]|null}
     */
    const cleanPoint = (p) => {
        if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every((v) => Number.isFinite(Number(v)))) {
            return null;
        }
        return p.slice(0, 3).map((v) => r5(Math.max(-MAX_COORD, Math.min(MAX_COORD, Number(v)))));
    };

    const api = {
        /** @returns {string} The armed element, the one a click or the trigger adds. */
        get element() {
            return element;
        },

        /**
         * Choose the element.
         *
         * @param {string} sym An element of the tray.
         */
        setElement: (sym) => {
            if (ELEMENTS.includes(sym) && sym !== element) {
                element = sym;
                changed();
            }
        },

        /** @returns {number} The order of the bond the next atom gets: 1, 2 or 3. */
        get order() {
            return order;
        },

        /**
         * Choose the order of the bond the next atom gets.
         *
         * @param {number} n 1, 2 or 3.
         */
        setOrder: (n) => {
            const value = Number(n);
            if ([1, 2, 3].includes(value) && value !== order) {
                order = value;
                changed();
            }
        },

        /** @returns {boolean} Whether a click on an atom or on empty space adds the element (desktop and touch). */
        get armed() {
            return armed;
        },

        /**
         * Arm or disarm the element for clicks.
         *
         * @param {boolean} on Whether it is armed.
         */
        setArmed: (on) => {
            if (!!on !== armed) {
                armed = !!on;
                changed();
            }
        },

        /** @returns {number|null} The atom picked for Delete. */
        get selected() {
            return selected;
        },

        /**
         * Pick an atom for Delete, or none.
         *
         * @param {number|null} id Atom id.
         */
        select: (id) => {
            const value = id === null || id === undefined ? null : Number(id);
            replacing = null;
            if (value !== selected || pickedbond) {
                selected = value;
                pickedbond = null;
                changed();
            }
        },

        /** @returns {number[]|null} The bond picked with the keyboard, [lower id, higher id]. */
        get bondPicked() {
            return pickedbond ? pickedbond.slice() : null;
        },

        /**
         * Pick a bond (with the keyboard: a click on a bond changes it at once). The picked atom is let go.
         *
         * @param {number} a Atom id.
         * @param {number} b Atom id.
         */
        selectBond: (a, b) => {
            if (bondOrder(a, b) > 0) {
                replacing = null;
                selected = null;
                pickedbond = [Math.min(a, b), Math.max(a, b)];
                changed();
            }
        },

        /** @returns {number|null} The atom held with the keyboard, for the next one to be joined to. */
        get held() {
            return held;
        },

        /**
         * Hold an atom to join it to another, or let go.
         *
         * @param {number|null} id Atom id.
         */
        hold: (id) => {
            if (id !== held) {
                held = id;
                changed();
            }
        },

        /** @returns {boolean} Whether a new atom is on its way and is picked when it comes. */
        get settling() {
            return replacing !== null;
        },

        /**
         * An element typed on the keyboard: in place of a picked hydrogen, bonded to another picked atom, or free with
         * nothing picked. Unlike a press on the tray it leaves nothing armed, and the new atom is picked when it comes,
         * so a chain can be typed.
         *
         * @param {string} sym Element.
         * @param {number[]} at Where a free atom goes.
         * @returns {boolean} Whether it was sent.
         */
        typeElement: (sym, at) => {
            if (!ELEMENTS.includes(sym) || pickedbond) {
                return false;
            }
            api.setElement(sym);
            api.setArmed(false);
            const anchor = selected !== null && atoms.has(selected) ? selected : null;
            if (anchor !== null && atoms.get(anchor).el === 'H' && sym !== 'H' && api.replaceHydrogen(anchor, sym)) {
                return true;
            }
            // Set before sending, as in replaceHydrogen.
            replacing = {anchor: anchor, el: sym, before: new Set(atoms.keys()),
                at: anchor === null ? cleanPoint(at) || [0, 0, 0] : null};
            if (!api.addAtom(sym, anchor, at)) {
                replacing = null;
                return false;
            }
            return true;
        },

        /**
         * Delete the picked atom or bond.
         *
         * @returns {boolean} Whether it was sent.
         */
        removePicked: () => {
            if (pickedbond) {
                const bond = pickedbond;
                pickedbond = null;
                changed();
                return api.remove({atoms: [], bond: bond});
            }
            return selected !== null && api.remove({atoms: [selected], bond: null});
        },

        /**
         * Turn a hydrogen into another element, on the same bond, as one stroke (one undo): the hydrogen goes and the
         * new atom is bonded where it was; the layout then gives the bond its new length. The new atom is picked once
         * the data shows it, so a second element changes it again, and Add hydrogens fills its free bonds (owner,
         * 2026-12-22: ethane, pick an H, O, Add hydrogens, and it is ethanol).
         *
         * @param {number} id The hydrogen.
         * @param {string} sym The element it becomes.
         * @returns {boolean} Whether it was sent.
         */
        replaceHydrogen: (id, sym) => {
            const h = Number(id);
            const atom = atoms.get(h);
            if (!atom || atom.el !== 'H' || !ELEMENTS.includes(sym) || sym === 'H') {
                return false;
            }
            const neighbours = [...(bonds.get(h) || new Map()).keys()].filter((n) => atoms.has(n));
            if (neighbours.length > 1) {
                return false;
            }
            const anchor = neighbours.length ? neighbours[0] : null;
            const add = anchor === null ? {k: 'qadd', sh: sym, ids: [], p: cleanPoint(atom.p) || [0, 0, 0]}
                : {k: 'qadd', sh: sym, ids: [anchor], n: 1};
            // Set before sending: data that comes back during the send (an engine that answers at once) finds it.
            replacing = {anchor: anchor, el: sym, before: new Set(atoms.keys()), at: anchor === null ? add.p : null};
            if (!sendOps([{k: 'qdel', ids: [h]}, add])) {
                replacing = null;
                return false;
            }
            return true;
        },

        /**
         * A click on an element of the tray. With a hydrogen picked, the hydrogen becomes that element (replaceHydrogen);
         * with another atom picked, a new atom of that element is bonded to it (the pick stays, so more can follow).
         * Otherwise the element is armed; pressing the armed element again keeps it armed (it used to disarm it, so the
         * next click on an atom only picked it: owner, 2026-12-22). Escape, or a click on the empty view once there is a
         * molecule, disarms.
         *
         * @param {string} sym Element.
         * @returns {boolean} Whether an op was sent.
         */
        pressElement: (sym) => {
            if (!ELEMENTS.includes(sym)) {
                return false;
            }
            api.setElement(sym);
            if (selected !== null && atoms.has(selected)) {
                if (atoms.get(selected).el === 'H' && sym !== 'H') {
                    return api.replaceHydrogen(selected, sym);
                }
                return api.addAtom(sym, selected, null);
            }
            api.setArmed(true);
            return false;
        },

        /**
         * A click or tap on an atom in the 3D view: with an element armed, a new atom bonded to it; otherwise a pick.
         *
         * @param {number} id Atom id.
         * @returns {boolean} Whether an op was sent.
         */
        clickAtom: (id) => (armed ? api.addAtom(element, id, null) : api.pick(id)),

        /**
         * Pick an atom (the desktop click without an element armed, the VR grip). With another atom picked that it is
         * not bonded to, the two are joined and the pick lets go; the same atom again lets go; else the pick moves.
         *
         * @param {number} id Atom id.
         * @returns {boolean} Whether an op was sent.
         */
        pick: (id) => {
            const value = Number(id);
            if (selected !== null && selected !== value && atoms.has(selected) && atoms.has(value)
                    && bondOrder(selected, value) === 0) {
                const other = selected;
                api.select(null);
                return api.join(other, value);
            }
            api.select(selected === value ? null : value);
            return false;
        },

        /**
         * Join two atoms with a bond of the chosen order. An atom without room for it gives up as many of its
         * hydrogens as it must (the highest ids first), in the same stroke; with too few, the join is refused.
         * The engine lays the joined piece out again from its smallest atom, so the bond gets its length and angle.
         *
         * @param {number} a Atom id.
         * @param {number} b Atom id.
         * @returns {boolean} Whether it was sent.
         */
        join: (a, b) => {
            const x = Number(a);
            const y = Number(b);
            if (x === y || !atoms.has(x) || !atoms.has(y) || bondOrder(x, y) !== 0) {
                return false;
            }
            const drop = [];
            for (const [id, other] of [[x, y], [y, x]]) {
                const excess = used(id) + order - ELEMENT_DATA[atoms.get(id).el].max;
                if (excess <= 0) {
                    continue;
                }
                const hydrogens = hydrogensOf(id, other);
                if (hydrogens.length < excess) {
                    refuse('valence');
                    return false;
                }
                drop.push(...hydrogens.slice(0, excess));
            }
            const ops = drop.length ? [{k: 'qdel', ids: drop}] : [];
            ops.push({k: 'qbond', ids: [x, y], n: order});
            return sendOps(ops);
        },

        /**
         * Add an atom: bonded to an anchor at the chosen order, or free at a point.
         *
         * @param {string} sym Element.
         * @param {number|null} anchorId The atom it is bonded to, or null for a free atom.
         * @param {number[]|null} p Where a free atom goes (sculpture-local metres); not used with an anchor.
         * @returns {boolean} Whether it was sent.
         */
        addAtom: (sym, anchorId, p) => {
            const el = ELEMENTS.includes(sym) ? sym : element;
            if (atoms.size >= MAX_ATOMS) {
                refuse('molfull');
                return false;
            }
            const anchored = anchorId !== null && anchorId !== undefined;
            if (anchored) {
                const anchor = Number(anchorId);
                const host = atoms.get(anchor);
                if (order > ELEMENT_DATA[el].max || (host && used(anchor) + order > ELEMENT_DATA[host.el].max)) {
                    refuse('valence');
                    return false;
                }
                return sendStroke({k: 'qadd', sh: el, ids: [anchor], n: order});
            }
            const at = cleanPoint(p) || [0, 0, 0];
            return sendStroke({k: 'qadd', sh: el, ids: [], p: at});
        },

        /**
         * Make or set the bond between two atoms.
         *
         * @param {number} a Atom id.
         * @param {number} b Atom id.
         * @param {number} n Order 1, 2 or 3.
         * @returns {boolean} Whether it was sent.
         */
        bond: (a, b, n) => {
            const x = Number(a);
            const y = Number(b);
            const value = Number(n);
            if (x === y || ![1, 2, 3].includes(value)) {
                return false;
            }
            if (!fits(x, y, value) || !fits(y, x, value)) {
                refuse('valence');
                return false;
            }
            return sendStroke({k: 'qbond', ids: [x, y], n: value});
        },

        /**
         * Make a bond the next order up: single, double, triple, single again, skipping an order either atom has no
         * room for.
         *
         * @param {number} a Atom id.
         * @param {number} b Atom id.
         * @returns {boolean} Whether it was sent.
         */
        cycleBond: (a, b) => {
            const x = Number(a);
            const y = Number(b);
            if (x === y) {
                return false;
            }
            const now = bondOrder(x, y);
            for (let step = 1; step <= 3; step++) {
                const next = (now + step - 1) % 3 + 1;
                if (next === now) {
                    break;
                }
                if (fits(x, y, next) && fits(y, x, next)) {
                    return sendStroke({k: 'qbond', ids: [x, y], n: next});
                }
            }
            refuse('valence');
            return false;
        },

        /**
         * Delete atoms (with their bonds) and/or one bond.
         *
         * @param {{atoms: number[], bond: number[]|null}} what What goes.
         * @returns {boolean} Whether it was sent.
         */
        remove: (what) => {
            const list = idList(what && what.atoms);
            const pair = what && Array.isArray(what.bond) && what.bond.length === 2 ? idList(what.bond) : [];
            if (list.length === 0 && pair.length !== 2) {
                return false;
            }
            const op = {k: 'qdel', ids: list};
            if (pair.length === 2) {
                op.e = pair;
            }
            if (selected !== null && list.includes(selected)) {
                selected = null;
                changed();
            }
            return sendStroke(op);
        },

        /**
         * Fill free bonds with hydrogen.
         *
         * @param {number[]|undefined} ids The atoms to fill, or undefined for every atom.
         * @returns {boolean} Whether it was sent.
         */
        fill: (ids) => {
            const list = ids === undefined || ids === null ? null : idList(ids);
            const named = list === null ? Array.from(atoms.keys()) : list;
            if (data && named.every((id) => atoms.has(id))) {
                let adding = 0;
                named.forEach((id) => {
                    adding += freeBonds(atoms.get(id).el, used(id));
                });
                if (adding === 0) {
                    tell('meshrefused_empty');
                    return false;
                }
                if (atoms.size + adding > MAX_ATOMS) {
                    refuse('molfull');
                    return false;
                }
            }
            return sendStroke(list === null ? {k: 'qfill'} : {k: 'qfill', ids: list});
        },

        /**
         * Take the engine client's latest molecule data.
         *
         * @param {Object|null} next {atoms: [[id, el, x, y, z]], bonds: [[lo, hi, order]], formula, complete, components,
         *     free, notation}
         */
        update: (next) => {
            data = next && typeof next === 'object' ? next : null;
            atoms = new Map();
            bonds = new Map();
            (data && Array.isArray(data.atoms) ? data.atoms : []).forEach((row) => {
                if (Array.isArray(row) && row.length >= 5 && ELEMENT_DATA[row[1]]) {
                    const id = Number(row[0]);
                    atoms.set(id, {id: id, el: row[1], p: [Number(row[2]), Number(row[3]), Number(row[4])]});
                }
            });
            (data && Array.isArray(data.bonds) ? data.bonds : []).forEach((row) => {
                if (!Array.isArray(row) || row.length < 3) {
                    return;
                }
                const [a, b, n] = row.map(Number);
                [[a, b], [b, a]].forEach(([x, y]) => {
                    if (!bonds.has(x)) {
                        bonds.set(x, new Map());
                    }
                    bonds.get(x).set(y, n);
                });
            });
            if (replacing) {
                const made = [...atoms.values()].find((atom) => !replacing.before.has(atom.id) && atom.el === replacing.el
                    && (replacing.anchor === null ? atom.p.every((v, k) => Math.abs(v - replacing.at[k]) < NEW_ATOM_REACH)
                        : bondOrder(atom.id, replacing.anchor) > 0));
                if (made) {
                    selected = made.id;
                    replacing = null;
                }
            }
            if (selected !== null && !atoms.has(selected)) {
                selected = null;
            }
            if (pickedbond && bondOrder(pickedbond[0], pickedbond[1]) === 0) {
                pickedbond = null;
            }
            if (held !== null && !atoms.has(held)) {
                held = null;
            }
            changed();
        },

        /** @returns {Object|null} The last molecule data. */
        get data() {
            return data;
        },

        /**
         * One atom as the data has it.
         *
         * @param {number} id Atom id.
         * @returns {{id: number, el: string, p: number[], free: number}|null}
         */
        atom: (id) => {
            const atom = atoms.get(Number(id));
            if (!atom) {
                return null;
            }
            return {id: atom.id, el: atom.el, p: atom.p.slice(), free: freeBonds(atom.el, used(atom.id))};
        },

        bondOrder: bondOrder,

        /**
         * How many atoms the data has.
         *
         * @returns {number}
         */
        count: () => atoms.size,

        /** Forget the data. */
        dispose: () => {
            data = null;
            atoms = new Map();
            bonds = new Map();
            selected = null;
            pickedbond = null;
            held = null;
        },
    };
    return api;
};
