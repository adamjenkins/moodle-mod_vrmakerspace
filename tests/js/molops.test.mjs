// This file is part of Moodle - https://moodle.org/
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
// along with Moodle.  If not, see <https://www.gnu.org/licenses/>.

/**
 * Tests of the molecule ops (qadd, qbond, qdel, qfill in js/engine/polyops.js), the molecule in the mesh document
 * (undo, serialize and parse in js/engine/polymesh.js) and the printable molecule solid (js/engine/molecule.js).
 *
 * Run from the repository root: node --test tests/js/molops.test.mjs
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MESH_EDIT_KINDS, MESH_KINDS, MESH_REASONS, applyMeshOp, cleanMeshOp} from '../../js/engine/polyops.js';
import {MeshHistory, PolyDoc, edgeKey, elementId, exportMesh, mergeMeshes, parseDoc, serializeDoc}
    from '../../js/engine/polymesh.js';
import {ELEMENT_DATA, MAX_ATOMS, MOL_SCALE, PRINT_TRIANGLES, layoutMolecule, moleculeData, moleculeSolid}
    from '../../js/engine/molecule.js';
import {check} from '../../js/engine/validate.js';

/** The author of the ops in these tests. */
const A = 'u1';

/**
 * A document's serialized text.
 *
 * @param {PolyDoc} doc The document.
 * @returns {string} Its text.
 */
function textOf(doc) {
    return new TextDecoder().decode(serializeDoc(doc));
}

/** Applies clean ops to a document, with op indices and strokes counting up. */
class Bench {
    /**
     * Creates a bench.
     *
     * @param {PolyDoc} [doc] The document; a new one when not given.
     */
    constructor(doc) {
        this.doc = doc || new PolyDoc();
        this.i = 0;
    }

    /**
     * Cleans and applies an op.
     *
     * @param {object} raw The op without a, s and i.
     * @returns {{ok: boolean, reason: (string|undefined), op: object}} The result and the clean op.
     */
    run(raw) {
        this.i++;
        const op = cleanMeshOp(Object.assign({k: raw.k, a: A, s: this.i, i: this.i}, raw));
        assert.ok(op, 'clean: ' + JSON.stringify(raw));
        return Object.assign(applyMeshOp(this.doc, op), {op});
    }

    /**
     * Applies an op that must work.
     *
     * @param {object} raw The op without a, s and i.
     * @returns {object} The clean op.
     */
    ok(raw) {
        const r = this.run(raw);
        assert.equal(r.ok, true, JSON.stringify(raw) + ' refused ' + r.reason);
        return r.op;
    }

    /**
     * Applies an op that must be refused, and checks it changed nothing.
     *
     * @param {object} raw The op without a, s and i.
     * @param {string} reason The reason expected.
     * @returns {void}
     */
    refused(raw, reason) {
        const before = textOf(this.doc);
        const r = this.run(raw);
        assert.deepEqual({ok: r.ok, reason: r.reason}, {ok: false, reason}, JSON.stringify(raw));
        assert.equal(textOf(this.doc), before, 'a refused op changes nothing');
    }

    /**
     * The id of the first atom the op of an index made.
     *
     * @param {number} i The op index.
     * @param {number} [n] Which of its atoms.
     * @returns {number} The id.
     */
    id(i, n = 0) {
        return elementId(A, i, n);
    }
}

/**
 * Ethanol built by ops: C free at the origin, C on it, O on that, then hydrogens.
 *
 * @returns {Bench} The bench; atoms C bench.id(1), C bench.id(2), O bench.id(3).
 */
function ethanolBench() {
    const bench = new Bench();
    bench.ok({k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]});
    bench.ok({k: 'qadd', sh: 'C', ids: [bench.id(1)], n: 1});
    bench.ok({k: 'qadd', sh: 'O', ids: [bench.id(2)], n: 1});
    bench.ok({k: 'qfill'});
    return bench;
}

test('the four molecule kinds are edit kinds, with their refusals', () => {
    ['qadd', 'qbond', 'qdel', 'qfill'].forEach((k) => {
        assert.ok(MESH_KINDS.includes(k), k);
        assert.ok(MESH_EDIT_KINDS.includes(k), k + ' is an edit');
    });
    ['valence', 'noatom', 'molfull'].forEach((r) => assert.ok(MESH_REASONS.includes(r), r));
});

