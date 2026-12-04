// Splits source/EverythingLibrary_Animals_001.fbx into one GLB per model variant
// (models/*.glb) and writes models.json, the tagged manifest the viewer reads.
//
//   cd tools && npm install && npm run build

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { weld, quantize, prune } from '@gltf-transform/functions';
import { TAGS, CATEGORY_ORDER } from './tags.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'source', 'EverythingLibrary_Animals_001.fbx');
const OUT_DIR = path.join(ROOT, 'models');
const SCALE = 0.01; // FBX units are centimetres; glTF wants metres.

// FBXLoader touches a few browser globals even when there are no textures.
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.document = {
  createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }),
};

// How each FBX material slot should look. The FBX material colours are
// placeholders; the real colour lives in the vertex colours.
const MATERIALS = {
  Mat_Standard: {},
  Default_Material: {},
  Mat_Swim: {},
  Mat_Flying: { doubleSided: true },
  Mat_DblSided: { doubleSided: true },
  Mat_Light: { unlit: true },
  Mat_Transp: { doubleSided: true, alpha: 0.55 },
  Mat_ParticleTransp: { doubleSided: true, alpha: 0.35 },
  Mat_FlyingInsectWings: { doubleSided: true, alpha: 0.55 },
  Mat_SwimTransp: { doubleSided: true },
};

const buf = fs.readFileSync(SRC);
const fbx = new FBXLoader().parse(
  buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  '',
);
fbx.updateMatrixWorld(true);

const meshesUnder = (obj) => {
  const out = [];
  obj.traverse((o) => o.isMesh && out.push(o));
  return out;
};

const displayName = (id) =>
  id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');

// Bakes a mesh's world transform into plain arrays.
function bake(mesh) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  g.applyMatrix4(mesh.matrixWorld);
  const position = Float32Array.from(g.attributes.position.array, (v) => v * SCALE);
  const normal = g.attributes.normal ? Float32Array.from(g.attributes.normal.array) : null;
  const count = position.length / 3;
  const color = new Float32Array(count * 3).fill(1);
  if (g.attributes.color) {
    const c = g.attributes.color;
    for (let i = 0; i < count; i++) {
      color[i * 3] = c.getX(i);
      color[i * 3 + 1] = c.getY(i);
      color[i * 3 + 2] = c.getZ(i);
    }
  }
  if (mesh.matrixWorld.determinant() < 0) {
    // Mirrored transform: swap two corners of every triangle to keep winding.
    for (const arr of [position, normal, color]) {
      if (!arr) continue;
      for (let t = 0; t < arr.length; t += 9) {
        for (let k = 0; k < 3; k++) {
          const tmp = arr[t + 3 + k];
          arr[t + 3 + k] = arr[t + 6 + k];
          arr[t + 6 + k] = tmp;
        }
      }
    }
  }
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return { position, normal, color, count, material: mat?.name ?? 'Mat_Standard' };
}

async function writeGlb(file, parts) {
  // Sit the model on the ground plane, centred on the origin.
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const p of parts) {
    for (let i = 0; i < p.position.length; i += 3) {
      box.expandByPoint(v.fromArray(p.position, i));
    }
  }
  const centre = box.getCenter(new THREE.Vector3());
  const offset = [centre.x, box.min.y, centre.z];
  for (const p of parts) {
    for (let i = 0; i < p.position.length; i++) p.position[i] -= offset[i % 3];
  }
  const size = box.getSize(new THREE.Vector3());

  const doc = new Document();
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene(path.basename(file, '.glb'));
  const materials = new Map();
  const materialFor = (name) => {
    if (materials.has(name)) return materials.get(name);
    const spec = MATERIALS[name] ?? {};
    const m = doc
      .createMaterial(name.replace(/^Mat_/, ''))
      .setRoughnessFactor(1)
      .setMetallicFactor(0)
      .setDoubleSided(Boolean(spec.doubleSided));
    if (spec.alpha) m.setAlphaMode('BLEND').setBaseColorFactor([1, 1, 1, spec.alpha]);
    if (spec.unlit) {
      m.setExtension('KHR_materials_unlit', doc.createExtension(KHRMaterialsUnlit).createUnlit());
    }
    materials.set(name, m);
    return m;
  };

  const mesh = doc.createMesh(path.basename(file, '.glb'));
  for (const p of parts) {
    const prim = doc
      .createPrimitive()
      .setMaterial(materialFor(p.material))
      .setAttribute(
        'POSITION',
        doc.createAccessor().setType('VEC3').setArray(p.position).setBuffer(buffer),
      )
      .setAttribute(
        'COLOR_0',
        doc.createAccessor().setType('VEC3').setArray(p.color).setBuffer(buffer),
      );
    if (p.normal) {
      prim.setAttribute(
        'NORMAL',
        doc.createAccessor().setType('VEC3').setArray(p.normal).setBuffer(buffer),
      );
    }
    mesh.addPrimitive(prim);
  }
  scene.addChild(doc.createNode(path.basename(file, '.glb')).setMesh(mesh));

  await doc.transform(
    weld(),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }),
    prune(),
  );
  const io = new NodeIO().registerExtensions([KHRMeshQuantization, KHRMaterialsUnlit]);
  const glb = await io.writeBinary(doc);
  fs.writeFileSync(file, glb);

  const triangles = parts.reduce((n, p) => n + p.count / 3, 0);
  return {
    triangles,
    bytes: glb.byteLength,
    size: size.toArray().map((n) => +n.toFixed(3)),
  };
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const manifest = [];
const untagged = [];
for (const group of fbx.children) {
  for (const node of group.children) {
    const id = node.name;
    const meta = TAGS[id];
    if (!meta) untagged.push(`${group.name}/${id}`);

    const alts = node.children
      .filter((c) => /^alt\d+$/.test(c.name))
      .sort((a, b) => Number(a.name.slice(3)) - Number(b.name.slice(3)));
    const variantRoots = alts.length ? alts : [node];

    const variants = [];
    for (const [i, root] of variantRoots.entries()) {
      const file = variantRoots.length > 1 ? `${id}-${i + 1}.glb` : `${id}.glb`;
      const parts = meshesUnder(root).map(bake);
      const stats = await writeGlb(path.join(OUT_DIR, file), parts);
      const materials = [...new Set(parts.map((p) => p.material))];
      variants.push({ file, ...stats, materials });
    }

    const tags = new Set(meta?.tags ?? []);
    if (variants.length > 1) tags.add('has variants');
    if (variants.some((v) => v.materials.some((m) => MATERIALS[m]?.alpha))) {
      tags.add('transparent parts');
    }
    manifest.push({
      id,
      name: meta?.name ?? displayName(id),
      category: meta?.category ?? 'Uncategorised',
      sourceGroup: group.name,
      tags: [...tags].sort(),
      variants: variants.map(({ materials, ...v }) => v),
    });
  }
}

manifest.sort(
  (a, b) =>
    CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
    a.name.localeCompare(b.name),
);
fs.writeFileSync(
  path.join(ROOT, 'models.json'),
  JSON.stringify({ categories: CATEGORY_ORDER, models: manifest }, null, 1) + '\n',
);

const files = manifest.flatMap((m) => m.variants);
const totalMb = files.reduce((n, v) => n + v.bytes, 0) / 1e6;
console.log(`${manifest.length} models, ${files.length} GLB files, ${totalMb.toFixed(1)} MB`);
const unused = Object.keys(TAGS).filter((k) => !manifest.some((m) => m.id === k));
if (untagged.length) console.log('UNTAGGED:', untagged.join(', '));
if (unused.length) console.log('TAGS WITHOUT A MODEL:', unused.join(', '));
