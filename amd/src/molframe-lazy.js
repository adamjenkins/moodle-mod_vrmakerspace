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
 * A molecule hovers in the air: how far the view stands from it, and how the view follows while the molecule grows.
 *
 * No three.js here (its world comes in as numbers), so that node --test loads it.
 *
 * @module     mod_vrmakerspace/molframe-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * How much of the view's free height the ball round a molecule takes. The molecule itself, seldom as high as its ball,
 * then takes about two thirds, and none of it is ever cut off, however it is turned.
 */
export const FILL = 0.8;

/** The most of the view's width it takes, where the view is narrow (a phone held upright). */
export const WIDTH_FILL = 0.9;

/** A smaller molecule is framed as if it had this radius (m), so that one atom does not fill the view. */
export const MIN_RADIUS = 0.06;

/** How softly the view follows: the time (s) in which it covers about two thirds of the way. */
const FOLLOW_TIME = 0.5;

/** The view starts to follow when it is off by this much of its distance, and then goes all the way … */
const START = 0.08;

/** … to within this much. */
const STOP = 0.004;

/** The view's distance or its middle changed by more than this much of the distance: the student did it. */
const OWN = 0.002;

/** With less motion asked for, the view moves only when the molecule needs this many times the distance. */
const STILL_LIMIT = 1.35;

/**
 * The ball round some atoms.
 *
 * @param {Iterable} atoms {p: {x, y, z}, r: drawn radius}.
 * @returns {{centre: number[], radius: number}|null} null without atoms
 */
export const sphereOf = (atoms) => {
    const list = Array.from(atoms);
    if (!list.length) {
        return null;
    }
    const centre = ['x', 'y', 'z'].map((axis) => (Math.min(...list.map(({p, r}) => p[axis] - r))
        + Math.max(...list.map(({p, r}) => p[axis] + r))) / 2);
    const radius = Math.max(...list.map(({p, r}) => Math.hypot(p.x - centre[0], p.y - centre[1], p.z - centre[2]) + r));
    return {centre: centre, radius: radius};
};

/**
 * How far the camera stands from a molecule's middle, so that the ball round it takes FILL of the free height.
 *
 * @param {number} radius Of the ball round it (m).
 * @param {number} fov The camera's vertical field of view (degrees).
 * @param {number} aspect The view's width by its height.
 * @param {number} visible The part of the height that nothing covers (0..1).
 * @returns {number} Metres.
 */
export const hoverDistance = (radius, fov, aspect, visible) => {
    const share = Math.min(FILL * visible, WIDTH_FILL * aspect) * Math.tan(fov * Math.PI / 360);
    return Math.max(radius, MIN_RADIUS) * Math.sqrt(1 + 1 / share ** 2);
};

/**
 * Follow a molecule with the view: softly, not at every small change, and never against the student, whose own zoom or
 * slide keeps the view as they set it until reset().
 *
 * @param {Object} [options]
 * @param {boolean} [options.still] Less motion was asked for.
 * @returns {Object} {step(dt, view, goal, hold), reset()}
 */
export const createFollow = ({still = false} = {}) => {
    let last = null;
    let own = false;
    let moving = false;
    const apart = (a, b) => Math.max(Math.abs(a.distance - b.distance),
        Math.hypot(a.target[0] - b.target[0], a.target[1] - b.target[1], a.target[2] - b.target[2])) / a.distance;
    const copy = (view) => ({distance: view.distance, target: Array.from(view.target)});
    return {
        /**
         * One frame.
         *
         * @param {number} dt Seconds since the last one.
         * @param {Object} view Where the view is: {distance, target: [x, y, z]}.
         * @param {Object} goal Where it should be, the same way.
         * @param {boolean} hold Whether the student holds something: nothing moves then.
         * @returns {Object|null} Where to put the view, or null to leave it.
         */
        step: (dt, view, goal, hold) => {
            if (last && !own && apart(view, last) > OWN) {
                own = true;
            }
            last = copy(view);
            if (own || hold) {
                moving = false;
                return null;
            }
            const off = apart(view, goal);
            if (still) {
                if (goal.distance < view.distance * STILL_LIMIT) {
                    return null;
                }
                last = copy(goal);
                return copy(goal);
            }
            moving = moving ? off > STOP : off > START;
            if (!moving) {
                return null;
            }
            const part = 1 - Math.exp(-Math.min(dt, 0.1) / FOLLOW_TIME);
            last = {distance: view.distance + (goal.distance - view.distance) * part,
                target: view.target.map((value, axis) => value + (goal.target[axis] - value) * part)};
            return copy(last);
        },

        /** A new molecule, or the way of making has just been chosen: the view may follow again. */
        reset: () => {
            last = null;
            own = false;
            moving = false;
        },
    };
};
