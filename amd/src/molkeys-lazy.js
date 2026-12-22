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
 * Molecule building with the keyboard alone, and what a screen reader hears of it (owner, 2026-12-22: "Yeah, that'd be
 * cool").
 *
 * One atom or bond is the current one: the mouse's own pick (moltools), or a bond. Arrows go from atom to bond to atom,
 * to the nearest one that way on the screen; every other key does something to the current one. An element's letter puts
 * an atom there and goes to it, so C C O H is ethanol. No key here turns the view.
 *
 * - Letters: C N O F S P I, B for bromine, L for chlorine; H adds hydrogens.
 * - 1 2 3: the picked bond, or on an atom the bond of the next one only.
 * - Space: on an atom, hold it; then on another, join the two. On a bond, the next order, as a click does.
 * - Home, End, Page Up, Page Down: first, last, previous, next, whatever the view hides.
 * - Delete removes; Escape lets go, and a letter then starts a new piece.
 *
 * The engine answers a moment after each change, so keys typed meanwhile, undo among them, wait for it: "cco" typed fast
 * is still C-C-O.
 *
 * No imports: tests/js/molkeys.test.mjs drives it with the real engine.
 *
 * @module     mod_vrmakerspace/molkeys-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/** The letters that put an atom in. */
const LETTERS = {c: 'C', n: 'N', o: 'O', f: 'F', s: 'S', p: 'P', i: 'I', b: 'Br', l: 'Cl'};

/** The arrow keys, as steps on the screen (right, down). */
const ARROWS = {arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1]};

/** Keys that go through everything in order: how far. */
const STEPS = {pageup: -1, pagedown: 1, home: -Infinity, end: Infinity};

/** Keys that zoom: the new distance, times the old. */
const ZOOMS = {'+': 0.9, '=': 0.9, '-': 1 / 0.9, '_': 1 / 0.9};

/** How long keys wait for the engine at most (ms). */
const WAIT_LIMIT = 2000;

/** How many keys wait at most. */
const QUEUE_LIMIT = 40;

/** Nearer than this on the screen (px), two things are in the same place. */
const SAME_PLACE = 0.5;

/** Room between the molecule and a new piece (m): well over a bond. */
const PIECE_GAP = 0.1;

/** How far out a new piece may start (m): the document's edge is 0.4. */
const PIECE_REACH = 0.38;

/** The strings the module needs, besides those of the Molecules panel. */
export const MOLKEY_STRING_KEYS = ['molsay_between', 'molsay_free', 'molsay_free1', 'molsay_held', 'molsay_hydrogen',
    'molsay_hydrogens', 'molsay_joined', 'molsay_none', 'molsay_on', 'molsay_pieces'];

/**
 * Where a new piece starts: beside the molecule, on the side where it sticks out least and there is room.
 *
 * @param {number[][]} points The atoms.
 * @param {number[][]} sides Unit vectors to the right, left, top and bottom of the view, in the piece's own frame.
 * @returns {number[]}
 */
export const freeSpot = (points, sides) => {
    if (points.length === 0) {
        return [0, 0, 0];
    }
    const centre = [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);
    const spots = sides.map((side) => {
        const out = PIECE_GAP + Math.max(...points.map((p) => side.reduce((sum, v, k) => sum + v * (p[k] - centre[k]), 0)));
        return {out: out, p: centre.map((v, k) => v + side[k] * out)};
    }).sort((a, b) => a.out - b.out);
    return (spots.find(({p}) => p.every((v) => Math.abs(v) <= PIECE_REACH)) || spots[0]).p;
};

/**
 * What the molecule is made of, for walking and for saying: carbon 1, carbon 2, oxygen 3; hydrogens have no number.
 *
 * @param {Object|null} data The engine's molecule data.
 * @returns {{atoms: Map<number, Object>, stops: Array<number|number[]>}} atoms: id -> {el, p, n, near: [[id, order]]};
 *     stops: every atom (its id) and every bond without a hydrogen ([lower id, higher id]), in order.
 */
const chart = (data) => {
    const atoms = new Map();
    let n = 0;
    (data && data.atoms ? data.atoms : []).map((row) => row.slice()).sort((a, b) => a[0] - b[0]).forEach(([id, el, x, y, z]) => {
        n += el === 'H' ? 0 : 1;
        atoms.set(id, {el: el, p: [x, y, z], n: el === 'H' ? 0 : n, near: []});
    });
    (data && data.bonds ? data.bonds : []).forEach(([a, b, order]) => {
        if (atoms.has(a) && atoms.has(b)) {
            atoms.get(a).near.push([b, order]);
            atoms.get(b).near.push([a, order]);
        }
    });
    const stops = [];
    const isHydrogen = (id) => atoms.get(id).el === 'H';
    atoms.forEach((atom, id) => {
        atom.near.sort((a, b) => a[0] - b[0]);
        if (atom.el === 'H') {
            return;
        }
        const near = atom.near.map(([other]) => other);
        stops.push(id, ...near.filter(isHydrogen), ...near.filter((other) => !isHydrogen(other) && other > id)
            .map((other) => [id, other]));
    });
    atoms.forEach((atom, id) => {
        if (!stops.includes(id)) {
            stops.push(id);
        }
    });
    return {atoms: atoms, stops: stops};
};

