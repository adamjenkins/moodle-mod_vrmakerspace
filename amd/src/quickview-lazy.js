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
 * The grading page's quick view: a popup with one saved version of a piece that the teacher turns
 * (drag), zooms (wheel, pinch or buttons) and moves (right-drag, Shift+drag or the arrow keys).
 *
 * The version's clay is meshed by the engine's worker and its polygon mesh and molecule drawn by the engine
 * client, as in the studio; a molecule's formula shows under the view; the renderer and lights follow the
 * studio's view (mod_vrmakerspace/studio-lazy), the camera is three.js's OrbitControls.
 *
 * @module     mod_vrmakerspace/quickview-lazy
 * @copyright  2026 Boban Blagojevic
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import * as THREE from 'vrroomruntime_builtin/three-lazy';
import Log from 'core/log';
import Modal from 'core/modal';
import ModalEvents from 'core/modal_events';
import Pending from 'core/pending';
import Templates from 'core/templates';
import {getString, getStrings} from 'core/str';
import {createEngineClient} from 'mod_vrmakerspace/engineclient-lazy';
import {failure, failureText, FAILURE_STRING_KEYS} from 'mod_vrmakerspace/failures-lazy';
import {formulaParts} from 'mod_vrmakerspace/moltools-lazy';
import {hoverDistance} from 'mod_vrmakerspace/molframe-lazy';

/** Vertical field of view (degrees). */
const FOV = 40;

/** Highest device pixel ratio rendered. */
const MAX_PIXEL_RATIO = 1.5;

/** Largest version file fetched (bytes), as the studio. */
const MAX_SNAPSHOT = 33554432;

/** The backdrop, and the one for a molecule: white hydrogens and dark carbons both show on it (studio-lazy). */
const BACKDROP = 0xc9ccd1;
const MOL_BACKDROP = 0x8592a3;

/** Zoom step of the buttons. */
const ZOOM_STEP = 0.8;

/**
 * Text as HTML.
 *
 * @param {string} text Plain text.
 * @returns {string}
 */
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Show a molecule's formula under the view, as plain text with the counts in <sub>, or nothing without a molecule.
 *
 * @param {HTMLElement} stage The view.
 * @param {Object|null} data The engine's molecule data.
 */
const showFormula = (stage, data) => {
    const formula = data && typeof data.formula === 'string' ? data.formula : '';
    let line = stage.parentNode.querySelector('[data-region="molformula"]');
    if (!formula) {
        if (line) {
            line.remove();
        }
        return;
    }
    if (!line) {
        line = document.createElement('p');
        line.className = 'small mt-2 mb-0';
        line.dataset.region = 'molformula';
        stage.insertAdjacentElement('afterend', line);
    }
    if (line.dataset.formula === formula) {
        return;
    }
    line.dataset.formula = formula;
    getString('molformula', 'mod_vrmakerspace').then((template) => {
        if (line.dataset.formula !== formula) {
            return template;
        }
        const node = document.createElement('span');
        node.className = 'mod_vrmakerspace-formula';
        formulaParts(formula).forEach((part) => {
            if (part.sub) {
                const sub = document.createElement('sub');
                sub.textContent = part.text;
                node.appendChild(sub);
            } else {
                node.appendChild(document.createTextNode(part.text));
            }
        });
        line.textContent = '';
        const pieces = String(template).split('{$a}');
        pieces.forEach((piece, n) => {
            line.appendChild(document.createTextNode(piece));
            if (n < pieces.length - 1) {
                line.appendChild(node.cloneNode(true));
            }
        });
        return template;
    }).catch(Log.debug);
};

/**
 * Fetch a saved version.
 *
 * @param {string} url Its pluginfile URL.
 * @returns {Promise<ArrayBuffer>}
 */
const fetchVersion = async(url) => {
    const response = await fetch(url, {credentials: 'same-origin'}).catch((error) => {
        Log.debug(error);
        throw failure('network');
    });
    if (!response.ok) {
        throw failure('http:' + response.status);
    }
    const buffer = await response.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > MAX_SNAPSHOT) {
        throw failure('filesize');
    }
    return buffer;
};

/**
 * Show a version in the popup's body and keep it running until stop() is called.
 *
 * @param {HTMLElement} body The popup body (templates/quickview.mustache).
 * @param {string} workerurl The engine worker's URL.
 * @param {string} url The version's file.
 * @returns {Function} stop(): frees the view.
 */
