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
 * Mouse, touch and keyboard molecule building on a desktop or a phone (contract §1).
 *
 * - Drag an element from the tray onto an atom: it is bonded there at the order chosen on the panel. Let go over empty
 *   space and it starts a free atom there.
 * - A click on a tray element arms it (the toolbar does that); then a click or tap on an atom bonds one there, and on
 *   empty space places a free one.
 * - A click on a bond makes it the next order up; a click on an atom (with nothing armed) picks it, a click on an atom of
 *   another piece then joins the two, a tray element bonds a new atom to the picked one, and Delete removes
 *   it with its bonds.
 * - Keys anywhere in the studio: H adds hydrogens, 1 2 3 choose the bond of the next atom, Delete or Backspace removes the
 *   picked atom, Esc disarms, then lets go of the pick. On the 3D view the keyboard does everything: molkeys.
 * - A drag anywhere on the 3D view turns it, as desktopinput's OrbitControls do: the pointer listeners here only
 *   watch, so a press that moves is the view's and one that does not is a click.
 *
 * A free atom goes where the pointer's ray meets the plane through the piece's centre facing the camera, in the
 * piece's own frame.
 *
 * The canvas and key listeners run in the capture phase, as modelinput's do, so a key that is ours stops there.
 *
 * @module     mod_vrmakerspace/molinput-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {clientToNdc, isTyping} from 'mod_vrmakerspace/desktopinput-lazy';
import {ELEMENT_DATA, ELEMENTS} from 'mod_vrmakerspace/moltools-lazy';
import {createMolKeys, freeSpot} from 'mod_vrmakerspace/molkeys-lazy';

/** How far a mouse may move (px) and it is still a click. */
const CLICK_SLOP = 5;

/** How far a finger may move (px) and it is still a tap. */
const TAP_SLOP = 10;

/** After a drag from the tray, the click the browser may send to the tray button is not one (ms). */
const DRAG_CLICK_GAP = 500;

/** Keys that choose the bond of the next atom. */
const ORDER_KEYS = {'1': 1, '2': 2, '3': 3};

/**
 * The CSS colour of an element.
 *
 * @param {string} el Element.
 * @returns {string} '#rrggbb'.
 */
export const cssColour = (el) => '#' + (ELEMENT_DATA[el] ? ELEMENT_DATA[el].color : 0x808080).toString(16).padStart(6, '0');

/**
 * Whether text on an element's colour reads best in white.
 *
 * @param {string} el Element.
 * @returns {boolean}
 */
export const darkElement = (el) => {
    const c = ELEMENT_DATA[el] ? ELEMENT_DATA[el].color : 0x808080;
    // Red, green and blue of 0xRRGGBB by arithmetic (the house lint has no bitwise operators).
    const luma = 0.299 * (Math.floor(c / 65536) % 256) + 0.587 * (Math.floor(c / 256) % 256) + 0.114 * (c % 256);
    return luma < 140;
};

/**
 * Attach molecule input to the studio.
 *
 * @param {Object} options {THREE, canvas, camera, sculptureRoot, engine, mol (mod_vrmakerspace/moltools-lazy), keyroot,
 *     trayroot: the element holding the tray buttons (data-action="molelement" data-element); for the keyboard strings,
 *     state(): the formula or the task in words, say(text), undo(again), slide(x, y) and
 *     zoom(times) of the view}
 * @returns {Object} {data(), refused(), update(), setEnabled(on), cursorPose(), detach()}
 */