test('cleanMeshOp: molecule keys in wire order, rounded, and everything else refused', () => {
    const clean = (o) => cleanMeshOp(Object.assign({a: A, s: 1, i: 2}, o));
    assert.equal(JSON.stringify(clean({k: 'qadd', sh: 'C', ids: [], p: [0.0123456, 0, -0.1]})),
        '{"k":"qadd","a":"u1","s":1,"i":2,"p":[0.01235,0,-0.1],"sh":"C","ids":[]}');
    assert.equal(JSON.stringify(clean({k: 'qadd', sh: 'Cl', p: [0, 0, 0]})), '{"k":"qadd","a":"u1","s":1,"i":2,"p":[0,0,0],"sh":"Cl"}');
    assert.equal(JSON.stringify(clean({k: 'qadd', n: 2, ids: [7], sh: 'O'})), '{"k":"qadd","a":"u1","s":1,"i":2,"sh":"O","ids":[7],"n":2}');
    assert.equal(JSON.stringify(clean({k: 'qbond', ids: [7, 8], n: 3})), '{"k":"qbond","a":"u1","s":1,"i":2,"ids":[7,8],"n":3}');
    assert.equal(JSON.stringify(clean({k: 'qdel', ids: [7], e: [7, 8]})), '{"k":"qdel","a":"u1","s":1,"i":2,"ids":[7],"e":[7,8]}');
    assert.equal(JSON.stringify(clean({k: 'qdel', ids: []})), '{"k":"qdel","a":"u1","s":1,"i":2,"ids":[]}');
    assert.equal(JSON.stringify(clean({k: 'qfill'})), '{"k":"qfill","a":"u1","s":1,"i":2}');
    assert.equal(JSON.stringify(clean({k: 'qfill', ids: [5, 6]})), '{"k":"qfill","a":"u1","s":1,"i":2,"ids":[5,6]}');
    [
        {k: 'qadd', sh: 'Xx', p: [0, 0, 0]},
        {k: 'qadd', sh: 'c', p: [0, 0, 0]},
        {k: 'qadd', sh: 'C'},
        {k: 'qadd', sh: 'C', ids: [], n: 1, p: [0, 0, 0]},
        {k: 'qadd', sh: 'C', ids: [7], p: [0, 0, 0]},
        {k: 'qadd', sh: 'C', ids: [7], n: 4},
        {k: 'qadd', sh: 'C', ids: [7, 8]},
        {k: 'qadd', sh: 'C', p: [0.5, 0, 0]},
        {k: 'qbond', ids: [7, 8]},
        {k: 'qbond', ids: [7, 7], n: 1},
        {k: 'qbond', ids: [7], n: 1},
        {k: 'qbond', ids: [7, 8], n: 0},
        {k: 'qdel'},
        {k: 'qdel', e: [7, 7]},
        {k: 'qdel', ids: [-1]},
        {k: 'qfill', ids: new Array(MAX_ATOMS + 1).fill(1)},
        {k: 'qfill', ids: 'all'},
    ].forEach((o) => assert.equal(clean(o), null, JSON.stringify(o)));
    assert.equal(cleanMeshOp({k: 'qfill', a: A, i: 2}), null, 'an edit needs a stroke');
});

test('qadd: a free atom at p, and a bonded one placed where the layout puts it', () => {
    const bench = new Bench();
    bench.ok({k: 'qadd', sh: 'C', ids: [], p: [0.01, 0.02, 0.03]});
    const c = bench.id(1);
    assert.deepEqual(bench.doc.atoms.get(c), ['C', 0.01, 0.02, 0.03]);
    bench.ok({k: 'qadd', sh: 'O', ids: [c], n: 2});
    const o = bench.id(2);
    assert.deepEqual(bench.doc.bonds.get(edgeKey(c, o)), [2]);
    const at = layoutMolecule(bench.doc);
    assert.deepEqual(bench.doc.atoms.get(o).slice(1), at.get(o), 'stored where the layout put it');
    assert.deepEqual(at.get(c), [0.01, 0.02, 0.03], 'the root stays');
    bench.ok({k: 'qadd', sh: 'H', ids: [c]});
    assert.deepEqual(bench.doc.bonds.get(edgeKey(c, bench.id(3))), [1], 'order 1 by default');
    assert.equal(bench.doc.hasMolecule(), true);
    assert.equal(bench.doc.isEmpty(), true, 'isEmpty is about the geometry only');
});

