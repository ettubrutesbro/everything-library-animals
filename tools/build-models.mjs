// Splits each Everything Library FBX in source/ into one GLB per model variant
// (models/<category>/*.glb) and writes models.json, the manifest the viewer reads.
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'models');
const SCALE = 0.01; // FBX units are centimetres; glTF wants metres.

// One category per pack, in display order.
const PACKS = [
  { category: 'Animals', fbx: 'EverythingLibrary_Animals_001.fbx' },
  { category: 'Buildings', fbx: 'EverythingLibrary_Buildings_001.fbx' },
  { category: 'Consumables', fbx: 'EverythingLibrary_Consumables_002.fbx' },
  { category: 'Furnishings', fbx: 'EverythingLibrary_Furnishings_001.fbx' },
  { category: 'Geology', fbx: 'EverythingLibrary_Geology_001.fbx' },
];

// FBXLoader touches a few browser globals even when there are no textures.
globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.document = {
  createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }),
};

// How each FBX material slot should look. The FBX material colours are
// placeholders; the real colour lives in the vertex colours. Anything not
// listed is drawn as a plain matte surface.
const MATERIALS = {
  Mat_Flying: { doubleSided: true },
  Mat_DblSided: { doubleSided: true },
  Mat_Plant: { doubleSided: true },
  Mat_SwimTransp: { doubleSided: true },
  Mat_Light: { unlit: true },
  Mat_ScreenFX: { unlit: true },
  Mat_Refl: { roughness: 0.3 },
  Mat_ReflWindow: { roughness: 0.2 },
  Mat_Crystal: { roughness: 0.2 },
  Mat_CrystalTransp: { roughness: 0.2, doubleSided: true, alpha: 0.6 },
  Mat_Transp: { doubleSided: true, alpha: 0.55 },
  Mat_ParticleTransp: { doubleSided: true, alpha: 0.35 },
  Mat_FlyingInsectWings: { doubleSided: true, alpha: 0.55 },
  Mat_WaterFountain: { doubleSided: true, alpha: 0.6, roughness: 0.2 },
};

const meshesUnder = (obj) => {
  const out = [];
  obj.traverse((o) => o.isMesh && out.push(o));
  return out;
};

const displayName = (id) =>
  id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');

const isAlt = (o) => /^alt\d*$/i.test(o.name);
const altNumber = (o) => Number(o.name.slice(3)) || 0;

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

  const name = path.basename(file, '.glb');
  const doc = new Document();
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene(name);
  const materials = new Map();
  const materialFor = (matName) => {
    if (materials.has(matName)) return materials.get(matName);
    const spec = MATERIALS[matName] ?? {};
    const m = doc
      .createMaterial(matName.replace(/^Mat_/, ''))
      .setRoughnessFactor(spec.roughness ?? 1)
      .setMetallicFactor(0)
      .setDoubleSided(Boolean(spec.doubleSided));
    if (spec.alpha) m.setAlphaMode('BLEND').setBaseColorFactor([1, 1, 1, spec.alpha]);
    if (spec.unlit) {
      m.setExtension('KHR_materials_unlit', doc.createExtension(KHRMaterialsUnlit).createUnlit());
    }
    materials.set(matName, m);
    return m;
  };

  const accessor = (array) => doc.createAccessor().setType('VEC3').setArray(array).setBuffer(buffer);
  const mesh = doc.createMesh(name);
  for (const p of parts) {
    const prim = doc
      .createPrimitive()
      .setMaterial(materialFor(p.material))
      .setAttribute('POSITION', accessor(p.position))
      .setAttribute('COLOR_0', accessor(p.color));
    if (p.normal) prim.setAttribute('NORMAL', accessor(p.normal));
    mesh.addPrimitive(prim);
  }
  scene.addChild(doc.createNode(name).setMesh(mesh));

  await doc.transform(
    weld(),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }),
    prune(),
  );
  const io = new NodeIO().registerExtensions([KHRMeshQuantization, KHRMaterialsUnlit]);
  const glb = await io.writeBinary(doc);
  fs.writeFileSync(file, glb);

  return {
    triangles: parts.reduce((n, p) => n + p.count / 3, 0),
    bytes: glb.byteLength,
    size: size.toArray().map((n) => +n.toFixed(3)),
  };
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });

const manifest = [];
const notes = [];
for (const { category, fbx: fbxFile } of PACKS) {
  const dir = category.toLowerCase();
  fs.mkdirSync(path.join(OUT_DIR, dir), { recursive: true });
  const buf = fs.readFileSync(path.join(ROOT, 'source', fbxFile));
  const fbx = new FBXLoader().parse(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  );
  fbx.updateMatrixWorld(true);

  const seen = new Set();
  const models = [];
  for (const group of fbx.children) {
    for (const node of group.children) {
      const name = node.name;
      if (seen.has(name)) {
        notes.push(`duplicate name skipped: ${category}/${name}`);
        continue;
      }
      seen.add(name);

      // Children called alt1, alt2… are interchangeable variants. Anything
      // else alongside them is a part shared by every variant.
      const alts = node.children.filter(isAlt).sort((a, b) => altNumber(a) - altNumber(b));
      let variantMeshes;
      if (alts.length) {
        const shared = [
          ...(node.isMesh ? [node] : []),
          ...node.children.filter((c) => !isAlt(c)).flatMap(meshesUnder),
        ];
        if (shared.length) notes.push(`shared parts in every variant: ${category}/${name}`);
        variantMeshes = alts.map((a) => [...meshesUnder(a), ...shared]);
      } else {
        variantMeshes = [meshesUnder(node)];
      }
      variantMeshes = variantMeshes.filter((m) => m.length);
      if (!variantMeshes.length) {
        notes.push(`no geometry, skipped: ${category}/${name}`);
        continue;
      }

      const variants = [];
      for (const [i, meshes] of variantMeshes.entries()) {
        const file = `${dir}/${name}${variantMeshes.length > 1 ? `-${i + 1}` : ''}.glb`;
        const stats = await writeGlb(path.join(OUT_DIR, file), meshes.map(bake));
        variants.push({ file, ...stats });
      }
      models.push({
        id: `${dir}/${name}`,
        name: displayName(name),
        category,
        group: displayName(group.name),
        variants,
      });
    }
  }
  models.sort((a, b) => a.name.localeCompare(b.name));
  manifest.push(...models);
  const files = models.flatMap((m) => m.variants);
  const mb = files.reduce((n, v) => n + v.bytes, 0) / 1e6;
  console.log(`${category}: ${models.length} models, ${files.length} files, ${mb.toFixed(1)} MB`);
}

fs.writeFileSync(
  path.join(ROOT, 'models.json'),
  JSON.stringify({ categories: PACKS.map((p) => p.category), models: manifest }, null, 1) + '\n',
);
const all = manifest.flatMap((m) => m.variants);
const totalMb = all.reduce((n, v) => n + v.bytes, 0) / 1e6;
console.log(`Total: ${manifest.length} models, ${all.length} files, ${totalMb.toFixed(1)} MB`);
if (notes.length) console.log(notes.join('\n'));
