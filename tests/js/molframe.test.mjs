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
 * A molecule hovers: how far the view stands from it, and how it follows while the molecule grows
 * (mod_vrmakerspace/molframe-lazy).
 *
 * Run from the repository root: node --test tests/js/molframe.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FILL, MIN_RADIUS, WIDTH_FILL, createFollow, hoverDistance, sphereOf} from '../../amd/src/molframe-lazy.js';

const rad = (degrees) => degrees * Math.PI / 180;

/** How much of the picture's height a ball of this radius takes at this distance. */
const share = (radius, distance, fov) => radius / Math.sqrt(distance ** 2 - radius ** 2) / Math.tan(rad(fov / 2));

test('the ball round the molecule takes the same part of the height, whatever its size, and always fits', () => {
    [0.07, 0.15, 0.4].forEach((radius) => {
        assert.ok(Math.abs(share(radius, hoverDistance(radius, 50, 16 / 9, 1), 50) - FILL) < 1e-9);
    });
    assert.ok(FILL < 1 && WIDTH_FILL < 1);
});

test('on a phone held upright the width decides, and under the tool bar only the free height counts', () => {
    const upright = hoverDistance(0.1, 50, 0.5, 1);
    assert.ok(Math.abs(share(0.1, upright, 50) - WIDTH_FILL * 0.5) < 1e-9);
    assert.ok(Math.abs(share(0.1, hoverDistance(0.1, 50, 2, 0.6), 50) - FILL * 0.6) < 1e-9);
});

test('one atom does not fill the view: a small molecule is framed as if it were bigger', () => {
    assert.equal(hoverDistance(0.01, 50, 2, 1), hoverDistance(MIN_RADIUS, 50, 2, 1));
});

test('the ball round the atoms holds every one of them, with its radius', () => {
    const atoms = [{p: {x: 0, y: 0, z: 0}, r: 0.02}, {p: {x: 0.1, y: 0, z: 0}, r: 0.01}];
    const {centre, radius} = sphereOf(atoms);
    atoms.forEach(({p, r}) => assert.ok(Math.hypot(p.x - centre[0], p.y - centre[1], p.z - centre[2]) + r <= radius + 1e-12));
    assert.ok(radius < 0.08);
    assert.equal(sphereOf([]), null);
});

/** Follow a goal for some seconds at 60 frames a second, as the studio does. */
const run = (follow, view, goal, seconds, {hold = false, seen = () => null} = {}) => {
    for (let n = 0; n < seconds * 60; n++) {
        const next = follow.step(1 / 60, view, goal, hold);
        if (next) {
            seen(Math.abs(next.distance / view.distance - 1));
            view.distance = next.distance;
            view.target = next.target;
        }
    }
    return view;
};
const start = () => ({distance: 0.6, target: [0, 0, 0]});

test('the view comes closer or goes back softly: it arrives, and no frame jumps', () => {
    const follow = createFollow();
    let most = 0;
    const seen = (change) => {
        most = Math.max(most, change);
    };
    const view = run(follow, start(), {distance: 0.3, target: [0.05, 0, 0]}, 4, {seen});
    assert.ok(Math.abs(view.distance - 0.3) < 0.003 && Math.abs(view.target[0] - 0.05) < 0.001);
    run(follow, view, {distance: 0.5, target: [0, 0, 0]}, 4, {seen});
    assert.ok(Math.abs(view.distance - 0.5) < 0.005);
    assert.ok(most > 0 && most < 0.04, String(most));
});

test('a small change of the molecule does not move the view at all', () => {
    const follow = createFollow();
    const view = run(follow, start(), {distance: 0.3, target: [0, 0, 0]}, 5);
    const before = view.distance;
    run(follow, view, {distance: 0.31, target: [0.002, 0, 0]}, 1);
    assert.equal(view.distance, before);
});

test('after the student has zoomed the view is theirs, until a new molecule', () => {
    const follow = createFollow();
    const view = run(follow, start(), {distance: 0.3, target: [0, 0, 0]}, 4);
    view.distance = 0.2;
    run(follow, view, {distance: 0.6, target: [0.1, 0, 0]}, 2);
    assert.deepEqual(view, {distance: 0.2, target: view.target});
    follow.reset();
    run(follow, view, {distance: 0.6, target: [0.1, 0, 0]}, 4);
    assert.ok(Math.abs(view.distance - 0.6) < 0.006);
});

test('a zoom in the middle of a move ends it, and so does sliding the view', () => {
    const zoomed = createFollow();
    const one = run(zoomed, start(), {distance: 0.3, target: [0, 0, 0]}, 0.3);
    one.distance *= 1.2;
    const at = one.distance;
    run(zoomed, one, {distance: 0.3, target: [0, 0, 0]}, 1);
    assert.equal(one.distance, at);
    const slid = createFollow();
    const two = run(slid, start(), {distance: 0.3, target: [0, 0, 0]}, 4);
    two.target = [0.05, 0, 0];
    run(slid, two, {distance: 0.5, target: [0, 0, 0]}, 1);
    assert.deepEqual(two.target, [0.05, 0, 0]);
});

test('nothing moves under a pressed pointer', () => {
    const view = run(createFollow(), start(), {distance: 0.3, target: [0, 0, 0]}, 1, {hold: true});
    assert.equal(view.distance, 0.6);
});

test('with less motion asked for, the view stays unless the molecule no longer fits, then it is there at once', () => {
    const follow = createFollow({still: true});
    const view = run(follow, {distance: 0.35, target: [0, 0, 0]}, {distance: 0.4, target: [0, 0, 0]}, 1);
    assert.equal(view.distance, 0.35);
    const next = follow.step(1 / 60, view, {distance: 0.7, target: [0, 0, 0]}, false);
    assert.equal(next.distance, 0.7);
});