test('qadd refusals: noatom, valence, molfull', () => {
    const bench = new Bench();
    bench.refused({k: 'qadd', sh: 'C', ids: [12345]}, 'noatom');
    bench.ok({k: 'qadd', sh: 'H', ids: [], p: [0, 0, 0]});
    // Op 1 was the refused one, so the H is op 2's atom: take the index of the op that made it.
    const h = bench.id(bench.i);
    bench.refused({k: 'qadd', sh: 'C', ids: [h], n: 2}, 'valence');
    bench.ok({k: 'qadd', sh: 'C', ids: [h]});
    bench.refused({k: 'qadd', sh: 'C', ids: [h]}, 'valence');
    bench.ok({k: 'qadd', sh: 'O', ids: [], p: [0.1, 0, 0]});
    bench.refused({k: 'qadd', sh: 'H', ids: [bench.id(bench.i)], n: 2}, 'valence');

    const full = new Bench();
    for (let n = 0; n < MAX_ATOMS; n++) {
        full.doc.addAtom(1000 + n, 'C', [0, 0, 0]);
    }
    full.refused({k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]}, 'molfull');
    full.refused({k: 'qadd', sh: 'H', ids: [1000]}, 'molfull');
});

test('qbond: makes a bond and changes its order, within valence', () => {
    const bench = new Bench();
    bench.ok({k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]});
    bench.ok({k: 'qadd', sh: 'C', ids: [], p: [0.1, 0, 0]});
    const a = bench.id(1);
    const b = bench.id(2);
    bench.ok({k: 'qbond', ids: [a, b], n: 1});
    assert.deepEqual(bench.doc.bonds.get(edgeKey(a, b)), [1]);
    bench.ok({k: 'qbond', ids: [b, a], n: 3});
    assert.deepEqual(bench.doc.bonds.get(edgeKey(a, b)), [3]);
    bench.ok({k: 'qbond', ids: [a, b], n: 3});
    bench.ok({k: 'qadd', sh: 'H', ids: [a]});
    bench.refused({k: 'qadd', sh: 'H', ids: [a]}, 'valence');
    bench.ok({k: 'qadd', sh: 'O', ids: [], p: [0, 0.1, 0]});
    const o = bench.id(bench.i);
    bench.refused({k: 'qbond', ids: [a, o], n: 1}, 'valence');
    bench.refused({k: 'qbond', ids: [b, o], n: 2}, 'valence');
    bench.refused({k: 'qbond', ids: [a, 999], n: 1}, 'noatom');
    bench.ok({k: 'qbond', ids: [a, b], n: 2});
    bench.ok({k: 'qbond', ids: [b, o], n: 2});
    assert.deepEqual(bench.doc.bonds.get(edgeKey(b, o)), [2]);
});

test('qdel: atoms go with their bonds; a bond alone; nothing named is refused', () => {
    const bench = ethanolBench();
    const [c1, c2, o] = [bench.id(1), bench.id(2), bench.id(3)];
    assert.equal(bench.doc.atoms.size, 9);
    bench.ok({k: 'qdel', ids: [], e: [o, c2]});
    assert.equal(bench.doc.bonds.has(edgeKey(c2, o)), false);
    assert.equal(bench.doc.atoms.size, 9);
    assert.equal(moleculeData(bench.doc).components, 2);
    bench.ok({k: 'qdel', ids: [c1, c1, 424242]});
    assert.equal(bench.doc.atoms.has(c1), false);
    bench.doc.bonds.forEach((order, key) => assert.ok(!key.split('_').includes(String(c1)), 'no bond names the atom'));
    bench.refused({k: 'qdel', ids: [c1]}, 'empty');
    bench.refused({k: 'qdel', ids: [], e: [c1, c2]}, 'empty');
});

test('qfill: free valences filled with H, ids in atom order then slot order; refusals', () => {
    const bench = new Bench();
    bench.ok({k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]});
    bench.ok({k: 'qadd', sh: 'O', ids: [bench.id(1)], n: 2});
    bench.ok({k: 'qadd', sh: 'N', ids: [], p: [0.2, 0, 0]});
    bench.ok({k: 'qfill', ids: [bench.id(1)]});
    const fill = bench.i;
    assert.equal(bench.doc.atoms.size, 5, 'two H on the C only');
    [0, 1].forEach((n) => {
        assert.equal(bench.doc.atoms.get(bench.id(fill, n))[0], 'H');
        assert.deepEqual(bench.doc.bonds.get(edgeKey(bench.id(1), bench.id(fill, n))), [1]);
    });
    assert.equal(moleculeData(bench.doc).formula, 'CH2NO');
    bench.ok({k: 'qfill'});
    assert.equal(moleculeData(bench.doc).formula, 'CH5NO');
    bench.refused({k: 'qfill'}, 'empty');
    bench.refused({k: 'qfill', ids: [999]}, 'empty');

    const data = moleculeData(ethanolBench().doc);
    assert.equal(data.formula, 'C2H6O');
    assert.equal(data.complete, true);
    assert.equal(data.notation, 'CH_3 -CH_2 -OH');

    const full = new Bench();
    for (let n = 0; n < MAX_ATOMS - 3; n++) {
        full.doc.addAtom(1000 + n, 'H', [0, 0, 0]);
        if (n % 2) {
            full.doc.setBond(1000 + n - 1, 1000 + n, 1);
        }
    }
    full.ok({k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]});
    full.refused({k: 'qfill'}, 'molfull');
});

