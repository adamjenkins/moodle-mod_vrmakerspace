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
 * The studio toolbar (templates/studio.mustache): the method switch, the Sculpt panel (tool buttons
 * with aria-pressed, the mirror switch, the shape tools' shape and letters, shown while a shape tool is
 * chosen, brush size and strength sliders), the Model panel (select modes and commands, the shapes menu,
 * tools, axis lock, segments, one-shot commands, the confirmation of Turn into clay), the Molecules panel (the
 * tray of elements, bond orders, Add hydrogens, Delete atom, ball and stick or space filling, the live formula and
 * the task line), undo and redo, save now, the export menu (with the flat base for 3D printing), Enter VR, full
 * screen, the Tutorial button (tutorial mode only), the keyboard help of the method in use, and the status region
 * (a polite live region) with the connection state and the latest message.
 *
 * The formula is drawn by ChemJax where filter_chemjax is active (the RELATIONS.md placeholder, then
 * notifyFilterContentUpdated), otherwise as plain text with the counts in <sub>, built from DOM nodes.
 *
 * The toolbar only binds to the markup the template rendered; every label comes from the template
 * or from the strings the studio loaded.
 *
 * @module     mod_vrmakerspace/toolbar-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import Log from 'core/log';
import {notifyFilterContentUpdated} from 'core_filters/events';
import {segmentsLabelKey} from 'mod_vrmakerspace/guide-lazy';
import {formulaLabel, formulaParts, targetStatus} from 'mod_vrmakerspace/moltools-lazy';
import {cssColour, darkElement} from 'mod_vrmakerspace/molinput-lazy';
import {liftMenu as liftMenuInto} from 'mod_vrmakerspace/menuhost-lazy';

/** The methods there are. */
const METHODS = ['sculpt', 'model', 'molecule'];

/**
 * Find one element of the studio by its data-region.
 *
 * @param {HTMLElement} root Studio root.
 * @param {string} name Region name.
 * @returns {HTMLElement|null}
 */
const region = (root, name) => root.querySelector(`[data-region="${name}"]`);

/**
 * Show or hide an element.
 *
 * @param {HTMLElement|null} element The element.
 * @param {boolean} visible Whether it is shown.
 */
const show = (element, visible) => {
    if (element) {
        element.classList.toggle('d-none', !visible);
    }
};

/**
 * Show which of a set of buttons is the chosen one.
 *
 * @param {HTMLElement} root Studio root.
 * @param {string} action The buttons' data-action.
 * @param {Function} isChosen Takes a button, returns whether it is the chosen one.
 */
const press = (root, action, isChosen) => {
    root.querySelectorAll(`[data-action="${action}"]`).forEach((button) => {
        const pressed = !!isChosen(button);
        button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
        button.classList.toggle('active', pressed);
    });
};

/**
 * Base64 of a text's UTF-8 bytes, as filter_chemjax writes data-chemjax.
 *
 * @param {string} text The text.
 * @returns {string}
 */
const base64 = (text) => {
    let binary = '';
    new TextEncoder().encode(String(text)).forEach((byte) => {
        binary += String.fromCharCode(byte);
    });
    return window.btoa(binary);
};

/**
 * A formula as DOM nodes: a ChemJax placeholder, or plain text with the counts in <sub>.
 *
 * @param {string} formula Hill formula, such as 'C2H6O'.
 * @param {string|null} notation ChemJax notation of the structure, or null to use the formula.
 * @param {boolean} chemjax Whether ChemJax draws it.
 * @returns {HTMLElement}
 */