export const attach = (options) => {
    const {THREE, canvas, camera, sculptureRoot, engine, mol} = options;
    const keyroot = options.keyroot || canvas;
    const trayroot = options.trayroot || keyroot;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const work = new THREE.Vector3();
    const rootquat = new THREE.Quaternion();
    const cameraquat = new THREE.Quaternion();
    let enabled = true;
    /** @type {Object|null} a button or finger on the canvas that may yet be a click */
    let press = null;
    /** @type {Object|null} an element being dragged from the tray */
    let traydrag = null;
    let pointer = null;
    let pointerdirty = false;
    /** @type {number[]|null} the atom under the pointer, as the presence cursor */
    let hover = null;
    let ignoreclicksuntil = 0;

    /**
     * Which way right, left, up and down of the view are, in the piece's own frame.
     *
     * @returns {number[][]} Unit vectors.
     */
    const viewSides = () => {
        sculptureRoot.getWorldQuaternion(rootquat).invert();
        camera.getWorldQuaternion(cameraquat).premultiply(rootquat);
        return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => work.set(x, y, 0).applyQuaternion(cameraquat).toArray());
    };

    const onCanvas = () => document.activeElement === canvas;

    const keys = createMolKeys({
        mol: mol,
        strings: options.strings || {},
        lang: document.documentElement.lang,
        screen: (p) => {
            work.set(p[0], p[1], p[2]);
            sculptureRoot.localToWorld(work).project(camera);
            return [work.x * canvas.clientWidth / 2, -work.y * canvas.clientHeight / 2];
        },
        spot: () => {
            const atoms = mol.data && mol.data.atoms ? mol.data.atoms : [];
            return freeSpot(atoms.map((row) => row.slice(2, 5)), viewSides());
        },
        state: options.state || (() => ''),
        // Only for who is on the 3D view: a change someone else makes is not read out over a menu.
        say: (text) => {
            if (options.say && onCanvas()) {
                options.say(text);
            }
        },
        here: onCanvas,
        shake: () => engine.molview && engine.molview.shake(viewSides()[0]),
        undo: options.undo || (() => false),
        slide: options.slide || (() => undefined),
        zoom: options.zoom || (() => undefined),
        later: (fn, ms) => window.setTimeout(fn, ms),
    });

    /**
     * Point the raycaster through a client position.
     *
     * @param {number} x Client x.
     * @param {number} y Client y.
     * @returns {boolean} Whether the canvas has a size.
     */
    const aim = (x, y) => {
        if (!clientToNdc(canvas, x, y, ndc)) {
            return false;
        }
        raycaster.setFromCamera(ndc, camera);
        return true;
    };

    /**
     * What is at a client position.
     *
     * @param {number} x Client x.
     * @param {number} y Client y.
     * @returns {Object|null} MolView's pick: {kind: 'atom', id} or {kind: 'bond', a, b}.
     */
    const pickAt = (x, y) => (engine.molview && aim(x, y) ? engine.molview.pick(raycaster) : null);

    /**
     * Where a free atom goes: the pointer's ray on the plane through the piece's centre facing the camera.
     *
     * @param {number} x Client x.
     * @param {number} y Client y.
     * @returns {number[]|null} Piece-local [x, y, z].
     */
    const pointInSpace = (x, y) => {
        if (!aim(x, y)) {
            return null;
        }
        work.copy(raycaster.ray.origin);
        sculptureRoot.worldToLocal(work);
        const origin = [work.x, work.y, work.z];
        sculptureRoot.getWorldQuaternion(rootquat);
        rootquat.invert();
        work.copy(raycaster.ray.direction).applyQuaternion(rootquat).normalize();
        const dir = [work.x, work.y, work.z];
        camera.getWorldQuaternion(cameraquat);
        work.set(0, 0, 1).applyQuaternion(cameraquat).applyQuaternion(rootquat).normalize();
        const facing = [work.x, work.y, work.z];
        const across = dir[0] * facing[0] + dir[1] * facing[1] + dir[2] * facing[2];
        if (Math.abs(across) < 1e-6) {
            return null;
        }
        const t = -(origin[0] * facing[0] + origin[1] * facing[1] + origin[2] * facing[2]) / across;
        return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
    };

    /**
     * Whether a client position is over the 3D view.
     *
     * @param {number} x Client x.
     * @param {number} y Client y.
     * @returns {boolean}
     */
    const overCanvas = (x, y) => {
        const rect = canvas.getBoundingClientRect();
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    };

    /**
     * Put an element at a client position: on the atom there, else free in space.
     *
     * @param {string} el Element.
     * @param {number} x Client x.
     * @param {number} y Client y.
     */
    const placeAt = (el, x, y) => {
        const hit = pickAt(x, y);
        if (hit && hit.kind === 'atom') {
            mol.addAtom(el, hit.id, null);
            return;
        }
        const at = pointInSpace(x, y);
        if (at) {
            mol.addAtom(el, null, at);
        }
    };

    /**
     * A click or tap on the 3D view.
     *
     * @param {number} x Client x.
     * @param {number} y Client y.
     */
    const onClickAt = (x, y) => {
        keys.click();
        const hit = pickAt(x, y);
        if (hit && hit.kind === 'bond') {
            mol.cycleBond(hit.a, hit.b);
        } else if (hit) {
            mol.clickAtom(hit.id);
        } else if (mol.armed && mol.count() > 0) {
            // With a molecule there, a click on the empty view stops adding: a stray click used to start a loose piece
            // (owner, 2026-12-22). A loose piece is still a drag from the tray to an empty spot.
            mol.setArmed(false);
        } else if (mol.armed) {
            const at = pointInSpace(x, y);
            if (at) {
                mol.addAtom(mol.element, null, at);
            }
        } else if (mol.selected !== null) {
            mol.select(null);
        }
    };

    /**
     * A button or finger went down on the 3D view. It is left to the view controls too: if it moves, it turns the view.
     *
     * @param {PointerEvent} event The event.
     */
    const onPointerDown = (event) => {
        if (!enabled) {
            return;
        }
        canvas.focus({preventScroll: true});
        if (press) {
            // A second finger: a pinch or a pan, never a tap.
            press = null;
            return;
        }
        if (event.pointerType === 'mouse' && event.button !== 0) {
            return;
        }
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
            return;
        }
        press = {pointerid: event.pointerId, x: event.clientX, y: event.clientY,
            slop: event.pointerType === 'touch' ? TAP_SLOP : CLICK_SLOP};
    };

    /**
     * Watch the pointer over the 3D view.
     *
     * @param {PointerEvent} event The event.
     */
    const onPointerMove = (event) => {
        if (!enabled) {
            return;
        }
        pointer = {x: event.clientX, y: event.clientY};
        pointerdirty = true;
        if (press && press.pointerid === event.pointerId) {
            const dx = event.clientX - press.x;
            const dy = event.clientY - press.y;
            if (dx * dx + dy * dy > press.slop * press.slop) {
                press = null;
            }
        }
    };

    /**
     * A button or finger came up on the 3D view: a press that did not move is a click.
     *
     * @param {PointerEvent} event The event.
     */
    const onPointerUp = (event) => {
        if (!enabled || !press || press.pointerid !== event.pointerId) {
            return;
        }
        const click = press;
        press = null;
        onClickAt(click.x, click.y);
    };

    /**
     * The browser took a pointer away.
     *
     * @param {PointerEvent} event The event.
     */
    const onPointerCancel = (event) => {
        if (press && press.pointerid === event.pointerId) {
            press = null;
        }
    };

    /** The pointer left the 3D view. */
    const onPointerLeave = () => {
        pointer = null;
        hover = null;
        canvas.style.cursor = '';
    };

    /** Take the element being dragged off the screen. */
    const dropGhost = () => {
        if (traydrag && traydrag.ghost) {
            traydrag.ghost.remove();
            traydrag.ghost = null;
        }
    };

    /**
     * Show the element being dragged under the pointer.
     *
     * @param {number} x Client x.
     * @param {number} y Client y.
     */
    const moveGhost = (x, y) => {
        if (!traydrag.ghost) {
            const ghost = document.createElement('span');
            ghost.className = 'mod_vrmakerspace-molghost';
            ghost.setAttribute('aria-hidden', 'true');
            ghost.textContent = traydrag.el;
            ghost.style.backgroundColor = cssColour(traydrag.el);
            ghost.classList.toggle('mod_vrmakerspace-moldark', darkElement(traydrag.el));
            document.body.appendChild(ghost);
            traydrag.ghost = ghost;
        }
        traydrag.ghost.style.left = x + 'px';
        traydrag.ghost.style.top = y + 'px';
    };

    /**
     * The element dragged from the tray moves.
     *
     * @param {PointerEvent} event The event.
     */
    const onTrayMove = (event) => {
        if (!traydrag || event.pointerId !== traydrag.pointerid) {
            return;
        }
        const dx = event.clientX - traydrag.x;
        const dy = event.clientY - traydrag.y;
        if (!traydrag.moved && dx * dx + dy * dy > traydrag.slop * traydrag.slop) {
            traydrag.moved = true;
        }
        if (traydrag.moved) {
            event.preventDefault();
            moveGhost(event.clientX, event.clientY);
        }
    };

    /** The listeners of a drag from the tray, on the document; set below. */
    const trayListeners = {move: onTrayMove, up: null, cancel: null};

    /** Stop following a drag from the tray. */
    const stopTrayDrag = () => {
        dropGhost();
        traydrag = null;
        document.removeEventListener('pointermove', trayListeners.move);
        document.removeEventListener('pointerup', trayListeners.up);
        document.removeEventListener('pointercancel', trayListeners.cancel);
    };

    /**
     * The element dragged from the tray is let go: over the 3D view it is placed there.
     *
     * @param {PointerEvent} event The event.
     */
    trayListeners.up = (event) => {
        if (!traydrag || event.pointerId !== traydrag.pointerid) {
            return;
        }
        const drag = traydrag;
        stopTrayDrag();
        if (!drag.moved) {
            // A click: the toolbar arms the element.
            return;
        }
        ignoreclicksuntil = Date.now() + DRAG_CLICK_GAP;
        if (enabled && overCanvas(event.clientX, event.clientY)) {
            placeAt(drag.el, event.clientX, event.clientY);
            canvas.focus({preventScroll: true});
        }
    };

    /**
     * The browser took the dragging pointer away.
     *
     * @param {PointerEvent} event The event.
     */
    trayListeners.cancel = (event) => {
        if (traydrag && event.pointerId === traydrag.pointerid) {
            stopTrayDrag();
        }
    };

    /**
     * A press on a tray element may become a drag.
     *
     * @param {PointerEvent} event The event.
     */
    const onTrayDown = (event) => {
        const button = event.target && event.target.closest ? event.target.closest('[data-action="molelement"]') : null;
        if (!enabled || !button || button.disabled || !ELEMENTS.includes(button.dataset.element)) {
            return;
        }
        if (event.pointerType === 'mouse' && event.button !== 0) {
            return;
        }
        if (traydrag) {
            stopTrayDrag();
        }
        traydrag = {el: button.dataset.element, pointerid: event.pointerId, x: event.clientX, y: event.clientY,
            slop: event.pointerType === 'touch' ? TAP_SLOP : CLICK_SLOP, moved: false, ghost: null};
        document.addEventListener('pointermove', trayListeners.move);
        document.addEventListener('pointerup', trayListeners.up);
        document.addEventListener('pointercancel', trayListeners.cancel);
    };

    /**
     * After a drag from the tray, the click a browser sends to the button it started on does not arm it.
     *
     * @param {MouseEvent} event The event.
     */
    const onTrayClick = (event) => {
        if (Date.now() < ignoreclicksuntil && event.target && event.target.closest
                && event.target.closest('[data-action="molelement"]')) {
            ignoreclicksuntil = 0;
            event.stopImmediatePropagation();
            event.preventDefault();
        }
    };

    /**
     * A key without Ctrl, Alt or Shift.
     *
     * @param {string} key The key, lower case.
     * @returns {boolean} Whether it was one of ours.
     */
    const plainKey = (key) => {
        if (key === 'h') {
            mol.fill();
        } else if (ORDER_KEYS[key]) {
            mol.setOrder(ORDER_KEYS[key]);
        } else if ((key === 'delete' || key === 'backspace') && (mol.selected !== null || mol.bondPicked)) {
            keys.letGo();
            mol.removePicked();
        } else if (key === 'escape' && traydrag) {
            stopTrayDrag();
        } else if (key === 'escape' && mol.armed) {
            mol.setArmed(false);
        } else if (key === 'escape' && (mol.selected !== null || mol.bondPicked)) {
            keys.letGo();
            mol.select(null);
        } else {
            return false;
        }
        return true;
    };

    /**
     * Keyboard shortcuts.
     *
     * @param {KeyboardEvent} event The event.
     */
    const onKeyDown = (event) => {
        if (!enabled || event.defaultPrevented || isTyping(event.target)) {
            return;
        }
        if (event.target.closest && event.target.closest('[role="alertdialog"], [role="dialog"]')) {
            return;
        }
        if (event.metaKey || event.altKey) {
            return;
        }
        const key = event.key.toLowerCase();
        let handled = false;
        if (event.target === canvas && !traydrag) {
            // Shift is for + and capital letters here; with an arrow it turns the view, which is desktopinput's.
            handled = !(event.shiftKey && key.startsWith('arrow')) && keys.press(event.key, event.ctrlKey, event.repeat,
                event.shiftKey);
        } else if (!event.ctrlKey && !event.shiftKey) {
            handled = event.repeat ? (key === 'h' || !!ORDER_KEYS[key]) : plainKey(key);
        }
        if (handled) {
            event.preventDefault();
            event.stopPropagation();
        }
    };

    /** Someone comes to the 3D view with the keyboard: say what is there. */
    const onFocus = () => {
        if (enabled && options.say) {
            options.say(keys.describe());
        }
    };

    canvas.addEventListener('focus', onFocus);
    canvas.addEventListener('pointerdown', onPointerDown, true);
    canvas.addEventListener('pointermove', onPointerMove, true);
    canvas.addEventListener('pointerup', onPointerUp, true);
    canvas.addEventListener('pointercancel', onPointerCancel, true);
    canvas.addEventListener('pointerleave', onPointerLeave);
    trayroot.addEventListener('pointerdown', onTrayDown);
    trayroot.addEventListener('click', onTrayClick, true);
    keyroot.addEventListener('keydown', onKeyDown, true);

    /** Let go of whatever is going on. */
    const reset = () => {
        press = null;
        if (traydrag) {
            stopTrayDrag();
        }
        pointer = null;
        hover = null;
        canvas.style.cursor = '';
        keys.reset();
    };

    return {
        /** The molecule tools have new data. */
        data: () => {
            if (enabled) {
                keys.data();
            }
        },

        /** The engine refused a change. */
        refused: () => keys.refused(),

        /** Per frame: what is under the pointer (one pick per frame), for the cursor and the presence pose. */
        update: () => {
            if (engine.molview) {
                engine.molview.tick();
            }
            if (!enabled || !pointerdirty) {
                return;
            }
            pointerdirty = false;
            const hit = pointer ? pickAt(pointer.x, pointer.y) : null;
            const atom = hit && hit.kind === 'atom' ? mol.atom(hit.id) : null;
            hover = atom ? atom.p : null;
            const idle = mol.armed ? 'copy' : '';
            canvas.style.cursor = hit ? 'pointer' : idle;
        },

        /**
         * Turn molecule input on or off (off in the other methods and in VR).
         *
         * @param {boolean} on Whether it is on.
         */
        setEnabled: (on) => {
            const value = !!on;
            if (value === enabled) {
                return;
            }
            if (!value) {
                reset();
            }
            enabled = value;
        },

        /**
         * The atom under the pointer as a pose for presence, sculpture-local.
         *
         * @returns {number[]|null} [x, y, z, qx, qy, qz, qw], or null when there is none.
         */
        cursorPose: () => (hover ? [hover[0], hover[1], hover[2], 0, 0, 0, 1] : null),

        /** Remove every listener. */
        detach: () => {
            reset();
            canvas.removeEventListener('focus', onFocus);
            canvas.removeEventListener('pointerdown', onPointerDown, true);
            canvas.removeEventListener('pointermove', onPointerMove, true);
            canvas.removeEventListener('pointerup', onPointerUp, true);
            canvas.removeEventListener('pointercancel', onPointerCancel, true);
            canvas.removeEventListener('pointerleave', onPointerLeave);
            trayroot.removeEventListener('pointerdown', onTrayDown);
            trayroot.removeEventListener('click', onTrayClick, true);
            keyroot.removeEventListener('keydown', onKeyDown, true);
        },
    };
};