/**
 * The keyboard of the molecule tools.
 *
 * @param {Object} options {mol (moltools), strings, lang, screen(p): [x, y] in px of a point of the piece, spot(): where a
 *     new piece starts, state(): the formula or the task in words, here(): whether the keyboard is on the 3D view,
 *     say(text), shake(), slide(x, y), zoom(times), undo(again): undoes, or does again, and tells whether there was
 *     something to, later(fn, ms): calls fn after a while}
 * @returns {Object} {press(key, ctrl), data(), refused(), describe(), click(), letGo(), reset()}
 */
export const createMolKeys = (options) => {
    const {mol, strings, screen, spot, state, here, say, shake, slide, zoom, undo, later} = options;
    /** Whether the keyboard made the current one current: then a deletion goes on to its neighbour, and a click starts anew. */
    let keyed = false;
    /** @type {number[]} the atoms next to the current one, to go to when it is deleted or undone */
    let beside = [];
    /** Whether a key chose the bond of the next atom, for that one only. */
    let keyorder = false;
    /** The change the engine has not answered yet, or 0. */
    let waiting = 0;
    let changes = 0;
    /** @type {string[]} the keys typed meanwhile */
    let queue = [];
    /** The molecule as last seen: atoms, bonds and formula. */
    let seen = '';

    const word = (key, a = '') => String(strings[key] || '').split('{$a}').join(String(a));
    const list = (items) => {
        try {
            return new Intl.ListFormat(options.lang || undefined, {type: 'conjunction'}).format(items);
        } catch (e) {
            return items.join(', ');
        }
    };
    /** @returns {number|number[]|null} The current atom (its id) or bond (its two). */
    const current = () => mol.bondPicked || mol.selected;

    /**
     * An atom's name: Carbon 2, or Hydrogen.
     *
     * @param {Object} atoms The chart's atoms.
     * @param {number} id Atom id.
     * @returns {string}
     */
    const name = (atoms, id) => {
        const atom = atoms.get(id);
        return word('molelement_' + atom.el.toLowerCase()) + (atom.n ? ' ' + atom.n : '');
    };

    /**
     * An atom in words: Carbon 2, joined to Carbon 1 and 3 hydrogens, 1 place free.
     *
     * @param {Object} atoms The chart's atoms.
     * @param {number} id Atom id.
     * @returns {string}
     */
    const sayAtom = (atoms, id) => {
        const atom = atoms.get(id);
        const heavy = atom.near.filter(([other]) => atoms.get(other).el !== 'H');
        const hydrogens = atom.near.length - heavy.length;
        if (atom.el === 'H' && heavy.length) {
            return `${name(atoms, id)}, ${word('molsay_on', name(atoms, heavy[0][0]))}`;
        }
        const near = heavy.map(([other, order]) => name(atoms, other) + (order > 1 ? ` (${word('molbond_' + order)})` : ''));
        if (hydrogens) {
            near.push(hydrogens === 1 ? word('molsay_hydrogen') : word('molsay_hydrogens', hydrogens));
        }
        const parts = [name(atoms, id)];
        if (near.length) {
            parts.push(word('molsay_joined', list(near)));
        }
        const free = mol.atom(id) ? mol.atom(id).free : 0;
        if (free) {
            parts.push(free === 1 ? word('molsay_free1') : word('molsay_free', free));
        }
        if (mol.held === id) {
            parts.push(word('molsay_held'));
        }
        return parts.join(', ');
    };

    /**
     * The current atom or bond in words.
     *
     * @returns {string}
     */
    const describe = () => {
        const {atoms} = chart(mol.data);
        const at = current();
        if (Array.isArray(at)) {
            return `${word('molbond_' + mol.bondOrder(at[0], at[1]))}, ${word('molsay_between',
                list(at.map((id) => name(atoms, id))))}`;
        }
        return at === null || !atoms.has(at) ? word('molsay_none') : sayAtom(atoms, at);
    };

    /** Remember what is next to the current one. */
    const remember = () => {
        const at = current();
        const {atoms} = chart(mol.data);
        if (Array.isArray(at)) {
            beside = at;
        } else {
            beside = atoms.has(at) ? atoms.get(at).near.map(([id]) => id).sort((a, b) =>
                Number(atoms.get(a).el === 'H') - Number(atoms.get(b).el === 'H')) : [];
        }
    };

    /**
     * Go to an atom or a bond, and say it.
     *
     * @param {number|number[]} to Atom id, or a bond's two.
     */
    const go = (to) => {
        if (Array.isArray(to)) {
            mol.selectBond(to[0], to[1]);
        } else {
            mol.select(to);
        }
        remember();
        say(describe());
    };

    /**
     * Go on in the fixed order.
     *
     * @param {number} by How many steps; none is current: the first, or going back the last.
     */
    const step = (by) => {
        const {stops} = chart(mol.data);
        if (stops.length === 0) {
            say(describe());
            return;
        }
        const at = String(current());
        const now = stops.findIndex((stop) => String(stop) === at);
        const from = now < 0 && by < 0 ? stops.length : now;
        go(stops[Math.max(0, Math.min(stops.length - 1, from + by))]);
    };

    /**
     * Go to the nearest atom or bond in a direction on the screen: next to the current one first, then any atom.
     *
     * @param {number[]} way The direction, [right, down].
     */
    const walk = (way) => {
        const {atoms} = chart(mol.data);
        const at = current();
        if (at === null || atoms.size === 0) {
            step(1);
            return;
        }
        const place = (thing) => {
            const ids = Array.isArray(thing) ? thing : [thing];
            return screen([0, 1, 2].map((k) => ids.reduce((sum, id) => sum + atoms.get(id).p[k], 0) / ids.length));
        };
        const here = place(at);
        const nearest = (things) => things.map((thing) => {
            const [x, y] = place(thing).map((v, k) => v - here[k]);
            const along = x * way[0] + y * way[1];
            const across = Math.abs(x * way[1] - y * way[0]);
            return {thing: thing, along: along, across: across, far: Math.hypot(x, y) + across};
        }).filter(({along, across}) => along > SAME_PLACE && across <= along * 1.001)
            .sort((a, b) => a.far - b.far).map(({thing}) => thing)[0];
        const isHydrogen = (id) => atoms.get(id).el === 'H';
        const next = Array.isArray(at) ? at : atoms.get(at).near.map(([other]) =>
            (isHydrogen(at) || isHydrogen(other) ? other : [Math.min(at, other), Math.max(at, other)]));
        const to = nearest(next) || nearest([...atoms.keys()].filter((id) => id !== at));
        if (to === undefined) {
            say(describe());
        } else {
            go(to);
        }
    };

    /**
     * Send a change. The keys after it wait until the engine has answered; a refused one shakes the ring (moltools says
     * why).
     *
     * @param {function(): boolean} send Sends it.
     * @returns {boolean} Whether it was sent.
     */
    const change = (send) => {
        const mine = ++changes;
        // Set before sending: an engine that answers at once finds it.
        waiting = mine;
        if (!send()) {
            waiting = 0;
            shake();
            return false;
        }
        if (waiting === mine) {
            later(() => {
                if (waiting === mine) {
                    // No answer: stop looking for the new atom too.
                    if (mol.settling) {
                        mol.select(mol.selected);
                    }
                    waiting = 0;
                    drain();
                }
            }, WAIT_LIMIT);
        }
        return true;
    };

    /** The bond a key chose for the next atom has been used. */
    const usedOrder = () => {
        if (keyorder) {
            keyorder = false;
            mol.setOrder(1);
        }
    };

    /**
     * Put an atom in.
     *
     * @param {string} el Element.
     */
    const type = (el) => {
        if (mol.bondPicked) {
            // Nothing goes on a bond.
            shake();
            say(describe());
            return;
        }
        if (change(() => mol.typeElement(el, spot()))) {
            usedOrder();
        }
    };

    /**
     * 1, 2 or 3: the picked bond, or the bond of the next atom.
     *
     * @param {number} order The order.
     */
    const bond = (order) => {
        const at = mol.bondPicked;
        if (!at) {
            mol.setOrder(order);
            keyorder = true;
            say(word('molbond_' + order));
        } else if (mol.bondOrder(at[0], at[1]) === order) {
            say(describe());
        } else {
            change(() => mol.bond(at[0], at[1], order));
        }
    };

    /** Space: hold an atom, or join the held one to this one; a bond goes to its next order. */
    const space = () => {
        const at = current();
        if (Array.isArray(at)) {
            change(() => mol.cycleBond(at[0], at[1]));
        } else if (at === null) {
            say(describe());
        } else if (mol.held === null || mol.held === at || mol.bondOrder(mol.held, at) > 0) {
            mol.hold(mol.held === at ? null : at);
            say(describe());
        } else {
            const from = mol.held;
            if (change(() => mol.join(from, at))) {
                usedOrder();
                mol.hold(null);
            }
        }
    };

    /**
     * Escape: stop adding, else let go of the held atom, else of the current one.
     *
     * @returns {boolean} Whether there was something to let go of.
     */
    const escape = () => {
        if (mol.armed) {
            mol.setArmed(false);
        } else if (mol.held !== null) {
            mol.hold(null);
        } else if (current() !== null) {
            mol.select(null);
        } else {
            return false;
        }
        remember();
        say(describe());
        return true;
    };

    /**
     * Do what a key does.
     *
     * @param {string} key The key, lower case.
     * @returns {boolean} Whether it was one of ours.
     */
    const run = (key) => {
        // The keys that only change what the mouse picked leave it the mouse's.
        keyed = keyed || !!(LETTERS[key] || ARROWS[key] || STEPS[key]) || key === ' ';
        remember();
        if (key === 'undo' || key === 'redo') {
            change(() => undo(key === 'redo'));
        } else if (LETTERS[key]) {
            type(LETTERS[key]);
        } else if (key === 'h') {
            change(() => mol.fill());
        } else if (ARROWS[key]) {
            walk(ARROWS[key]);
        } else if (STEPS[key]) {
            step(STEPS[key]);
        } else if (['1', '2', '3'].includes(key)) {
            bond(Number(key));
        } else if (key === ' ') {
            space();
        } else if (key === 'escape') {
            return escape();
        } else if (current() !== null) {
            change(() => mol.removePicked());
        }
        return true;
    };

    /** Do the keys that waited. */
    function drain() {
        if (queue.length && !waiting) {
            run(queue.shift());
            drain();
        }
    }

    const ours = (key) => !!(LETTERS[key] || ARROWS[key] || STEPS[key])
        || ['h', '1', '2', '3', ' ', 'escape', 'delete', 'backspace'].includes(key);

    return {
        /**
         * A key pressed on the 3D view.
         *
         * @param {string} name The event's key.
         * @param {boolean} ctrl Whether Ctrl is held.
         * @param {boolean} [repeat] Whether it is held down: only the keys that move repeat.
         * @param {boolean} [shift] Whether Shift is held: with Ctrl and Z, do it again.
         * @returns {boolean} Whether it was one of ours.
         */
        press: (name, ctrl, repeat = false, shift = false) => {
            let key = name.toLowerCase();
            if (ctrl && ARROWS[key]) {
                slide(ARROWS[key][0], -ARROWS[key][1]);
                return true;
            }
            if (ctrl) {
                if (key !== 'z' && key !== 'y') {
                    return false;
                }
                key = key === 'y' || shift ? 'redo' : 'undo';
            }
            if (ZOOMS[key]) {
                zoom(ZOOMS[key]);
                return true;
            }
            if (!ctrl && !ours(key)) {
                return false;
            }
            if (repeat && !ctrl && !ARROWS[key] && !STEPS[key]) {
                return true;
            }
            if (waiting) {
                if (queue.length < QUEUE_LIMIT) {
                    queue.push(key);
                }
                return true;
            }
            return run(key);
        },

        /** The engine has given new molecule data, and moltools has it. */
        data: () => {
            const now = JSON.stringify([mol.data && mol.data.atoms.map((row) => row.slice(0, 2)), mol.data && mol.data.bonds]);
            // It also comes with every change to someone else's shapes: then nothing here has changed.
            if (now === seen || mol.settling) {
                return;
            }
            seen = now;
            waiting = 0;
            if (keyed && here() && current() === null) {
                // It was deleted, or its making undone: go to what was next to it.
                const next = beside.find((id) => mol.atom(id));
                if (next !== undefined) {
                    mol.select(next);
                }
            }
            remember();
            say([describe(), state()].filter((text) => text).join('. '));
            drain();
        },

        /** The engine refused a change (someone else had just changed the molecule): the keys after it are dropped. */
        refused: () => {
            if (waiting) {
                if (mol.settling) {
                    mol.select(mol.selected);
                }
                waiting = 0;
                queue = [];
                shake();
            }
        },

        /** @returns {string} The current one and the task in words, for whoever arrives at the 3D view. */
        describe: () => [describe(), state()].filter((text) => text).join('. '),

        /** A click on the 3D view: it starts from nothing picked, as if the keyboard had not been there. */
        click: () => {
            if (keyed) {
                keyed = false;
                mol.hold(null);
                mol.select(null);
            }
        },

        /** A key pressed elsewhere in the studio lets go of the current one or deletes it: do not go on from there. */
        letGo: () => {
            keyed = false;
            mol.hold(null);
        },

        /** Forget what was going on (another method, or VR). */
        reset: () => {
            keyed = false;
            waiting = 0;
            queue = [];
            mol.hold(null);
            if (mol.bondPicked) {
                mol.select(null);
            }
        },
    };
};