export const formulaNode = (formula, notation, chemjax) => {
    const span = document.createElement('span');
    if (chemjax) {
        // Inside \( \): a bare \cjx{} is display maths, a centred block that would break the line (filter_chemjax engine.js
        // segment()).
        const source = '\\(\\cjx{' + (notation || formulaLabel(formula)) + '}\\)';
        span.className = 'filter-chemjax-formula';
        span.dataset.chemjax = base64(source);
        span.textContent = source;
        return span;
    }
    span.className = 'mod_vrmakerspace-formula';
    formulaParts(formula).forEach((part) => {
        if (part.sub) {
            const sub = document.createElement('sub');
            sub.textContent = part.text;
            span.appendChild(sub);
        } else {
            span.appendChild(document.createTextNode(part.text));
        }
    });
    return span;
};

/**
 * Put a string into an element, with a node in place of its {$a}.
 *
 * @param {HTMLElement} element The element; what it held goes.
 * @param {string} template The string.
 * @param {Node|string} value The node, or text, for {$a}.
 */
export const fillNodes = (element, template, value) => {
    element.textContent = '';
    const pieces = String(template || '').split('{$a}');
    pieces.forEach((piece, n) => {
        if (piece !== '') {
            element.appendChild(document.createTextNode(piece));
        }
        if (n < pieces.length - 1) {
            element.appendChild(typeof value === 'string' ? document.createTextNode(value) : value.cloneNode(true));
        }
    });
};

/**
 * Bind the toolbar.
 *
 * @param {HTMLElement} root Studio root element.
 * @param {Object} options {strings, tools (null when read-only), handlers: {save(), exportModel(format, {print: {base}}),
 *     vr(), fullscreen(), method(name), addShape(shape), selectLoop(), askBake(), confirmBake(), cancelBake(), tutorial(),
 *     molStyle(style)}}
 * @returns {Object} {refresh(), setTools(tools), setModel(model), setMolecules(mol, {target, chemjax}),
 *     showMolecule(data), setMethods(names), setMethod(name), setOpenEdges(count), showBakeConfirm(visible),
 *     setStatus(text), message(text, timeout), setVr(available, active), setFullscreen(active), setSaving(saving),
 *     setSaveAllowed(allowed), setTutorial(open), dispose()}
 */
