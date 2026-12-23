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
 * Draws the molecule from the data the engine posts with every polymesh message (moleculeData, contract §5), in the
 * sculpture-local frame: balls in CPK colours, and sticks coloured half and half by the atoms they join. A double or
 * triple bond is two or three thinner sticks side by side, in the plane of a neighbouring atom. Space filling draws
 * the atoms at their van der Waals radii, without sticks.
 *
 * Balls and sticks are two InstancedMeshes; picking is worked out from the data (a ray against the balls and the
 * bonds' segments), so a thin bond is still easy to hit.
 *
 * three.js comes in as an argument, so this module has no Moodle or three.js imports.
 *
 * @module     mod_vrmakerspace/molview-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {ELEMENT_DATA, MAX_ATOMS, MOL_SCALE} from 'mod_vrmakerspace/moltools-lazy';
import {sphereOf} from 'mod_vrmakerspace/molframe-lazy';

/** Ball radius in ball-and-stick, times the van der Waals radius. */
const BALL_SHARE = 0.25;

/** Stick radius (Å). */
const STICK_RADIUS = 0.12;

/** Radius of each stick of a double or triple bond, times STICK_RADIUS. */
const MULTI_SHARE = 0.6;

/** Distance between the sticks of a double or triple bond, times their radius. */
const MULTI_GAP = 2.6;

/** Room for sticks: two halves of up to three sticks per bond, with every bond order an atom can have. */
const MAX_STICKS = MAX_ATOMS * 6;

/** A bond is picked within this distance of its axis (m), at the least. */
const BOND_PICK = 0.006;

/** Colour of the ring round the picked atom. */
const SELECTED_COLOUR = 0xff8c1a;

/** How much bigger than its ball the picked atom's ring is. */
const SELECTED_GROW = 1.35;

/** Size of the ring round the atom held for joining, times the atom. */
const HELD_GROW = 1.7;

/** Size of the ring round the middle of a picked bond, times the bond's length. */
const BOND_RING = 0.3;

/** How long the ring shakes (ms), and how far (m). */
const SHAKE_TIME = 350;
const SHAKE_REACH = 0.006;

/**
 * Create the view of the molecule.
 *
 * @param {Object} THREE The three.js module.
 * @param {Object} parent THREE.Group of the sculpture-local frame.
 * @returns {Object} {setData(data), setStyle(style), style (getter), setSelected(id), pick(raycaster), sphere(), meshes(),
 *     dispose()}
 */
export const createMolView = (THREE, parent) => {
    const group = new THREE.Group();
    group.name = 'vrmakerspace-molecule';
    parent.add(group);

    const ballGeometry = new THREE.SphereGeometry(1, 24, 16);
    const stickGeometry = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    const material = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.35, metalness: 0, envMapIntensity: 0.7});
    const balls = new THREE.InstancedMesh(ballGeometry, material, MAX_ATOMS);
    const sticks = new THREE.InstancedMesh(stickGeometry, material, MAX_STICKS);
    balls.name = 'vrmakerspace-molecule-atoms';
    sticks.name = 'vrmakerspace-molecule-bonds';
    [balls, sticks].forEach((mesh) => {
        mesh.count = 0;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.userData.vrmakerspaceMolecule = true;
        group.add(mesh);
    });

    // A circle that always faces the viewer, so that the atom in it stays in full view.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48),
        new THREE.MeshBasicMaterial({color: SELECTED_COLOUR, side: THREE.DoubleSide, transparent: true, depthWrite: false,
            depthTest: false}));
    ring.name = 'vrmakerspace-molecule-selected';
    ring.visible = false;
    ring.renderOrder = 2;
    ring.raycast = () => undefined;
    // Seen through the atoms in front of it (depthTest), as the view never turns by itself to show it.
    const holdring = new THREE.Mesh(ring.geometry, ring.material);
    holdring.name = 'vrmakerspace-molecule-held';
    holdring.visible = false;
    holdring.renderOrder = 2;
    holdring.raycast = () => undefined;
    const parentquat = new THREE.Quaternion();
    [ring, holdring].forEach((mesh) => {
        mesh.onBeforeRender = (renderer, scene, camera) => {
            group.getWorldQuaternion(parentquat).invert();
            camera.getWorldQuaternion(mesh.quaternion).premultiply(parentquat);
            mesh.updateMatrixWorld();
        };
    });
    // In the group only while it shows, so it never counts in the piece's bounds (the quick view frames them all).

    /** @type {Object|null} the data on show */
    let data = null;
    let style = 'ball';
    /** @type {number|null} */
    let selected = null;
    /** @type {number[]|null} the picked bond */
    let pickedbond = null;
    /** @type {number|null} the held atom */
    let held = null;
    /** When the ring started to shake (ms), or 0. */
    let shaking = 0;
    const shakeside = new THREE.Vector3();
    /** @type {Map<number, {el: string, p: Object, r: number}>} atom id → what is drawn */
    let drawn = new Map();
    /** @type {{a: number, b: number, n: number}[]} the bonds drawn */
    let drawnBonds = [];

    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const colour = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const side = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const centre = new THREE.Vector3();
    const inverse = new THREE.Matrix4();
    const origin = new THREE.Vector3();
    const ray = new THREE.Vector3();
    const work = new THREE.Vector3();

    /**
     * The radius an atom is drawn with.
     *
     * @param {string} el Element.
     * @returns {number} Metres.
     */
    const radiusOf = (el) => ELEMENT_DATA[el].vdw * MOL_SCALE * (style === 'space' ? 1 : BALL_SHARE);

    /**
     * A direction across a bond, in the plane of a neighbouring atom when there is one.
     *
     * @param {number} a Atom id.
     * @param {number} b Atom id.
     * @param {Map<number, number[]>} neighbours Atom → bonded atoms.
     */
    const across = (a, b, neighbours) => {
        const pa = drawn.get(a).p;
        dir.copy(drawn.get(b).p).sub(pa).normalize();
        const third = (neighbours.get(a) || []).find((n) => n !== b && drawn.has(n))
            ?? (neighbours.get(b) || []).find((n) => n !== a && drawn.has(n));
        if (third !== undefined) {
            side.copy(drawn.get(third).p).sub(pa);
            side.addScaledVector(dir, -side.dot(dir));
            if (side.lengthSq() > 1e-12) {
                side.normalize();
                return;
            }
        }
        side.crossVectors(dir, Math.abs(dir.y) < 0.9 ? up : work.set(1, 0, 0)).normalize();
    };

    /**
     * Put one stick between two points.
     *
     * @param {number} index Instance.
     * @param {Object} start THREE.Vector3.
     * @param {Object} end THREE.Vector3.
     * @param {number} radius Metres.
     * @param {number} hex Colour.
     */
    const putStick = (index, start, end, radius, hex) => {
        work.copy(end).sub(start);
        const length = work.length();
        quat.setFromUnitVectors(up, length > 0 ? work.divideScalar(length) : up);
        mid.copy(start).add(end).multiplyScalar(0.5);
        matrix.compose(mid, quat, scale.set(radius, Math.max(length, 1e-6), radius));
        sticks.setMatrixAt(index, matrix);
        sticks.setColorAt(index, colour.setHex(hex));
    };

    /** Write the sticks from the data. */
    const writeSticks = () => {
        let count = 0;
        if (style !== 'space') {
            const neighbours = new Map();
            drawnBonds.forEach(({a, b}) => {
                neighbours.set(a, (neighbours.get(a) || []).concat([b]));
                neighbours.set(b, (neighbours.get(b) || []).concat([a]));
            });
            drawnBonds.forEach(({a, b, n}) => {
                if (count + n * 2 > MAX_STICKS) {
                    return;
                }
                const ea = drawn.get(a);
                const eb = drawn.get(b);
                const radius = STICK_RADIUS * MOL_SCALE * (n > 1 ? MULTI_SHARE : 1);
                across(a, b, neighbours);
                centre.copy(ea.p).add(eb.p).multiplyScalar(0.5);
                for (let k = 0; k < n; k++) {
                    const shift = (k - (n - 1) / 2) * radius * MULTI_GAP;
                    from.copy(ea.p).addScaledVector(side, shift);
                    to.copy(centre).addScaledVector(side, shift);
                    putStick(count++, from, to, radius, ELEMENT_DATA[ea.el].color);
                    from.copy(eb.p).addScaledVector(side, shift);
                    putStick(count++, to, from, radius, ELEMENT_DATA[eb.el].color);
                }
            });
        }
        sticks.count = count;
        sticks.instanceMatrix.needsUpdate = true;
        if (sticks.instanceColor) {
            sticks.instanceColor.needsUpdate = true;
        }
        sticks.computeBoundingBox();
        sticks.computeBoundingSphere();
    };

    /** Write the balls from the data. */
    const writeBalls = () => {
        let count = 0;
        quat.identity();
        drawn.forEach((atom) => {
            atom.r = radiusOf(atom.el);
            matrix.compose(atom.p, quat, scale.setScalar(atom.r));
            balls.setMatrixAt(count, matrix);
            balls.setColorAt(count, colour.setHex(ELEMENT_DATA[atom.el].color));
            count++;
        });
        balls.count = count;
        balls.instanceMatrix.needsUpdate = true;
        if (balls.instanceColor) {
            balls.instanceColor.needsUpdate = true;
        }
        balls.computeBoundingBox();
        balls.computeBoundingSphere();
    };

    /**
     * Put a ring round an atom, or take it away.
     *
     * @param {Object} mesh The ring.
     * @param {number|null} id Atom id.
     * @param {number} grow Its size, times the atom's.
     */
    const ringAtom = (mesh, id, grow) => {
        const atom = id === null ? null : drawn.get(id);
        mesh.visible = !!atom;
        if (atom) {
            mesh.position.copy(atom.p);
            mesh.scale.setScalar(atom.r * grow);
            group.add(mesh);
        } else {
            group.remove(mesh);
        }
    };

    /** Show the ring round the picked atom or bond, and the wider one round the held atom. */
    const writeSelected = () => {
        ringAtom(ring, selected, SELECTED_GROW);
        ringAtom(holdring, held, HELD_GROW);
        const ends = pickedbond ? pickedbond.map((id) => drawn.get(id)) : [];
        if (ends.length === 2 && ends[0] && ends[1]) {
            ring.position.copy(ends[0].p).add(ends[1].p).multiplyScalar(0.5);
            ring.scale.setScalar(ends[0].p.distanceTo(ends[1].p) * BOND_RING);
            ring.visible = true;
            group.add(ring);
        }
    };

    /** Draw everything again. */
    const redraw = () => {
        writeBalls();
        writeSticks();
        writeSelected();
    };

    /**
     * The shortest distance from the ray (origin, ray) to a segment, and where along the ray it is.
     *
     * @param {Object} a THREE.Vector3 segment start.
     * @param {Object} b THREE.Vector3 segment end.
     * @returns {{distance: number, along: number}}
     */
    const raySegment = (a, b) => {
        const d = to.copy(b).sub(a);
        const w = from.copy(origin).sub(a);
        const aa = ray.dot(ray);
        const bb = ray.dot(d);
        const cc = d.dot(d);
        const dd = ray.dot(w);
        const ee = d.dot(w);
        const den = aa * cc - bb * bb;
        let s = 0;
        let t = 0;
        if (den > 1e-12) {
            s = (bb * ee - cc * dd) / den;
            t = (aa * ee - bb * dd) / den;
        } else {
            t = cc > 0 ? ee / cc : 0;
        }
        t = Math.max(0, Math.min(1, t));
        // Back to the ray for the clamped point on the segment.
        work.copy(a).addScaledVector(d, t);
        s = Math.max(0, work.clone().sub(origin).dot(ray) / aa);
        const onray = origin.clone().addScaledVector(ray, s);
        return {distance: onray.distanceTo(work), along: s};
    };

    return {
        /**
         * Show new molecule data.
         *
         * @param {Object|null} next {atoms: [[id, el, x, y, z]], bonds: [[lo, hi, order]], ...}, or null for none.
         */
        setData: (next) => {
            data = next && typeof next === 'object' ? next : null;
            drawn = new Map();
            drawnBonds = [];
            (data && Array.isArray(data.atoms) ? data.atoms : []).forEach((row) => {
                if (drawn.size < MAX_ATOMS && Array.isArray(row) && row.length >= 5 && ELEMENT_DATA[row[1]]) {
                    drawn.set(Number(row[0]), {el: row[1], p: new THREE.Vector3(Number(row[2]), Number(row[3]), Number(row[4])),
                        r: 0});
                }
            });
            (data && Array.isArray(data.bonds) ? data.bonds : []).forEach((row) => {
                if (Array.isArray(row) && row.length >= 3) {
                    const [a, b, n] = row.map(Number);
                    if (drawn.has(a) && drawn.has(b) && a !== b && n >= 1 && n <= 3) {
                        drawnBonds.push({a, b, n});
                    }
                }
            });
            redraw();
        },

        /**
         * Ball and stick, or space filling.
         *
         * @param {string} next 'ball' or 'space'.
         */
        setStyle: (next) => {
            const value = next === 'space' ? 'space' : 'ball';
            if (value !== style) {
                style = value;
                redraw();
            }
        },

        /** @returns {string} The style on show: 'ball' or 'space'. */
        get style() {
            return style;
        },

        /**
         * Mark the picked atom or bond, and the atom held for joining.
         *
         * @param {number|null} id Atom id, or null for none.
         * @param {number[]|null} [bond] The picked bond's atoms, or null for none.
         * @param {number|null} [heldid] The held atom, or null for none.
         */
        setSelected: (id, bond = null, heldid = null) => {
            selected = id === null || id === undefined ? null : Number(id);
            pickedbond = bond;
            held = heldid;
            writeSelected();
        },

        /**
         * Shake the ring a little: what was asked cannot be done there.
         *
         * @param {number[]} side Which way, across the view: a unit vector in the piece's own frame.
         */
        shake: (side) => {
            shaking = performance.now();
            shakeside.set(side[0], side[1], side[2]);
        },

        /** Per frame: the shake. */
        tick: () => {
            if (!shaking) {
                return;
            }
            const t = (performance.now() - shaking) / SHAKE_TIME;
            writeSelected();
            if (t >= 1) {
                shaking = 0;
                return;
            }
            ring.position.addScaledVector(shakeside, Math.sin(t * Math.PI * 6) * SHAKE_REACH * (1 - t));
        },

        /**
         * What a ray points at: the nearest atom it passes through, else the nearest bond it passes close to.
         *
         * @param {Object} raycaster THREE.Raycaster (world frame).
         * @returns {{kind: 'atom', id: number}|{kind: 'bond', a: number, b: number}|null}
         */
        pick: (raycaster) => {
            if (drawn.size === 0 || !raycaster || !raycaster.ray) {
                return null;
            }
            group.updateWorldMatrix(true, false);
            inverse.copy(group.matrixWorld).invert();
            origin.copy(raycaster.ray.origin).applyMatrix4(inverse);
            ray.copy(raycaster.ray.direction).transformDirection(inverse);
            let best = null;
            let bestAlong = Infinity;
            drawn.forEach((atom, id) => {
                const along = work.copy(atom.p).sub(origin).dot(ray);
                if (along < 0) {
                    return;
                }
                const distance = origin.clone().addScaledVector(ray, along).distanceTo(atom.p);
                if (distance <= atom.r && along < bestAlong) {
                    bestAlong = along;
                    best = {kind: 'atom', id: id};
                }
            });
            if (best || style === 'space') {
                return best;
            }
            const reach = Math.max(BOND_PICK, STICK_RADIUS * MOL_SCALE * 1.5);
            drawnBonds.forEach(({a, b}) => {
                const hit = raySegment(drawn.get(a).p, drawn.get(b).p);
                if (hit.distance <= reach && hit.along < bestAlong) {
                    bestAlong = hit.along;
                    best = {kind: 'bond', a: Math.min(a, b), b: Math.max(a, b)};
                }
            });
            return best;
        },

        /**
         * The ball round the atoms as they are drawn, in the piece's frame.
         *
         * @returns {{centre: number[], radius: number}|null} null without atoms
         */
        sphere: () => sphereOf(drawn.values()),

        /**
         * The meshes drawn, for bounds and raycasting; the array is new each time.
         *
         * @returns {Object[]} THREE.InstancedMesh list.
         */
        meshes: () => [balls, sticks].filter((mesh) => mesh.count > 0),

        /** Remove everything from the scene and free its GPU buffers. */
        dispose: () => {
            parent.remove(group);
            [balls, sticks].forEach((mesh) => mesh.dispose());
            [ballGeometry, stickGeometry, ring.geometry].forEach((geometry) => geometry.dispose());
            [material, ring.material].forEach((m) => m.dispose());
            data = null;
            drawn = new Map();
            drawnBonds = [];
        },
    };
};
