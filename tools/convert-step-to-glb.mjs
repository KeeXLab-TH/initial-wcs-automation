import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const occtimportjs = require('../web/node_modules/occt-import-js');

const STEP_PATH = path.resolve('d:/GitHub/Initial_WCS_Automation/Conveyor_Station.STEP');
const OUT_DIR = path.resolve('d:/GitHub/Initial_WCS_Automation/web/public/models');
const OUT_GLB = path.join(OUT_DIR, 'conveyor_station.glb');
const OUT_META = path.join(OUT_DIR, 'conveyor_station_meta.json');

fs.mkdirSync(OUT_DIR, { recursive: true });

function pad4(n) {
  return (n + 3) & ~3;
}

function buildGlb(meshesData, rootNode) {
  const gltf = {
    asset: { version: '2.0', generator: 'Initial Automation LAB STEP-to-GLB Converter (OCCT)' },
    scene: 0,
    scenes: [{ name: 'Conveyor_Station', nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };

  const chunks = [];
  let byteOffset = 0;

  function appendBuffer(typedArray, target) {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const paddedLen = pad4(raw.length);
    const buf =
      paddedLen === raw.length ? raw : Buffer.concat([raw, Buffer.alloc(paddedLen - raw.length)]);
    const bvIndex = gltf.bufferViews.length;
    const bv = { buffer: 0, byteOffset, byteLength: raw.length };
    if (target) bv.target = target;
    gltf.bufferViews.push(bv);
    chunks.push(buf);
    byteOffset += paddedLen;
    return bvIndex;
  }

  const matCache = new Map();
  function getMaterialIndex(colorArr) {
    const r = colorArr ? colorArr[0] : 0.75;
    const g = colorArr ? colorArr[1] : 0.78;
    const b = colorArr ? colorArr[2] : 0.82;
    const key = `${r.toFixed(3)}_${g.toFixed(3)}_${b.toFixed(3)}`;
    if (matCache.has(key)) return matCache.get(key);

    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Brushed aluminum/steel look for neutral bright greys, rubber/plastic for dark/saturated
    const isMetallic = sat < 0.08 && lum > 0.38;
    const metallic = isMetallic ? 0.68 : 0.15;
    const roughness = isMetallic ? 0.34 : 0.46;

    const idx = gltf.materials.length;
    gltf.materials.push({
      name: `mat_${idx}`,
      pbrMetallicRoughness: {
        baseColorFactor: [r, g, b, 1.0],
        metallicFactor: metallic,
        roughnessFactor: roughness,
      },
      doubleSided: true,
    });
    matCache.set(key, idx);
    return idx;
  }

  const occtToGltfMesh = new Map();
  const meshBounds = [];

  for (let mIdx = 0; mIdx < meshesData.length; mIdx++) {
    const m = meshesData[mIdx];
    const srcPos = m.attributes?.position?.array;
    const srcIdx = m.index?.array;
    if (!srcPos?.length || !srcIdx?.length) continue;

    // Convert mm -> meters (0.001)
    const vertCount = srcPos.length / 3;
    const posArr = new Float32Array(srcPos.length);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < vertCount; i++) {
      const x = srcPos[i * 3] * 0.001;
      const y = srcPos[i * 3 + 1] * 0.001;
      const z = srcPos[i * 3 + 2] * 0.001;
      posArr[i * 3] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    const posBv = appendBuffer(posArr, 34962);
    const posAcc = gltf.accessors.length;
    gltf.accessors.push({
      bufferView: posBv,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    let normAcc = null;
    if (m.attributes.normal?.array?.length === srcPos.length) {
      const normArr = new Float32Array(m.attributes.normal.array);
      const normBv = appendBuffer(normArr, 34962);
      normAcc = gltf.accessors.length;
      gltf.accessors.push({
        bufferView: normBv,
        componentType: 5126,
        count: vertCount,
        type: 'VEC3',
      });
    }

    const attributes = { POSITION: posAcc };
    if (normAcc !== null) attributes.NORMAL = normAcc;

    const useUint32 = vertCount > 65535;
    const triCount = srcIdx.length / 3;
    const defaultMatIdx = getMaterialIndex(m.color);

    // Group triangles by material (preserving STEP AP214 brep_faces colors!)
    const buckets = new Map(); // matIdx -> number[]
    const pushTri = (matIdx, t) => {
      let arr = buckets.get(matIdx);
      if (!arr) {
        arr = [];
        buckets.set(matIdx, arr);
      }
      const base = t * 3;
      arr.push(srcIdx[base], srcIdx[base + 1], srcIdx[base + 2]);
    };

    if (Array.isArray(m.brep_faces) && m.brep_faces.length > 0) {
      let tri = 0;
      let fIdx = 0;
      while (tri < triCount) {
        if (fIdx >= m.brep_faces.length) {
          pushTri(defaultMatIdx, tri++);
        } else {
          const face = m.brep_faces[fIdx];
          if (tri < face.first) {
            pushTri(defaultMatIdx, tri++);
          } else if (tri <= face.last) {
            const matIdx = face.color ? getMaterialIndex(face.color) : defaultMatIdx;
            const end = Math.min(face.last, triCount - 1);
            for (let t = tri; t <= end; t++) {
              pushTri(matIdx, t);
            }
            tri = end + 1;
            fIdx++;
          } else {
            fIdx++;
          }
        }
      }
    } else {
      for (let t = 0; t < triCount; t++) {
        pushTri(defaultMatIdx, t);
      }
    }

    const primitives = [];
    for (const [matIdx, indicesList] of buckets.entries()) {
      if (indicesList.length === 0) continue;
      const idxArr = useUint32 ? new Uint32Array(indicesList) : new Uint16Array(indicesList);
      const idxBv = appendBuffer(idxArr, 34963);
      const idxAcc = gltf.accessors.length;
      gltf.accessors.push({
        bufferView: idxBv,
        componentType: useUint32 ? 5125 : 5123,
        count: idxArr.length,
        type: 'SCALAR',
      });
      primitives.push({ attributes, indices: idxAcc, material: matIdx });
    }

    const gltfMeshIdx = gltf.meshes.length;
    gltf.meshes.push({
      name: m.name || `part_${mIdx}`,
      primitives,
    });
    occtToGltfMesh.set(mIdx, gltfMeshIdx);

    meshBounds.push({
      occtIndex: mIdx,
      name: m.name || `part_${mIdx}`,
      color: m.color || null,
      vertices: vertCount,
      triangles: triCount,
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });
  }

  function addNode(occtNode) {
    const nodeIdx = gltf.nodes.length;
    const nodeObj = { name: occtNode.name || `node_${nodeIdx}` };
    const children = [];
    gltf.nodes.push(nodeObj);

    if (Array.isArray(occtNode.meshes)) {
      if (occtNode.meshes.length === 1) {
        const gm = occtToGltfMesh.get(occtNode.meshes[0]);
        if (gm !== undefined) nodeObj.mesh = gm;
      } else {
        for (const mi of occtNode.meshes) {
          const gm = occtToGltfMesh.get(mi);
          if (gm !== undefined) {
            const childIdx = gltf.nodes.length;
            gltf.nodes.push({ name: `${nodeObj.name}_m${mi}`, mesh: gm });
            children.push(childIdx);
          }
        }
      }
    }

    if (Array.isArray(occtNode.children)) {
      for (const ch of occtNode.children) {
        children.push(addNode(ch));
      }
    }

    if (children.length > 0) {
      nodeObj.children = children;
    }
    return nodeIdx;
  }

  const rootIdx = addNode(rootNode);
  gltf.scenes[0].nodes.push(rootIdx);

  const binBuf = Buffer.concat(chunks);
  gltf.buffers.push({ byteLength: binBuf.length });

  const jsonStr = JSON.stringify(gltf);
  const jsonRaw = Buffer.from(jsonStr, 'utf8');
  const jsonPaddedLen = pad4(jsonRaw.length);
  const jsonBuf =
    jsonPaddedLen === jsonRaw.length
      ? jsonRaw
      : Buffer.concat([jsonRaw, Buffer.alloc(jsonPaddedLen - jsonRaw.length, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  return {
    glb: Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuf]),
    meshBounds,
  };
}

async function main() {
  console.log('Initializing OpenCASCADE (occt-import-js)...');
  const occt = await occtimportjs();

  console.log(`Reading STEP file (${STEP_PATH})...`);
  const fileBuffer = fs.readFileSync(STEP_PATH);
  console.log(`STEP size: ${(fileBuffer.length / (1024 * 1024)).toFixed(2)} MB`);

  console.log('Tessellating B-Rep geometry with absolute_value deflection (1.0 mm)...');
  const t0 = Date.now();
  const result = occt.ReadStepFile(new Uint8Array(fileBuffer), {
    linearUnit: 'millimeter',
    linearDeflectionType: 'absolute_value',
    linearDeflection: 1.0,
    angularDeflection: 0.55,
  });

  if (!result.success) {
    console.error('OCCT failed to read STEP file!');
    process.exit(1);
  }
  console.log(`Tessellated in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${result.meshes.length} meshes`);
  if (result.meshes.length > 0) {
    const m0 = result.meshes[0];
    console.log(
      'Sample mesh[0]:',
      m0.name,
      'pos:', m0.attributes?.position?.array?.length,
      'idx:', m0.index?.array?.length,
      'faces:', m0.brep_faces?.length
    );
  }

  console.log('Packing GLB with exact STEP AP214 face colors...');
  const { glb, meshBounds } = buildGlb(result.meshes, result.root);
  fs.writeFileSync(OUT_GLB, glb);
  console.log(`Wrote ${OUT_GLB} (${(glb.length / (1024 * 1024)).toFixed(2)} MB)`);

  // Compute global & per-module bounding boxes
  const byOcctIdx = new Map(meshBounds.map((b) => [b.occtIndex, b]));
  const globalMin = [Infinity, Infinity, Infinity];
  const globalMax = [-Infinity, -Infinity, -Infinity];
  let totalTris = 0;
  for (const b of meshBounds) {
    totalTris += b.triangles;
    for (let k = 0; k < 3; k++) {
      if (b.min[k] < globalMin[k]) globalMin[k] = b.min[k];
      if (b.max[k] > globalMax[k]) globalMax[k] = b.max[k];
    }
  }

  function computeSubtreeBounds(node) {
    const mn = [Infinity, Infinity, Infinity];
    const mx = [-Infinity, -Infinity, -Infinity];
    let tris = 0;
    for (const mi of node.meshes || []) {
      const b = byOcctIdx.get(mi);
      if (!b) continue;
      tris += b.triangles;
      for (let k = 0; k < 3; k++) {
        if (b.min[k] < mn[k]) mn[k] = b.min[k];
        if (b.max[k] > mx[k]) mx[k] = b.max[k];
      }
    }
    const children = (node.children || []).map(computeSubtreeBounds);
    for (const ch of children) {
      if (ch.triangles === 0) continue;
      tris += ch.triangles;
      for (let k = 0; k < 3; k++) {
        if (ch.bounds.min[k] < mn[k]) mn[k] = ch.bounds.min[k];
        if (ch.bounds.max[k] > mx[k]) mx[k] = ch.bounds.max[k];
      }
    }
    return {
      name: node.name,
      meshCount: (node.meshes || []).length,
      triangles: tris,
      bounds: {
        min: mn.map((v) => (Number.isFinite(v) ? Number(v.toFixed(4)) : null)),
        max: mx.map((v) => (Number.isFinite(v) ? Number(v.toFixed(4)) : null)),
        size: mn.map((v, k) => (Number.isFinite(v) ? Number((mx[k] - v).toFixed(4)) : null)),
        center: mn.map((v, k) => (Number.isFinite(v) ? Number(((mx[k] + v) / 2).toFixed(4)) : null)),
      },
      children,
    };
  }

  const meta = {
    source: 'Conveyor_Station.STEP',
    meshCount: meshBounds.length,
    totalTriangles: totalTris,
    glbBytes: glb.length,
    globalBoundsMeters: {
      min: globalMin.map((v) => Number(v.toFixed(4))),
      max: globalMax.map((v) => Number(v.toFixed(4))),
      size: globalMin.map((v, k) => Number((globalMax[k] - v).toFixed(4))),
      center: globalMin.map((v, k) => Number(((globalMax[k] + v) / 2).toFixed(4))),
    },
    hierarchy: computeSubtreeBounds(result.root),
  };

  fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2));
  console.log('Global bounds (m):', meta.globalBoundsMeters);
  console.log('Total triangles:', totalTris);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