test('the same ops give the same bytes on every client', () => {
    assert.equal(textOf(ethanolBench().doc), textOf(ethanolBench().doc));
});

test('undo and redo of a qadd and a qdel through MeshHistory', () => {
    const bench = ethanolBench();
    const doc = bench.doc;
    const history = new MeshHistory();
    const stroke = (s, raw) => {
        doc.rec = history.stroke(A, s, doc);
        const op = cleanMeshOp(Object.assign({k: raw.k, a: A, s, i: 100 + s}, raw));
        assert.equal(applyMeshOp(doc, op).ok, true);
        doc.rec = null;
        history.end(A, s, doc);
    };
    const start = textOf(doc);
    stroke(1, {k: 'qadd', sh: 'Cl', ids: [], p: [0.1, 0.1, 0.1]});
    const added = textOf(doc);
    assert.notEqual(added, start);
    assert.ok(history.has(A, 1));
    stroke(2, {k: 'qdel', ids: [bench.id(2)]});
    const deleted = textOf(doc);
    assert.equal(doc.atoms.has(bench.id(2)), false);

    assert.equal(history.undo(A, 2, doc), true);
    assert.equal(textOf(doc).length, added.length);
    assert.deepEqual(moleculeData(doc).formula, 'C2H6ClO');
    assert.equal(moleculeData(doc).components, 2);
    assert.equal(doc.bonds.size, parseDoc(new TextEncoder().encode(added)).bonds.size, 'every bond back');
    assert.equal(history.undo(A, 1, doc), true);
    assert.equal(moleculeData(doc).formula, 'C2H6O');
    assert.equal(doc.atoms.size, 9);
    assert.equal(history.redo(A, 1, doc), true);
    assert.equal(history.redo(A, 2, doc), true);
    assert.equal(textOf(doc), deleted);
    assert.equal(history.undo(A, 2, doc), true);
    assert.equal(history.undo(A, 1, doc), true);
    assert.deepEqual(Array.from(doc.atoms.keys()).sort(), Array.from(parseDoc(new TextEncoder().encode(start)).atoms.keys()).sort());
    assert.equal(moleculeData(doc).complete, true);
});

test('undo puts back a bond only when the valences still allow it', () => {
    const bench = new Bench();
    bench.ok({k: 'qadd', sh: 'O', ids: [], p: [0, 0, 0]});
    bench.ok({k: 'qadd', sh: 'H', ids: [bench.id(1)]});
    const o = bench.id(1);
    const h = bench.id(2);
    const doc = bench.doc;
    const history = new MeshHistory();
    doc.rec = history.stroke(A, 1, doc);
    applyMeshOp(doc, cleanMeshOp({k: 'qdel', a: A, s: 1, i: 50, ids: [], e: [o, h]}));
    doc.rec = null;
    history.end(A, 1, doc);
    // Someone else uses up the H's one bond meanwhile.
    doc.addAtom(77, 'Cl', [0.1, 0, 0]);
    doc.setBond(h, 77, 1);
    history.undo(A, 1, doc);
    assert.equal(doc.bonds.has(edgeKey(o, h)), false, 'H would have two bonds');
    assert.doesNotThrow(() => parseDoc(serializeDoc(doc)));
});

