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
 * The help panel against the docked tool bar (owner, 2026-12-22: at 1600x900 the panel's title and its Mouse, Trackpad
 * and Touch headings were under the bar). Works out from styles.css where the panel's top and bottom come for a bar and
 * a 3D view of given heights, with the panel as tall as it may be: its top is below the bar, or, where there is too
 * little room for that, the panel is over the bar; it never leaves the view.
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const REM = 16;

/**
 * The rules of the stylesheet that always apply, and with phone those for a phone's width too, in order.
 *
 * @param {boolean} phone Whether the window is a phone's.
 * @returns {Array<{selectors: string[], body: string}>}
 */
const rules = (phone) => {
    const found = [];
    const walk = (text) => {
        let at = 0;
        while (at < text.length) {
            const open = text.indexOf('{', at);
            if (open === -1) {
                return;
            }
            let close = open + 1;
            for (let depth = 1; depth > 0; close++) {
                depth += {'{': 1, '}': -1}[text[close]] || 0;
            }
            const head = text.slice(at, open).trim();
            const body = text.slice(open + 1, close - 1);
            if (!head.startsWith('@')) {
                found.push({selectors: head.split(',').map((s) => s.trim()), body: body});
            } else if (phone && /^@media \(max-width: 575\.98px\)$/.test(head)) {
                walk(body);
            }
            at = close;
        }
    };
    walk(css);
    return found;
};

/**
 * The value of a property on the docked studio's own child (the help panel or the tool bar), by the cascade.
 *
 * @param {string} name 'helppanel' or 'toolbar'.
 * @param {string} property CSS property.
 * @param {boolean} phone Whether the window is a phone's.
 * @returns {string|null}
 */
const cascaded = (name, property, phone) => {
    const matches = new RegExp('^(\\.mod_vrmakerspace-(studio|docked))+ \\.mod_vrmakerspace-' + name + '$');
    let best = {weight: -1, value: null};
    rules(phone).forEach((rule) => rule.selectors.filter((s) => matches.test(s)).forEach((selector) => {
        const weight = selector.split('.').length;
        const value = rule.body.match(new RegExp('(?:^|[;\\s])' + property + '\\s*:\\s*([^;]+)'));
        if (value && weight >= best.weight) {
            best = {weight: weight, value: value[1].trim()};
        }
    }));
    return best.value;
};

/**
 * A CSS length in pixels.
 *
 * @param {string} value Such as 'calc(100% - 9rem)'.
 * @param {number} stage Height of the 3D view (px), what a percentage is of.
 * @param {number} bar Height of the tool bar (px).
 * @returns {number}
 */
const pixels = (value, stage, bar) => {
    const sum = value.replace(/var\(--mod-vrmakerspace-barheight[^)]*\)/g, String(bar))
        .replace(/calc\(/g, '(').replace(/\b(min|max)\(/g, 'Math.$1(')
        .replace(/([\d.]+)%/g, (all, n) => `(${n} * ${stage} / 100)`)
        .replace(/([\d.]+)rem/g, (all, n) => `(${n} * ${REM})`).replace(/([\d.]+)px/g, '$1');
    assert.match(sum, /^(Math\.(min|max)|[\d.\s()+*/,-])+$/, value);
    return Function(`return ${sum};`)();
};

/**
 * Where the panel is, at its tallest.
 *
 * @param {number} stage Height of the 3D view (px).
 * @param {number} bar Height of the tool bar (px).
 * @param {boolean} phone Whether the window is a phone's.
 * @returns {{top: number, bottom: number, height: number, bar: number, over: boolean}} Pixels from the view's top; bar is the bar's bottom.
 */
const place = (stage, bar, phone) => {
    const of = (property) => cascaded('helppanel', property, phone);
    const height = pixels(of('max-height'), stage, bar);
    const top = of('top') === 'auto' ? stage - pixels(of('bottom'), stage, bar) - height : pixels(of('top'), stage, bar);
    return {
        top: top,
        bottom: top + height,
        height: height,
        bar: pixels(cascaded('toolbar', 'top', phone), stage, bar) + bar,
        over: Number(of('z-index')) > Number(cascaded('toolbar', 'z-index', phone)),
    };
};

test('the help panel opens below the docked tool bar, however many rows the bar has', () => {
    // 630 px: the 3D view at 1600x900, where the molecule tools' bar is 120 px.
    [[630, 120, false], [630, 60, false], [800, 200, false], [628, 60, true], [628, 160, true]].forEach(([stage, bar, phone]) => {
        const at = place(stage, bar, phone);
        assert.ok(at.top >= at.bar, `${phone ? 'phone' : 'desktop'}, view ${stage}, bar ${bar}: the panel's top is at ` +
            `${at.top}, under the bar, which ends at ${at.bar}`);
    });
});

test('with little room under the bar the help panel still has over half of the view, over the bar', () => {
    [[288, 120, false], [630, 500, false], [352, 200, true], [628, 500, true]].forEach(([stage, bar, phone]) => {
        const at = place(stage, bar, phone);
        const where = `${phone ? 'phone' : 'desktop'}, view ${stage}, bar ${bar}: ${JSON.stringify(at)}`;
        assert.ok(at.height > stage / 2, where);
        assert.ok(at.top >= 0 && at.bottom <= stage, where);
        assert.ok(at.over, where);
    });
});

test('no rule hides the help itself, so the panel is not an empty title in Full screen', () => {
    const hiding = [false, true].flatMap((phone) => rules(phone)).filter((rule) => /display\s*:\s*none/.test(rule.body))
        .flatMap((rule) => rule.selectors).filter((selector) => /\.mod_vrmakerspace-help$/.test(selector));
    assert.deepEqual(hiding, []);
});