const show = (body, workerurl, url) => {
    const stage = body.querySelector('[data-region="stage"]');
    const canvas = body.querySelector('[data-region="canvas"]');
    const loading = body.querySelector('[data-region="loading"]');
    const message = body.querySelector('[data-region="message"]');
    const fail = (key, error) => {
        Log.debug(error);
        loading.classList.add('d-none');
        getStrings(FAILURE_STRING_KEYS.map((name) => ({key: name, component: 'mod_vrmakerspace'}))).then((texts) => {
            const reason = failureText(error, (name, a) => texts[FAILURE_STRING_KEYS.indexOf(name)].replace('{$a}', a));
            return getString(key, 'mod_vrmakerspace', reason);
        }).then((s) => {
            message.textContent = s;
            message.classList.remove('d-none');
            return s;
        }).catch(Log.debug);
    };

    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({canvas: canvas, antialias: true});
    } catch (e) {
        fail('studio_nowebgl', e);
        stage.classList.add('d-none');
        return () => null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BACKDROP);
    const camera = new THREE.PerspectiveCamera(FOV, 4 / 3, 0.005, 20);
    camera.position.set(0, 0.15, 0.6);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5a5f66, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(1.2, 2.6, 1.6);
    // The sun follows the camera, so the side the teacher looks at is always lit.
    camera.add(sun);
    const filllight = new THREE.DirectionalLight(0xdfe6ff, 0.5);
    filllight.position.set(-1.5, 1.2, -1);
    scene.add(filllight);
    scene.add(camera);
    const material = new THREE.MeshStandardMaterial({color: 0xc08a64, roughness: 0.82, metalness: 0});
    const sculpture = new THREE.Group();
    scene.add(sculpture);

    const controls = new THREE.OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.listenToKeyEvents(canvas);
    controls.minDistance = 0.02;
    controls.maxDistance = 5;
    let touched = false;
    controls.addEventListener('start', () => {
        touched = true;
    });

    const box = new THREE.Box3();
    const centre = new THREE.Vector3();
    const sphere = new THREE.Sphere();
    // Look at the whole piece from the front, a little above.
    const frame = () => {
        // Precise: the chunk meshes' own bounds are whole chunks, much bigger than the clay in them.
        box.setFromObject(sculpture, true);
        if (box.isEmpty()) {
            return;
        }
        box.getCenter(centre);
        box.getBoundingSphere(sphere);
        const ball = engine.meshes().length || engine.poly.meshes().length ? null : engine.molview.sphere();
        scene.background.set(ball ? MOL_BACKDROP : BACKDROP);
        let distance = Math.max(0.05, sphere.radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) * 1.05);
        if (ball) {
            // A molecule hovers and takes about two thirds of the height.
            centre.fromArray(ball.centre);
            distance = hoverDistance(ball.radius, FOV, camera.aspect, 1);
        }
        controls.target.copy(centre);
        camera.position.set(centre.x, centre.y + distance * 0.35, centre.z + distance * 0.94);
        controls.update();
    };

    const engine = createEngineClient(workerurl, THREE, sculpture, material);
    // A piece may be all clay or all mesh, and either comes first: show and frame on both.
    const onShape = () => {
        loading.classList.add('d-none');
        // Chunks come in batches: keep framing until the teacher moves the view.
        if (!touched) {
            frame();
        }
    };
    engine.on('chunks', onShape);
    engine.on('polymesh', onShape);
    engine.on('molecule', (data) => {
        showFormula(stage, data);
        onShape();
    });
    engine.on('error', (detail) => fail('quickview_failed', detail));

    const resize = () => {
        const width = stage.clientWidth;
        const height = stage.clientHeight;
        if (width && height) {
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            if (!touched) {
                frame();
            }
        }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();
    renderer.setAnimationLoop(() => {
        controls.update();
        renderer.render(scene, camera);
    });

    const zoom = (factor) => {
        touched = true;
        const offset = camera.position.clone().sub(controls.target);
        const length = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
        camera.position.copy(controls.target).add(offset.setLength(length));
        controls.update();
    };
    const onClick = (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) {
            return;
        }
        if (button.dataset.action === 'zoomin') {
            zoom(ZOOM_STEP);
        } else if (button.dataset.action === 'zoomout') {
            zoom(1 / ZOOM_STEP);
        } else if (button.dataset.action === 'reset') {
            touched = false;
            frame();
        }
    };
    body.addEventListener('click', onClick);

    const pending = new Pending('mod_vrmakerspace/quickview-lazy:load');
    fetchVersion(url)
        .then((buffer) => engine.init({snapshot: buffer}))
        .catch((error) => fail('quickview_failed', error))
        .finally(() => pending.resolve());

    return () => {
        body.removeEventListener('click', onClick);
        renderer.setAnimationLoop(null);
        observer.disconnect();
        controls.dispose();
        engine.dispose();
        material.dispose();
        renderer.dispose();
    };
};

/**
 * Open the quick view of a version.
 *
 * @param {string} workerurl The engine worker's URL.
 * @param {string} url The version's file.
 * @param {string} title Plain-text name of the version.
 * @returns {Promise<void>}
 */
const open = async(workerurl, url, title) => {
    const modal = await Modal.create({
        title: escapeHtml(title),
        body: Templates.render('mod_vrmakerspace/quickview', {uniqid: Math.random().toString(36).slice(2), title: title}),
        large: true,
        removeOnClose: true,
    });
    modal.getRoot()[0].querySelector('.modal-dialog').classList.add('modal-xl');
    let stop = null;
    let closed = false;
    modal.getRoot().on(ModalEvents.hidden, () => {
        closed = true;
        if (stop) {
            stop();
            stop = null;
        }
    });
    modal.show();
    await modal.getBodyPromise();
    if (!closed) {
        stop = show(modal.getBody()[0], workerurl, url);
    }
};

/**
 * Open the quick view from every Quick view button of the page.
 *
 * @param {string} workerurl The engine worker's URL (studio_helper::worker_url()).
 */
export const init = (workerurl) => {
    document.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="mod_vrmakerspace-quickview"]');
        if (!button || !button.dataset.url) {
            return;
        }
        event.preventDefault();
        open(workerurl, button.dataset.url, button.dataset.title || '').catch(Log.debug);
    });
};