test('serialize then parse gives the same bytes, and a document without atoms keeps its old bytes', () => {
    const bench = ethanolBench();
    bench.doc.addVert(1, [0.1, 0, 0]);
    bench.doc.addVert(2, [0, 0.1, 0]);
    bench.doc.addVert(3, [0, 0, 0.1]);
    bench.doc.addFace(4, [1, 2, 3]);
    const bytes = serializeDoc(bench.doc);
    const text = new TextDecoder().decode(bytes);
    assert.ok(text.startsWith('{"v":[[1,0.1,0,0],[2,0,0.1,0],[3,0,0,0.1]],"f":[[4,[1,2,3]]],"s":[],"q":{"a":[['), text);
    const back = parseDoc(bytes);
    assert.deepEqual(serializeDoc(back), bytes);
    assert.deepEqual(Array.from(back.atoms), Array.from(bench.doc.atoms));
    assert.deepEqual(Array.from(back.bonds), Array.from(bench.doc.bonds));
    assert.ok(Object.isFrozen(back.atoms.get(bench.id(1))));

    const plain = new PolyDoc();
    assert.equal(textOf(plain), '{"v":[],"f":[],"s":[]}');
    plain.addVert(1, [0.1, 0, 0]);
    assert.equal(textOf(plain), '{"v":[[1,0.1,0,0]],"f":[],"s":[]}');
    plain.addAtom(5, 'C', [0, 0, 0]);
    assert.equal(textOf(plain), '{"v":[[1,0.1,0,0]],"f":[],"s":[],"q":{"a":[[5,"C",0,0,0]],"b":[]}}');
    plain.delAtom(5);
    assert.equal(textOf(plain), '{"v":[[1,0.1,0,0]],"f":[],"s":[]}', 'no atoms, no q');
    assert.equal(parseDoc(serializeDoc(plain)).hasMolecule(), false);
    assert.equal(plain.copy().atoms.size, 0);
    const copy = bench.doc.copy();
    assert.equal(textOf(copy), textOf(bench.doc));
});

test('parseDoc refuses bad molecule data', () => {
    const head = '{"v":[],"f":[],"s":[]';
    const bad = [
        ',"q":{"a":[],"b":[]}',
        ',"q":null',
        ',"q":[]',
        ',"q":{"a":[[1,"C",0,0,0]]}',
        ',"q":{"a":[[1,"C",0,0,0]],"b":[],"c":1}',
        ',"q":{"a":[[1,"Xe",0,0,0]],"b":[]}',
        ',"q":{"a":[[1,"c",0,0,0]],"b":[]}',
        ',"q":{"a":[[1,"C",0,0]],"b":[]}',
        ',"q":{"a":[[-1,"C",0,0,0]],"b":[]}',
        ',"q":{"a":[[1.5,"C",0,0,0]],"b":[]}',
        ',"q":{"a":[[1,"C",0,0,0],[1,"O",0,0,0]],"b":[]}',
        ',"q":{"a":[[1,"C",0.123456,0,0]],"b":[]}',
        ',"q":{"a":[[1,"C",0.5,0,0]],"b":[]}',
        ',"q":{"a":[[1,"C","0",0,0]],"b":[]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,3,1]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[2,1,1]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,1,1]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,2,4]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,2,0]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,2,1.5]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,2,1],[1,2,1]]}',
        ',"q":{"a":[[1,"C",0,0,0],[2,"O",0,0,0]],"b":[[1,2,3]]}',
        ',"q":{"a":[[1,"H",0,0,0],[2,"H",0,0,0],[3,"H",0,0,0]],"b":[[1,2,1],[1,3,1]]}',
        ',"q":{"a":[[1,"C",0,0,0]],"b":[[1,2]]}',
        ',"x":{"a":[[1,"C",0,0,0]],"b":[]}',
    ];
    bad.forEach((tail) => {
        assert.throws(() => parseDoc(new TextEncoder().encode(head + tail + '}')), /snapshotinvalid/, tail);
    });
    const many = [];
    for (let n = 1; n <= MAX_ATOMS + 1; n++) {
        many.push(`[${n},"H",0,0,0]`);
    }
    assert.throws(() => parseDoc(new TextEncoder().encode(`${head},"q":{"a":[${many.join(',')}],"b":[]}}`)), /snapshotinvalid/);
    const good = `${head},"q":{"a":[[1,"C",0,0,0],[2,"O",0.1,0,0]],"b":[[1,2,2]]}}`;
    assert.equal(textOf(parseDoc(new TextEncoder().encode(good))), good);
});