export const createToolbar = (root, options) => {
    const strings = options.strings || {};
    let tools = options.tools || null;
    /** @type {Object|null} the modelling tools, in an activity that has the Model method */
    let model = null;
    /** @type {Object|null} the molecule tools, in an activity that has the Molecules method */
    let mol = null;
    /** The teacher's molecule target (config.moltarget), and whether ChemJax draws formulas. */
    let moltarget = '';
    let chemjax = false;
    let molstyle = 'ball';
    /** What the formula and task regions show now, so they are only written when it changes. */
    let molshown = null;
    let method = 'sculpt';
    let vravailable = false;
    const handlers = options.handlers || {};
    const size = region(root, 'size');
    const strength = region(root, 'strength');
    const statustext = region(root, 'statustext');
    const messagetext = region(root, 'message');
    const vrbutton = root.querySelector('[data-action="vr"]');
    const fullbutton = root.querySelector('[data-action="fullscreen"]');
    const tutorialbutton = root.querySelector('[data-action="tutorial"]');
    const savebutton = root.querySelector('[data-action="save"]');
    const undobutton = root.querySelector('[data-action="undo"]');
    const redobutton = root.querySelector('[data-action="redo"]');
    const vrhelp = region(root, 'vrhelp');
    const mirrorbutton = root.querySelector('[data-action="mirror"]');
    const shapeoptions = region(root, 'shapeoptions');
    const shapeselect = region(root, 'shape');
    const textinput = region(root, 'text');
    const textfield = region(root, 'textfield');
    const methodswitch = region(root, 'methodswitch');
    const sculptpanel = region(root, 'sculptpanel');
    const modelpanel = region(root, 'modelpanel');
    const sculpthelp = region(root, 'sculpthelp');
    const modelhelp = region(root, 'modelhelp');
    const vrmodelhelp = region(root, 'vrmodelhelp');
    const segments = region(root, 'segments');
    const segmentsbox = region(root, 'segmentsbox');
    const segmentslabel = region(root, 'segmentslabel');
    const openedges = region(root, 'openedges');
    const bakeconfirm = region(root, 'bakeconfirm');
    const molpanel = region(root, 'molpanel');
    const molhelp = region(root, 'molhelp');
    const vrmolhelp = region(root, 'vrmolhelp');
    const molformula = region(root, 'molformula');
    const moltask = region(root, 'moltask');
    const moltasktarget = region(root, 'moltasktarget');
    const moltaskstate = region(root, 'moltaskstate');
    const moltaskhint = region(root, 'moltaskhint');
    const printbase = region(root, 'exportprintbase');
    // The export menu goes to the page's body while it is open: on the docked tool bar, backdrop-filter makes the bar the
    // containing block of the menu's fixed position, so the menu landed off by the bar's corner, and the bar's overflow
    // cut it off out of sight. When the studio fills the screen it goes into the studio instead
    // (mod_vrmakerspace/menuhost-lazy).
    const exporttoggle = region(root, 'exportmenu');
    const exportmenu = exporttoggle ? exporttoggle.nextElementSibling : null;
    const exporthome = exportmenu ? exportmenu.parentNode : null;
    const printbasebox = region(root, 'exportprintbasebox');
    const exportsdf = region(root, 'exportsdf');
    let messagetimer = null;
    let saving = false;
    let saveallowed = true;

    /**
     * Run a handler, logging a failure.
     *
     * @param {string} name Handler name.
     * @param {...*} args Arguments.
     */
    const run = (name, ...args) => {
        if (typeof handlers[name] !== 'function') {
            return;
        }
        try {
            const result = handlers[name](...args);
            if (result && typeof result.catch === 'function') {
                result.catch((error) => Log.debug(error));
            }
        } catch (e) {
            Log.debug(e);
        }
    };

    /** The Select commands of the Model panel: data-select -> what it does. */
    const SELECT_COMMANDS = {
        all: () => model.selectAll(),
        none: () => model.selectNone(),
        linked: () => model.selectLinked(),
        loop: () => run('selectLoop'),
    };

    /** The Model panel's buttons: data-action -> what a click does. */
    const MODEL_ACTIONS = {
        selectmode: (button) => model.setSelectMode(button.dataset.mode),
        select: (button) => {
            if (SELECT_COMMANDS[button.dataset.select]) {
                SELECT_COMMANDS[button.dataset.select]();
            }
        },
        modelaction: (button) => model.setAction(button.dataset.tool),
        axis: (button) => model.setAxis(button.dataset.axis === 'free' ? null : button.dataset.axis),
        oneshot: (button) => {
            if (button.dataset.oneshot === 'bake') {
                run('askBake');
            } else {
                model.runOneShot(button.dataset.oneshot);
            }
        },
        addshape: (button) => run('addShape', button.dataset.shape),
        bakeconfirm: () => run('confirmBake'),
        bakecancel: () => run('cancelBake'),
    };

    /** The Molecules panel's buttons: data-action -> what a click does. */
    const MOL_ACTIONS = {
        molelement: (button) => mol.pressElement(button.dataset.element),
        molorder: (button) => mol.setOrder(Number(button.dataset.order)),
        molfill: () => mol.fill(),
        moldelete: () => mol.removePicked(),
        molstyle: (button) => {
            molstyle = button.dataset.style === 'space' ? 'space' : 'ball';
            run('molStyle', molstyle);
            refreshMol();
        },
    };

    /**
     * Whether a tool gesture is going on: nothing changes under it, undo included.
     *
     * @returns {boolean}
     */
    const busy = () => !!(model && model.active);

    /** The buttons that work the tools: data-action -> what a click does. */
    const TOOL_ACTIONS = {
        tool: (button) => tools.setTool(button.dataset.tool),
        undo: () => {
            if (!busy()) {
                tools.undo();
            }
        },
        redo: () => {
            if (!busy()) {
                tools.redo();
            }
        },
        mirror: () => tools.setMirror(!tools.mirror),
    };

    /**
     * Clicks anywhere in the toolbar.
     *
     * @param {MouseEvent} event The event.
     */
    const onClick = (event) => {
        const button = event.target.closest('[data-action]');
        const inmenu = exportmenu && exportmenu.contains(button);
        if (!button || !(root.contains(button) || inmenu) || button.disabled) {
            return;
        }
        const action = button.dataset.action;
        if (MOL_ACTIONS[action]) {
            if (mol) {
                MOL_ACTIONS[action](button);
            }
            return;
        }
        if (MODEL_ACTIONS[action]) {
            if (model && !busy()) {
                MODEL_ACTIONS[action](button);
            }
            return;
        }
        if (TOOL_ACTIONS[action]) {
            if (tools) {
                TOOL_ACTIONS[action](button);
            }
            return;
        }
        switch (action) {
            case 'method':
                run('method', button.dataset.method);
                break;
            case 'save':
                run('save');
                break;
            case 'export':
                event.preventDefault();
                run('exportModel', button.dataset.format, {print: {base: !!(printbase && printbase.checked)}});
                break;
            case 'vr':
                run('vr');
                break;
            case 'fullscreen':
                run('fullscreen');
                break;
            case 'tutorial':
                run('tutorial');
                break;
            default:
                break;
        }
    };

    /**
     * Slider changes.
     *
     * @param {Event} event The event.
     */
    const onInput = (event) => {
        if (event.target === segments) {
            const value = Number(segments.value);
            if (model && segments.value !== '' && Number.isInteger(value)) {
                model.setSegments(value);
            }
            return;
        }
        if (!tools) {
            return;
        }
        if (event.target === size) {
            tools.setSize(Number(size.value) / 1000);
        } else if (event.target === strength) {
            tools.setStrength(Number(strength.value) / 100);
        } else if (event.target === shapeselect) {
            tools.setShape(shapeselect.value);
        } else if (event.target === textinput) {
            tools.setText(textinput.value);
        }
    };

    /**
     * A click on the flat base option stays in the export menu: the menu does not close under it.
     *
     * @param {MouseEvent} event The event.
     */
    const keepMenuOpen = (event) => {
        event.stopPropagation();
    };

    /** Lift the export menu out of the tool bar as it opens (before Bootstrap places it). */
    const liftMenu = () => {
        liftMenuInto(exportmenu, root, document);
    };

    /** Put the export menu back in the tool bar once it has closed. */
    const lowerMenu = () => {
        exporthome.appendChild(exportmenu);
    };

    root.addEventListener('click', onClick);
    if (exportmenu) {
        exportmenu.addEventListener('click', onClick);
        exporttoggle.addEventListener('show.bs.dropdown', liftMenu);
        exporttoggle.addEventListener('hidden.bs.dropdown', lowerMenu);
    }
    if (printbasebox) {
        printbasebox.addEventListener('click', keepMenuOpen);
    }
    // The tray's buttons wear their elements' colours.
    root.querySelectorAll('[data-action="molelement"]').forEach((button) => {
        button.style.setProperty('--mod-vrmakerspace-element', cssColour(button.dataset.element));
        button.classList.toggle('mod_vrmakerspace-moldark', darkElement(button.dataset.element));
    });
    // On the root, not the toolbar: on a phone the tools move into the tray over the 3D view (mod_vrmakerspace/guide-lazy).
    root.addEventListener('input', onInput);

    /** Show the modelling tools' state: select mode, tool, axis lock and segments. */
    const refreshModel = () => {
        if (!model) {
            return;
        }
        press(root, 'selectmode', (button) => button.dataset.mode === model.selectMode);
        press(root, 'modelaction', (button) => button.dataset.tool === model.action);
        press(root, 'axis', (button) => button.dataset.axis === (model.axis || 'free'));
        if (segmentsbox) {
            // The number box only shows where it does something a person can see: Round off and Add ring always, the
            // detail of new shapes only with all the tools; its label says what it counts.
            const key = segmentsLabelKey(model.action);
            const basic = root.classList.contains('mod_vrmakerspace-basic');
            show(segmentsbox, key !== 'shape' || !basic);
            if (segmentslabel && segmentslabel.dataset[key]) {
                segmentslabel.textContent = segmentslabel.dataset[key];
            }
        }
        if (segments) {
            // Bevel, Loop cut and the shapes each have their own range.
            const range = model.segmentRange();
            segments.min = String(range.min);
            segments.max = String(range.max);
            if (document.activeElement !== segments) {
                segments.value = String(model.segments);
            }
        }
    };

    /** Show the molecule tools' state: the armed element, the bond order, the style and whether Delete can act. */
    function refreshMol() {
        press(root, 'molstyle', (button) => button.dataset.style === molstyle);
        if (!mol) {
            return;
        }
        press(root, 'molelement', (button) => mol.armed && button.dataset.element === mol.element);
        press(root, 'molorder', (button) => Number(button.dataset.order) === mol.order);
        root.querySelectorAll('[data-action="moldelete"]').forEach((button) => {
            button.disabled = mol.selected === null && !mol.bondPicked;
        });
    }

    /**
     * Show the task for new molecule data: the target, what is built so far and what is still missing.
     *
     * @param {string} formula The formula built so far, '' for none.
     * @param {Object} status The target's status (targetStatus), with a target.
     * @returns {HTMLElement[]} The elements a formula was drawn in.
     */
    const showTask = (formula, status) => {
        const drawn = [];
        if (moltasktarget) {
            fillNodes(moltasktarget, strings.moltask, formulaNode(status.target, null, chemjax));
            drawn.push(moltasktarget);
        }
        if (moltaskstate) {
            if (formula === '') {
                moltaskstate.textContent = '';
            } else {
                fillNodes(moltaskstate, status.match ? strings.moltask_done : strings.moltask_notyet,
                    formulaNode(formula, null, chemjax));
                drawn.push(moltaskstate);
            }
            moltaskstate.classList.toggle('mod_vrmakerspace-moldone', status.match);
        }
        if (moltaskhint) {
            const hints = [];
            if (status.components > 1) {
                hints.push(String(strings.moltask_parts || '').split('{$a}').join(String(status.components)));
            }
            if (status.free > 0) {
                hints.push(String(strings.molfree || '').split('{$a}').join(String(status.free)));
            }
            moltaskhint.textContent = status.match ? '' : hints.join(' ');
        }
        return drawn;
    };

    /**
     * Show the formula and the task for new molecule data.
     *
     * @param {Object|null} data The engine's molecule data.
     */
    const showMolecule = (data) => {
        const formula = data && typeof data.formula === 'string' ? data.formula : '';
        const notation = data && typeof data.notation === 'string' && data.notation ? data.notation : null;
        const status = targetStatus(data, moltarget);
        const key = JSON.stringify([formula, notation, status.target, status.match, status.components, status.free]);
        if (key === molshown) {
            return;
        }
        molshown = key;
        if (exportsdf) {
            exportsdf.hidden = formula === '';
        }
        const drawn = [];
        if (molformula) {
            if (formula === '') {
                molformula.textContent = strings.molempty || '';
            } else {
                fillNodes(molformula, strings.molformula, formulaNode(formula, notation, chemjax));
                drawn.push(molformula);
            }
        }
        show(moltask, !!status.target);
        if (status.target) {
            drawn.push(...showTask(formula, status));
        }
        if (chemjax && drawn.length) {
            try {
                notifyFilterContentUpdated(drawn);
            } catch (e) {
                Log.debug(e);
            }
        }
    };

    /** Show the tools' state: pressed tool, sliders, undo and redo. */
    const refresh = () => {
        refreshModel();
        refreshMol();
        if (!tools) {
            return;
        }
        press(root, 'tool', (button) => button.dataset.tool === tools.tool);
        if (size && document.activeElement !== size) {
            size.value = String(Math.round(tools.size * 1000));
        }
        if (strength && document.activeElement !== strength) {
            strength.value = String(Math.round(tools.strength * 100));
        }
        if (undobutton) {
            undobutton.disabled = !tools.canUndo();
        }
        if (redobutton) {
            redobutton.disabled = !tools.canRedo();
        }
        if (mirrorbutton) {
            mirrorbutton.setAttribute('aria-pressed', tools.mirror ? 'true' : 'false');
            mirrorbutton.classList.toggle('active', tools.mirror);
        }
        const shapetool = tools.tool === 'shape' || tools.tool === 'cutshape';
        show(shapeoptions, shapetool);
        if (shapeselect && document.activeElement !== shapeselect) {
            shapeselect.value = tools.shape;
        }
        show(textfield, shapetool && tools.shape === 'text');
        if (textinput && document.activeElement !== textinput) {
            textinput.value = tools.text;
        }
    };

    /** Show the panel and the keyboard help of the method in use. */
    const refreshMethod = () => {
        const modelling = method === 'model';
        const sculpting = method === 'sculpt';
        const molecules = method === 'molecule';
        press(root, 'method', (button) => button.dataset.method === method);
        show(sculptpanel, sculpting);
        show(modelpanel, modelling);
        show(molpanel, molecules);
        show(sculpthelp, sculpting);
        show(modelhelp, modelling);
        show(molhelp, molecules);
        show(vrhelp, vravailable && sculpting);
        show(vrmodelhelp, vravailable && modelling);
        show(vrmolhelp, vravailable && molecules);
        show(openedges, modelling && !!openedges && openedges.textContent !== '');
    };

    /** Enable the save button when saving is allowed and none is running. */
    const refreshSave = () => {
        if (savebutton) {
            savebutton.disabled = saving || !saveallowed;
        }
    };

    refresh();
    refreshSave();
    refreshMethod();

    return {
        refresh: refresh,

        /**
         * Bind the tools once the session has started.
         *
         * @param {Object|null} value Tools, or null when read-only.
         */
        setTools: (value) => {
            tools = value || null;
            refresh();
        },

        /**
         * Bind the modelling tools once the session has started.
         *
         * @param {Object|null} value Modelling tools, or null when the activity or the viewer has none.
         */
        setModel: (value) => {
            model = value || null;
            refresh();
        },

        /**
         * Bind the molecule tools once the session has started.
         *
         * @param {Object|null} value Molecule tools, or null when the activity or the viewer has none.
         * @param {Object} [settings] {target: config.moltarget, chemjax: whether ChemJax draws formulas}
         */
        setMolecules: (value, settings) => {
            mol = value || null;
            moltarget = settings && typeof settings.target === 'string' ? settings.target : '';
            chemjax = !!(settings && settings.chemjax);
            molshown = null;
            refresh();
            showMolecule(mol ? mol.data : null);
        },

        showMolecule: showMolecule,

        /**
         * Show the molecule's style as chosen (when VR changes it).
         *
         * @param {string} style 'ball' or 'space'.
         */
        setMolStyle: (style) => {
            molstyle = style === 'space' ? 'space' : 'ball';
            refreshMol();
        },

        /**
         * Say which methods the activity allows: the switch only shows when there is a choice.
         *
         * @param {string[]} names Some of 'sculpt', 'model' and 'molecule'.
         */
        setMethods: (names) => {
            const list = Array.isArray(names) ? names : [];
            show(methodswitch, list.length > 1);
        },

        /**
         * Show a method as the one in use.
         *
         * @param {string} name 'sculpt', 'model' or 'molecule'.
         */
        setMethod: (name) => {
            method = METHODS.includes(name) ? name : 'sculpt';
            refreshMethod();
        },

        /**
         * Show how many open edges the mesh has (Model method only). Not in the live region: the number
         * changes while people work.
         *
         * @param {number} count Open edges.
         */
        setOpenEdges: (count) => {
            if (!openedges) {
                return;
            }
            const text = count > 0 ? String(strings.modelopenedges || '').split('{$a}').join(String(count)) : '';
            if (openedges.textContent !== text) {
                openedges.textContent = text;
                refreshMethod();
            }
        },

        /**
         * Show or hide the confirmation of Turn into clay, moving the focus into it.
         *
         * @param {boolean} visible Whether it shows.
         */
        showBakeConfirm: (visible) => {
            show(bakeconfirm, visible);
            if (visible && bakeconfirm) {
                const button = bakeconfirm.querySelector('[data-action="bakeconfirm"]');
                if (button) {
                    button.focus();
                }
            }
        },

        /**
         * Whether the confirmation of Turn into clay shows.
         *
         * @returns {boolean}
         */
        bakeConfirmShown: () => !!bakeconfirm && !bakeconfirm.classList.contains('d-none'),

        /**
         * Show the connection state.
         *
         * @param {string} text Status text.
         */
        setStatus: (text) => {
            if (statustext) {
                statustext.textContent = text || '';
            }
        },

        /**
         * Show a message, optionally only for a while.
         *
         * @param {string} text The message ('' clears it).
         * @param {number} [timeout] Milliseconds before it is cleared; 0 keeps it.
         */
        message: (text, timeout = 0) => {
            if (!messagetext) {
                return;
            }
            if (messagetimer) {
                window.clearTimeout(messagetimer);
                messagetimer = null;
            }
            messagetext.textContent = text || '';
            if (timeout > 0 && text) {
                messagetimer = window.setTimeout(() => {
                    messagetimer = null;
                    if (messagetext.textContent === text) {
                        messagetext.textContent = '';
                    }
                }, timeout);
            }
        },

        /**
         * Show the VR button.
         *
         * @param {boolean} available Whether immersive VR can start here.
         * @param {boolean} active Whether a VR session runs.
         */
        setVr: (available, active) => {
            vravailable = !!available;
            show(vrbutton, available);
            refreshMethod();
            if (vrbutton) {
                vrbutton.textContent = active ? (strings.exitvr || '') : (strings.entervr || '');
                vrbutton.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
        },

        /**
         * Show the full screen state.
         *
         * @param {boolean} active Whether the studio fills the screen.
         */
        setFullscreen: (active) => {
            if (fullbutton) {
                fullbutton.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
        },

        /**
         * Show that a save is running.
         *
         * @param {boolean} value Whether it is.
         */
        setSaving: (value) => {
            saving = !!value;
            refreshSave();
        },

        /**
         * Allow or forbid saving (a closed piece is not saved).
         *
         * @param {boolean} allowed Whether saving is allowed.
         */
        setSaveAllowed: (allowed) => {
            saveallowed = !!allowed;
            refreshSave();
        },

        /**
         * Show whether the tutorial's bubble is open.
         *
         * @param {boolean} open Whether it is.
         */
        setTutorial: (open) => {
            if (tutorialbutton) {
                tutorialbutton.setAttribute('aria-pressed', open ? 'true' : 'false');
                tutorialbutton.classList.toggle('active', !!open);
            }
        },

        /** Remove the listeners. */
        dispose: () => {
            root.removeEventListener('click', onClick);
            root.removeEventListener('input', onInput);
            if (exportmenu) {
                exportmenu.removeEventListener('click', onClick);
                exporttoggle.removeEventListener('show.bs.dropdown', liftMenu);
                exporttoggle.removeEventListener('hidden.bs.dropdown', lowerMenu);
                if (exportmenu.parentNode !== exporthome) {
                    exporthome.appendChild(exportmenu);
                }
            }
            if (printbasebox) {
                printbasebox.removeEventListener('click', keepMenuOpen);
            }
            if (messagetimer) {
                window.clearTimeout(messagetimer);
            }
        },
    };
};
