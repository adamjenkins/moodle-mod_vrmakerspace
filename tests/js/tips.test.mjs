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
 * Tests of the next-step tip (amd/src/guide-lazy.js): it goes by what is in the piece now, not by how the piece began.
 *
 * Run from the repository root: node --test tests/js/tips.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGuide, tipFor} from '../../amd/src/guide-lazy.js';

const NOTHING = {clay: false, shapes: false, molecule: false};
const CLAY = {...NOTHING, clay: true};
const SHAPES = {...NOTHING, shapes: true};
const MOLECULE = {...NOTHING, molecule: true};

/**
 * The tip for a piece that has not been changed in this visit.
 *
 * @param {string} method The way of making.
 * @param {Object|null} has What is in the piece now.
 * @param {Object} [more] Other parts of the state.
 * @returns {string}
 */
const tip = (method, has, more = {}) => tipFor({method, has, changes: 0, selected: 0, closed: false, ...more});

test('a piece that began empty and holds shapes is not called empty', () => {
    assert.equal(tip('sculpt', SHAPES, {emptystart: true}), 'claymesh');
    assert.equal(tip('model', SHAPES, {emptystart: true}), 'shapespick');
});

test('a piece that began with clay or a cube and holds nothing now is called empty', () => {
    assert.equal(tip('sculpt', NOTHING, {emptystart: false}), 'clayempty');
    assert.equal(tip('model', NOTHING, {emptystart: false}), 'shapesempty');
    assert.equal(tip('sculpt', NOTHING, {meshstart: true}), 'clayempty');
});

test('clay is there to drag on, also beside shapes', () => {
    assert.equal(tip('sculpt', CLAY, {emptystart: true}), 'clay');
    assert.equal(tip('sculpt', {...SHAPES, clay: true}, {emptystart: true}), 'clay');
});

test('no tip speaks of a shape or of an empty piece when there is only something else', () => {
    assert.equal(tip('model', CLAY, {emptystart: true}), '');
    assert.equal(tip('model', MOLECULE, {emptystart: true}), '');
    assert.equal(tip('sculpt', MOLECULE, {emptystart: true}), '');
});

test('no tip before the piece is loaded, and none in Molecules or once closed', () => {
    assert.equal(tip('sculpt', null), '');
    assert.equal(tip('model', null), '');
    assert.equal(tip('molecule', NOTHING), '');
    assert.equal(tip('sculpt', NOTHING, {closed: true}), '');
});

test('after a change or with something picked the tips go on as before', () => {
    assert.equal(tip('model', SHAPES, {selected: 1}), 'shapesact');
    assert.equal(tip('model', SHAPES, {selected: 1, changes: 1}), 'shapesdone');
    assert.equal(tip('sculpt', CLAY, {changes: 1}), 'claydone');
    assert.equal(tip('sculpt', CLAY, {changes: 100}), '');
});

/**
 * An element with just what createGuide uses of one.
 *
 * @param {string} classes Its classes.
 * @returns {Object}
 */
const element = (classes = '') => {
    const names = new Set(classes.split(' ').filter((name) => name));
    const listeners = {};
    const made = {
        dataset: {}, style: {setProperty: () => undefined}, attributes: {}, children: [], textContent: '',
        scrollHeight: 0, clientHeight: 0, scrollTop: 0,
        classList: {
            add: (...all) => all.forEach((name) => names.add(name)),
            remove: (...all) => all.forEach((name) => names.delete(name)),
            contains: (name) => names.has(name),
            toggle: (name, on = !names.has(name)) => (on ? names.add(name) : names.delete(name)),
        },
        setAttribute: (name, value) => {
            made.attributes[name] = value;
        },
        appendChild: (child) => made.children.push(child),
        addEventListener: (type, fn) => {
            listeners[type] = fn;
        },
        removeEventListener: () => undefined,
        contains: () => true,
        closest: () => made,
        querySelector: () => null,
        querySelectorAll: () => [],
        send: (type, target) => listeners[type]({target}),
        sendEvent: (type, event) => listeners[type](event),
    };
    return made;
};

test('the tip on the page follows the piece: empty, then a shape, then clay', () => {
    globalThis.window = {addEventListener: () => undefined, removeEventListener: () => undefined, setTimeout: () => 0,
        setInterval: () => 0, clearInterval: () => undefined, clearTimeout: () => undefined};
    globalThis.document = {cookie: '', createElement: () => element()};
    const root = element('mod_vrmakerspace-studio');
    const hint = element('d-none');
    hint.dataset.emptystart = '1';
    const spans = ['clay', 'clayempty', 'claymesh'].map((name) => {
        const span = element('d-none');
        span.dataset.hint = name;
        return span;
    });
    hint.querySelectorAll = () => spans;
    root.querySelector = (selector) => (selector === '[data-region="hint"]' ? hint : null);
    const shown = () => (hint.classList.contains('d-none') ? []
        : spans.filter((span) => !span.classList.contains('d-none')).map((span) => span.dataset.hint));
    let has = null;
    const guide = createGuide(root, {state: () => ({selected: 0, has})});
    guide.setMethod('sculpt');
    assert.deepEqual(shown(), [], 'nothing before the piece is loaded');
    [[NOTHING, 'clayempty'], [SHAPES, 'claymesh'], [{...SHAPES, clay: true}, 'clay']].forEach(([now, name]) => {
        has = now;
        guide.refresh();
        assert.deepEqual(shown(), [name]);
    });
});