test('the export holds the molecule as one watertight solid, and the flat base cuts its bottom', () => {
    const doc = ethanolBench().doc;
    const layout = layoutMolecule(doc);
    const solid = moleculeSolid(doc, layout, {base: false});
    assert.ok(solid.indices.length > 0);
    assert.equal(solid.positions.length, solid.normals.length);
    const report = check(solid);
    assert.equal(report.watertight, true, JSON.stringify(report));
    const merged = mergeMeshes(exportMesh(doc), solid);
    assert.equal(check(merged).watertight, true, 'merged with the (empty) mesh layer');
    assert.deepEqual(moleculeSolid(doc, null, {}).positions, solid.positions, 'the layout is worked out the same');
    assert.equal(moleculeSolid(new PolyDoc(), null, {base: true}).indices.length, 0);

    // The cut plane: the lowest ball's bottom plus 0.3 of its radius.
    let low = null;
    doc.atoms.forEach((atom, id) => {
        const r = 0.25 * ELEMENT_DATA[atom[0]].vdw * MOL_SCALE;
        const bottom = layout.get(id)[1] - r;
        if (!low || bottom < low.bottom) {
            low = {bottom, r};
        }
    });
    const cut = low.bottom + 0.3 * low.r;
    const minY = (mesh) => {
        let y = Infinity;
        for (let v = 1; v < mesh.positions.length; v += 3) {
            y = Math.min(y, mesh.positions[v]);
        }
        return y;
    };
    const span = (mesh, axis) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (let v = axis; v < mesh.positions.length; v += 3) {
            lo = Math.min(lo, mesh.positions[v]);
            hi = Math.max(hi, mesh.positions[v]);
        }
        return hi - lo;
    };
    assert.ok(solid.voxel > 0 && solid.voxel >= Math.max(span(solid, 0), span(solid, 1), span(solid, 2)) / 240);
    const voxel = solid.voxel * 1.1;
    assert.ok(minY(solid) < cut - voxel, 'without the base the bottom is round and lower');
    const based = moleculeSolid(doc, layout, {base: true});
    assert.equal(check(based).watertight, true);
    assert.ok(Math.abs(minY(based) - cut) <= voxel, `bottom ${minY(based)} against the cut at ${cut}`);
    let onPlane = 0;
    for (let v = 1; v < based.positions.length; v += 3) {
        if (based.positions[v] <= cut + voxel) {
            onPlane++;
        }
    }
    assert.ok(onPlane >= 8, 'a flat face, not a point');
});

/**
 * How many edges of a triangle list are not shared by exactly two triangles (an open or non-manifold edge).
 *
 * @param {Uint32Array} indices Triangles, three vertex indices each.
 * @returns {number} The count.
 */
const badEdges = (indices) => {
    const uses = new Map();
    for (let t = 0; t < indices.length; t += 3) {
        for (let e = 0; e < 3; e++) {
            const a = indices[t + e];
            const b = indices[t + (e + 1) % 3];
            const key = a < b ? a + ',' + b : b + ',' + a;
            uses.set(key, (uses.get(key) || 0) + 1);
        }
    }
    let bad = 0;
    uses.forEach((n) => {
        bad += n === 2 ? 0 : 1;
    });
    return bad;
};

test('the print solid keeps to its triangle budget, and every edge is shared by exactly two triangles', () => {
    // Ethanol was 504,208 triangles (25 MB of STL) when the voxel was the extent over 240 alone.
    const ethanol = ethanolBench().doc;
    // Benzene: a ring of six carbons with alternating double bonds, then hydrogens.
    const ring = new Bench();
    ring.ok({k: 'qadd', sh: 'C', ids: [], p: [0, 0, 0]});
    [2, 1, 2, 1, 2].forEach((n) => ring.ok({k: 'qadd', sh: 'C', ids: [ring.id(ring.i)], n}));
    ring.ok({k: 'qbond', ids: [ring.id(ring.i), ring.id(1)], n: 1});
    ring.ok({k: 'qfill'});
    const water = new Bench();
    water.ok({k: 'qadd', sh: 'O', ids: [], p: [0, 0, 0]});
    water.ok({k: 'qfill'});
    [['ethanol', ethanol], ['benzene', ring.doc], ['water', water.doc]].forEach(([name, doc]) => {
        [false, true].forEach((base) => {
            const solid = moleculeSolid(doc, null, {base});
            const triangles = solid.indices.length / 3;
            assert.ok(triangles <= PRINT_TRIANGLES * 1.4, `${name} base ${base}: ${triangles} triangles`);
            assert.ok(triangles >= PRINT_TRIANGLES * 0.4, `${name} base ${base}: ${triangles} triangles, too coarse`);
            assert.equal(badEdges(solid.indices), 0, `${name} base ${base}: every edge in exactly two triangles`);
            assert.equal(check(solid).watertight, true, name);
        });
    });
});
