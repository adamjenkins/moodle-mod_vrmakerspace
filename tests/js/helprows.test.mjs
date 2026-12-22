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
 * What the help panel says and when it is open (owner, 2026-12-22: "That's too many words, right?"): rows of a picture
 * or key caps and a few words, no paragraphs, with the how in words for screen readers; and More closes the help, which
 * otherwise covers the buttons More brings (Full screen among them).
 *
 * Run from the repository root: node --test tests/js/helprows.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGuide} from '../../amd/src/guide-lazy.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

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

/**
 * A studio with More, the "?" and the help panel, its guide running.
 *
 * @returns {{panel: Object, help: Object, more: Object, press: function(Object): void, guide: Object}}
 */
const studio = () => {
    const nowindow = {addEventListener: () => undefined, removeEventListener: () => undefined, setTimeout: () => 0,
        setInterval: () => 0, clearInterval: () => undefined, clearTimeout: () => undefined};
    globalThis.window = nowindow;
    globalThis.document = {cookie: '', createElement: () => element()};
    const root = element('mod_vrmakerspace-studio mod_vrmakerspace-basic');
    const panel = element('mod_vrmakerspace-helppanel d-none');
    const help = element();
    help.dataset.action = 'help';
    const more = element();
    more.dataset.action = 'moretools';
    const canvas = element();
    const key = (name, target) => {
        let stopped = false;
        root.sendEvent('keydown', {key: name, target, preventDefault: () => undefined, stopImmediatePropagation: () => {
            stopped = true;
        }});
        return stopped;
    };
    root.querySelector = (selector) => ({'[data-region="canvas"]': canvas, '[data-region="helppanel"]': panel, '[data-action="moretools"]': more,
        '.mod_vrmakerspace-helpbutton': help}[selector] || null);
    const guide = createGuide(root, {});
    return {panel, help, more, guide, key, canvas, press: (button) => root.send('click', button)};
};

test('More closes an open help, which would cover the buttons More brings', () => {
    const {panel, help, more, press} = studio();
    press(help);
    assert.equal(panel.classList.contains('d-none'), false, 'the "?" opens the help');
    press(more);
    assert.equal(panel.classList.contains('d-none'), true, 'the help is closed after More');
    assert.equal(help.attributes['aria-expanded'], 'false');
    press(help);
    assert.equal(panel.classList.contains('d-none'), false, 'the "?" opens it again with More on');
});

test('"?" on the 3D view opens and closes the help, and Escape there closes it before it reaches the tools', () => {
    const {panel, press, help, key, canvas} = studio();
    const stopped = key('?', canvas);
    assert.equal(stopped, true);
    assert.equal(panel.classList.contains('d-none'), false);
    assert.equal(key('Escape', canvas), true);
    assert.equal(panel.classList.contains('d-none'), true);
    assert.equal(key('Escape', canvas), false, 'with the help closed Escape is the tools\'');
    press(help);
    key('?', canvas);
    assert.equal(panel.classList.contains('d-none'), true);
});

test('the help can take the keyboard', () => {
    assert.match(template, /data-region="helppanel" role="dialog" tabindex="-1"/);
});

const template = read('templates/studio.mustache');
const words = Object.fromEntries([...read('lang/en/vrmakerspace.php').matchAll(/^\$string\['([^']+)'\] = '((?:\\.|[^'\\])*)';$/gm)]
    .map((match) => [match[1], match[2].replace(/\\'/g, "'")]));
const panel = template.slice(template.indexOf('data-region="helppanel"'), template.indexOf('data-region="hint"'));

/**
 * The rows of a part of the help: what the first cell shows, what it says to a screen reader only, and the label.
 *
 * @param {string} from Where the part starts, a string of the template.
 * @param {string} to Where it ends.
 * @returns {Array<{picture: string, how: string, label: string}>}
 */
const rows = (from, to) => {
    const start = panel.indexOf(from);
    assert.notEqual(start, -1, from);
    const part = panel.slice(start, panel.indexOf(to, start)).replace(/\{\{#str\}\} (\w+), mod_vrmakerspace \{\{\/str\}\}/g,
        (all, key) => {
            assert.ok(words[key], `the string ${key} exists`);
            return words[key];
        });
    return [...part.matchAll(/<tr[^>]*><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>|<li[^>]*>(.*?<\/span>) <span>(.*?)<\/span>/g)]
        .map((found) => [found[1] || found[3], found[2] || found[4]]).map(([picture, label]) => ({picture, label,
        how: (picture.match(/<span class="visually-hidden">(.*?)<\/span>/) || [])[1] || ''}));
};

test('the help has rows of a picture or keys and a few words, no paragraphs', () => {
    assert.doesNotMatch(panel, /<p[\s>]/);
    const parts = {molhelp: '</div>', vrhelp: '</table>', vrmodelhelp: '</table>', vrmolhelp: '</table>'};
    Object.entries(parts).forEach(([name, end]) => {
        const found = rows(`data-region="${name}"`, end);
        assert.ok(found.length >= 4 && found.length <= 9, `${name}: ${found.length} rows`);
        found.forEach(({picture, label}) => {
            assert.match(picture, /<svg|<kbd>/, `${name}: ${label}`);
            assert.ok(label.split(/[\s/]+/).length <= 5, `${name}: "${label}"`);
        });
    });
});

test('each picture says how in words for screen readers', () => {
    [['data-region="molhelp"', '</div>', 9], ['help_mouse', '{{#cansculpt}}', 13],
        ['data-region="vrmolhelp"', '</table>', 4]].forEach(([from, to, count]) => {
        const pictures = rows(from, to).filter(({picture}) => /<svg/.test(picture));
        assert.equal(pictures.length, count, from);
        pictures.forEach(({picture, how, label}) => {
            assert.match(picture, /<svg[^>]*aria-hidden="true"/, label);
            assert.ok(how, label);
        });
    });
});
