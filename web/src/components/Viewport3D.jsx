import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Box,
  Hexagon,
  Triangle,
  Eye,
  Grid3X3,
  Axis3D,
  Scan,
  RotateCw,
  Maximize2,
  OctagonAlert,
  PackagePlus,
} from 'lucide-react';

import { PAINTABLE_PARTS } from '../colorStudioConfig.js';

const PART_LABEL_MAP = Object.fromEntries(PAINTABLE_PARTS.map((p) => [p.id, p.label]));

// Exact GLB Native Y-Up Calibration (OpenCASCADE already converted Z-up -> Y-up)
const MODEL_OFFSET_X = -0.0215;
const MODEL_OFFSET_Y = 0.0004;
const MODEL_OFFSET_Z = 0.8039;

// Exact Magazine & Conveyor Belt coordinates measured from conveyor_station.glb (SI meters)
// Conveyor channel exact center Z = -0.0973, blue belt top surface flush at Y = 0.1462
// 3 Through-Beam Laser Sensors along conveyor: B1 (-0.0449), B2 (-0.1752), B3 (-0.3031)
const MAG_TUBE_X = -0.1858;
const MAG_TUBE_Z = 0.0001;
const BELT_Y_TOP = 0.148;
const BELT_Z_CENTER = -0.0973;
const CUP_HEIGHT = 0.025; // WS2027-WP-001 exact 25.0 mm height

const SENSOR_B1_X = -0.0449;
const SENSOR_B2_X = -0.1752;
const SENSOR_B3_X = -0.3031;

// Exact Overhead Analog 0-10V Laser Distance/Height Sensor (measured from prim 11 in NAUO3)
const SENSOR_H_X = -0.0605;
const SENSOR_H_LENS_Y = 0.2193;
const SENSOR_H_Z = -0.0984;
const BELT_SURFACE_Y = 0.148;

// Exact Rotary Sorting Gate / Separator shaft pivot measured from NAUO3
const GATE_PIVOT_X = -0.047;
const GATE_PIVOT_Z = -0.152;

// Detach ONLY the exact CAD butterfly gate plate triangles (neutral aluminum ~0.44) into its own pivotable mesh
function detachRotaryGateFromMesh(mesh) {
  const geo = mesh.geometry;
  if (!geo?.attributes?.position) return null;

  // Only detach from the butterfly plate's neutral gray aluminum material (excludes sensor bracket/collar!)
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!mat?.color) return null;
  const { r, g, b } = mat.color;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (sat > 0.04 || r < 0.36 || r > 0.55) return null;

  mesh.updateWorldMatrix(true, false);
  const matWorld = mesh.matrixWorld;
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const idxAttr = geo.index;
  const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  const isInGateBox = (v) =>
    v.x >= -0.092 &&
    v.x <= -0.018 &&
    v.y >= 0.1624 &&
    v.y <= 0.1672 &&
    v.z >= -0.172 &&
    v.z <= -0.082;

  // 1. Collect candidate triangles inside the gate volume
  const candidates = []; // { t, i0, i1, i2, p0, p1, p2 }
  const keepIndices = [];

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
    vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
    vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);

    if (isInGateBox(vA) && isInGateBox(vB) && isInGateBox(vC)) {
      candidates.push({
        i0, i1, i2,
        p0: [vA.x, vA.y, vA.z],
        p1: [vB.x, vB.y, vB.z],
        p2: [vC.x, vC.y, vC.z],
      });
    } else if (idxAttr) {
      keepIndices.push(i0, i1, i2);
    }
  }

  if (candidates.length === 0) return null;

  // 2. Connected-Component clustering (Union-Find by quantized vertex position)
  // Keeps ONLY the single largest connected component (the butterfly gate plate)
  // and returns any disconnected sensor-bracket slivers back to the static mesh!
  const nCand = candidates.length;
  const parent = new Int32Array(nCand);
  for (let i = 0; i < nCand; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const vertOwner = new Map();
  const keyOf = (p) => `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)},${Math.round(p[2] * 2000)}`;
  for (let c = 0; c < nCand; c++) {
    const item = candidates[c];
    for (const p of [item.p0, item.p1, item.p2]) {
      const k = keyOf(p);
      const prev = vertOwner.get(k);
      if (prev !== undefined) {
        union(prev, c);
      } else {
        vertOwner.set(k, c);
      }
    }
  }

  const compCounts = new Map();
  let bestRoot = 0;
  let bestCount = 0;
  for (let c = 0; c < nCand; c++) {
    const r = find(c);
    const cnt = (compCounts.get(r) || 0) + 1;
    compCounts.set(r, cnt);
    if (cnt > bestCount) {
      bestCount = cnt;
      bestRoot = r;
    }
  }

  const gatePositions = [];
  const gateNormals = [];
  const nVec = new THREE.Vector3();
  const normalMat = new THREE.Matrix3().getNormalMatrix(matWorld);

  for (let c = 0; c < nCand; c++) {
    const item = candidates[c];
    if (find(c) === bestRoot) {
      gatePositions.push(
        item.p0[0] - GATE_PIVOT_X, item.p0[1], item.p0[2] - GATE_PIVOT_Z,
        item.p1[0] - GATE_PIVOT_X, item.p1[1], item.p1[2] - GATE_PIVOT_Z,
        item.p2[0] - GATE_PIVOT_X, item.p2[1], item.p2[2] - GATE_PIVOT_Z
      );
      if (normAttr) {
        for (const vi of [item.i0, item.i1, item.i2]) {
          nVec.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
          gateNormals.push(nVec.x, nVec.y, nVec.z);
        }
      }
    } else if (idxAttr) {
      keepIndices.push(item.i0, item.i1, item.i2);
    }
  }

  if (gatePositions.length === 0) return null;

  // Remove gate triangles from original static CAD mesh
  if (idxAttr) {
    const NewIdxArray = posAttr.count > 65535 ? Uint32Array : Uint16Array;
    geo.setIndex(new THREE.BufferAttribute(new NewIdxArray(keepIndices), 1));
  }

  const gateGeo = new THREE.BufferGeometry();
  gateGeo.setAttribute('position', new THREE.Float32BufferAttribute(gatePositions, 3));
  if (gateNormals.length === gatePositions.length) {
    gateGeo.setAttribute('normal', new THREE.Float32BufferAttribute(gateNormals, 3));
  } else {
    gateGeo.computeVertexNormals();
  }

  const gateMesh = new THREE.Mesh(gateGeo, mesh.material);
  gateMesh.castShadow = true;
  gateMesh.receiveShadow = true;
  return gateMesh;
}

// Exact CAD fix verified against B3 reference sensor:
// Misplaced B1 sub-assembly sits at Z=[-0.099, -0.0745] vs B3 at Z=[-0.074, -0.050] -> exact shift = +0.0247 m!
const B1_FIX_SHIFT_Z = 0.0247;
function detachAndMoveB1Sensor(mesh) {
  const geo = mesh.geometry;
  if (!geo?.attributes?.position) return null;

  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (mat?.color) {
    const { r, g, b } = mat.color;
    // NEVER touch the original blue conveyor belt or pure red laser beam!
    if (b > r + 0.04 && b > 0.08) return null;
    if (r > 0.85 && g < 0.1 && b < 0.1) return null;
  }

  mesh.updateWorldMatrix(true, false);
  const matWorld = mesh.matrixWorld;
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const idxAttr = geo.index;
  const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  // Exact 3-zone sub-assembly mask (excludes vertical post clamp at X<-0.0535 and rail bolts at Y<0.1400!)
  const isInMisplacedB1 = (v) => {
    // Zone 1: Upper sensor head, L-bracket tab, hex nuts, pink collars, black twin cable
    if (v.x >= -0.052 && v.x <= -0.038 && v.y >= 0.1525 && v.y <= 0.167 && v.z >= -0.097 && v.z <= -0.049) {
      return true;
    }
    // Zone 2: Slotted gray mounting block & top clamp sitting over the belt (strictly Z <= -0.0745)
    if (v.x >= -0.0535 && v.x <= -0.024 && v.y >= 0.140 && v.y <= 0.1535 && v.z >= -0.0995 && v.z <= -0.0745) {
      return true;
    }
    // Zone 3: Vertical cylindrical stem directly beneath the sensor bracket
    if (v.x >= -0.0515 && v.x <= -0.0385 && v.y >= 0.1305 && v.y <= 0.141 && v.z >= -0.090 && v.z <= -0.077) {
      return true;
    }
    return false;
  };

  const keepIndices = [];
  const movedPositions = [];
  const movedNormals = [];
  const nVec = new THREE.Vector3();
  const normalMat = new THREE.Matrix3().getNormalMatrix(matWorld);
  let movedTris = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
    vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
    vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);

    if (isInMisplacedB1(vA) && isInMisplacedB1(vB) && isInMisplacedB1(vC)) {
      movedTris++;
      movedPositions.push(
        vA.x, vA.y, vA.z + B1_FIX_SHIFT_Z,
        vB.x, vB.y, vB.z + B1_FIX_SHIFT_Z,
        vC.x, vC.y, vC.z + B1_FIX_SHIFT_Z
      );
      if (normAttr) {
        for (const vi of [i0, i1, i2]) {
          nVec.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
          movedNormals.push(nVec.x, nVec.y, nVec.z);
        }
      }
    } else if (idxAttr) {
      keepIndices.push(i0, i1, i2);
    }
  }

  if (movedTris === 0) return null;

  if (idxAttr) {
    const NewIdxArray = posAttr.count > 65535 ? Uint32Array : Uint16Array;
    geo.setIndex(new THREE.BufferAttribute(new NewIdxArray(keepIndices), 1));
  }

  const movedGeo = new THREE.BufferGeometry();
  movedGeo.setAttribute('position', new THREE.Float32BufferAttribute(movedPositions, 3));
  if (movedNormals.length === movedPositions.length) {
    movedGeo.setAttribute('normal', new THREE.Float32BufferAttribute(movedNormals, 3));
  } else {
    movedGeo.computeVertexNormals();
  }

  const movedMesh = new THREE.Mesh(movedGeo, mesh.material);
  movedMesh.castShadow = true;
  movedMesh.receiveShadow = true;
  return movedMesh;
}

// Repair ONLY the exact 29x20.5mm CAD cutout in the original blue conveyor belt (prim 6)
// Removes the jagged cutout-wall edges and fills ONLY that exact hole flush at Y = 0.14802 m
function repairBeltCutout(mesh) {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!mat?.color) return null;
  const { r, g, b } = mat.color;
  // Match ONLY the exact blue conveyor belt material (prim 6: r~0, g~0.05, b~0.112)
  if (!(r < 0.02 && g > 0.02 && g < 0.12 && b > 0.07 && b < 0.22)) return null;

  const geo = mesh.geometry;
  if (!geo?.attributes?.position || !geo.index) return null;

  mesh.updateWorldMatrix(true, false);
  const matWorld = mesh.matrixWorld;
  const posAttr = geo.attributes.position;
  const idxAttr = geo.index;
  const triCount = idxAttr.count / 3;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  // Remove ONLY the jagged internal cutout walls inside the hole X=[-0.054,-0.024], Z=[-0.0995,-0.0805]
  const inHoleWall = (v) =>
    v.x >= -0.054 &&
    v.x <= -0.024 &&
    v.y >= 0.146 &&
    v.y <= 0.1485 &&
    v.z >= -0.0995 &&
    v.z <= -0.0805;

  const keepIndices = [];
  let removed = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr.getX(t * 3);
    const i1 = idxAttr.getX(t * 3 + 1);
    const i2 = idxAttr.getX(t * 3 + 2);
    vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
    vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
    vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);
    if (inHoleWall(vA) && inHoleWall(vB) && inHoleWall(vC)) {
      removed++;
    } else {
      keepIndices.push(i0, i1, i2);
    }
  }
  if (removed > 0) {
    const NewIdxArray = posAttr.count > 65535 ? Uint32Array : Uint16Array;
    geo.setIndex(new THREE.BufferAttribute(new NewIdxArray(keepIndices), 1));
  }

  // Exact-size seamless patch strictly inside the blue belt channel (Z=[-0.0992, -0.0808], zero rail overhang!)
  // Uses cloned belt material with polygonOffset to eliminate Z-fighting hairline seams completely
  const patchMat = mat.clone();
  patchMat.polygonOffset = true;
  patchMat.polygonOffsetFactor = -2;
  patchMat.polygonOffsetUnits = -2;
  const patchGeo = new THREE.PlaneGeometry(0.031, 0.0184);
  const patchMesh = new THREE.Mesh(patchGeo, patchMat);
  patchMesh.rotation.x = -Math.PI / 2;
  patchMesh.position.set(-0.039, 0.14815, -0.09);
  patchMesh.receiveShadow = true;
  return patchMesh;
}

// Remove the static gray Magazine through-beam laser rod (NAUO2 prim 2: X=[-0.2087,-0.1631], Y=0.17315, Z=0.00015)
// so we can replace it with a live occlusion-aware red laser beam matching B1/B2/B3!
function stripStaticMagLaserRod(mesh) {
  const geo = mesh.geometry;
  if (!geo?.attributes?.position || !geo.index) return;

  mesh.updateWorldMatrix(true, false);
  const matWorld = mesh.matrixWorld;
  const posAttr = geo.attributes.position;
  const idxAttr = geo.index;
  const triCount = idxAttr.count / 3;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  const inMagRod = (v) =>
    v.x >= -0.2095 &&
    v.x <= -0.1625 &&
    v.y >= 0.172 &&
    v.y <= 0.1745 &&
    v.z >= -0.0015 &&
    v.z <= 0.0015;

  const keepIndices = [];
  let removed = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr.getX(t * 3);
    const i1 = idxAttr.getX(t * 3 + 1);
    const i2 = idxAttr.getX(t * 3 + 2);
    vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
    vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
    vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);
    if (inMagRod(vA) && inMagRod(vB) && inMagRod(vC)) {
      removed++;
    } else {
      keepIndices.push(i0, i1, i2);
    }
  }
  if (removed > 0) {
    const NewIdxArray = posAttr.count > 65535 ? Uint32Array : Uint16Array;
    geo.setIndex(new THREE.BufferAttribute(new NewIdxArray(keepIndices), 1));
  }
}

// Detach the EXACT CAD Stacking Magazine Ejector Slider (NAUO2 prim 1: L-shaped slider + side clevis)
// and cylinder clevis locknut (NAUO2 prim 0) so the real Festo CAD part animates with zero fake blocks!
function detachMagazineEjectorFromMesh(mesh) {
  const geo = mesh.geometry;
  if (!geo?.attributes?.position || !geo.index) return null;

  // Check if this mesh belongs to NAUO2 (03_Magazine_Module_23197)
  let p = mesh;
  let isMag = false;
  while (p) {
    if (p.name && (p.name.includes('NAUO2') || p.name.includes('Magazine'))) {
      isMag = true;
      break;
    }
    p = p.parent;
  }
  if (!isMag) return null;

  mesh.updateWorldMatrix(true, false);
  const matWorld = mesh.matrixWorld;
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const idxAttr = geo.index;
  const triCount = idxAttr.count / 3;

  const baseMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const col = baseMat?.color;
  const lum = col ? 0.299 * col.r + 0.587 * col.g + 0.114 * col.b : 0;
  const sat = col ? Math.max(col.r, col.g, col.b) - Math.min(col.r, col.g, col.b) : 0;
  // NAUO2 prim 1 is the medium-gray POM slider (baseColor ~0.44 linear -> lum ~0.44)
  const isSliderPrim = sat < 0.08 && lum > 0.32 && lum < 0.54;
  // NAUO2 prim 0 is light-gray metal (baseColor ~0.78 linear -> lum > 0.55) containing the clevis locknut
  const isMetalPrim = sat < 0.08 && lum >= 0.54;

  if (!isSliderPrim && !isMetalPrim) return null;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  const nC = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(matWorld);

  const inSlider = (v) =>
    v.z < 0.151 && v.z >= -0.042 && v.y >= 0.151 && v.y <= 0.176 && v.x >= -0.208 && v.x <= -0.130;

  const inClevisNut = (v) =>
    v.x >= -0.1465 && v.x <= -0.134 && v.y >= 0.156 && v.y <= 0.170 && v.z >= -0.040 && v.z <= -0.0235;

  const keepIndices = [];
  const detachPos = [];
  const detachNorm = [];

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr.getX(t * 3);
    const i1 = idxAttr.getX(t * 3 + 1);
    const i2 = idxAttr.getX(t * 3 + 2);
    vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
    vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
    vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);

    const match = isSliderPrim
      ? inSlider(vA) && inSlider(vB) && inSlider(vC)
      : inClevisNut(vA) && inClevisNut(vB) && inClevisNut(vC);

    if (match) {
      detachPos.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
      if (normAttr) {
        nA.fromBufferAttribute(normAttr, i0).applyMatrix3(normalMatrix).normalize();
        nB.fromBufferAttribute(normAttr, i1).applyMatrix3(normalMatrix).normalize();
        nC.fromBufferAttribute(normAttr, i2).applyMatrix3(normalMatrix).normalize();
        detachNorm.push(nA.x, nA.y, nA.z, nB.x, nB.y, nB.z, nC.x, nC.y, nC.z);
      }
    } else {
      keepIndices.push(i0, i1, i2);
    }
  }

  if (detachPos.length === 0) return null;

  const NewIdxArray = posAttr.count > 65535 ? Uint32Array : Uint16Array;
  geo.setIndex(new THREE.BufferAttribute(new NewIdxArray(keepIndices), 1));

  const detGeo = new THREE.BufferGeometry();
  detGeo.setAttribute('position', new THREE.Float32BufferAttribute(detachPos, 3));
  if (detachNorm.length === detachPos.length) {
    detGeo.setAttribute('normal', new THREE.Float32BufferAttribute(detachNorm, 3));
  } else {
    detGeo.computeVertexNormals();
  }

  // Crisp light POM white/silver finish for the real CAD slider (matches Festo MPS video)
  const detMat = isSliderPrim
    ? new THREE.MeshStandardMaterial({
        color: '#f1f5f9',
        roughness: 0.34,
        metalness: 0.1,
        envMapIntensity: 0.55,
      })
    : baseMat.clone();

  const detMesh = new THREE.Mesh(detGeo, detMat);
  detMesh.castShadow = true;
  detMesh.receiveShadow = true;
  return detMesh;
}

const MAG_BASE_Y = 0.1531; // Exact CAD Stacking Magazine slide bed top (5.1 mm above conveyor belt!)
const MAG_LIP_Z = -0.0672; // Exact CAD front edge of Magazine base ramp

function simToWorldPos(wp) {
  if (wp.phase === 'ejecting') {
    const z = MAG_TUBE_Z + wp.z * (BELT_Z_CENTER - MAG_TUBE_Z);
    // Ride flush on Magazine slide bed (Y = 0.1531) until cup CG passes front lip (Z = -0.0672),
    // then gravity-drop 5.1 mm onto conveyor belt (Y = 0.1480) with subtle edge-tip pitch!
    if (z >= MAG_LIP_Z) {
      return [MAG_TUBE_X, MAG_BASE_Y, z, 0];
    }
    const t = Math.min(1, Math.max(0, (MAG_LIP_Z - z) / 0.022));
    const drop =
      t < 0.84
        ? Math.pow(t / 0.84, 2)
        : 1.0 - Math.sin(((t - 0.84) / 0.16) * Math.PI) * 0.05;
    const y = MAG_BASE_Y - drop * (MAG_BASE_Y - BELT_Y_TOP);
    const tiltX = -Math.sin(t * Math.PI) * 0.075; // ~4.3 deg forward tip as it drops off the lip
    return [MAG_TUBE_X, y, z, tiltX];
  }
  // wp.x is now in exact SI CAD world meters!
  return [wp.x, BELT_Y_TOP + wp.y, BELT_Z_CENTER - wp.z, 0];
}

// Views calibrated directly to match Initial 3D Viewer (Conveyor front-facing, Magazine behind)
// Supports both clicking the bottom Thai View Bar AND SolidWorks Ctrl+1..7 / 1..7 hotkeys!
const TARGET_CENTER = [0.0, 0.11, 0.0];
const CAMERA_VIEWS = [
  { id: 'iso', key: '7', label: 'Iso', en: 'Isometric', pos: [-0.75, 0.64, -0.94], target: [0.0, 0.08, 0.0] },
  { id: 'front', key: '1', label: 'Front', en: 'Front', pos: [0.0, 0.16, -1.12], target: TARGET_CENTER },
  { id: 'back', key: '2', label: 'Back', en: 'Back', pos: [0.0, 0.16, 1.12], target: TARGET_CENTER },
  { id: 'left', key: '3', label: 'Left', en: 'Left', pos: [1.2, 0.16, 0.0], target: TARGET_CENTER },
  { id: 'right', key: '4', label: 'Right', en: 'Right', pos: [-1.2, 0.16, 0.0], target: TARGET_CENTER },
  { id: 'top', key: '5', label: 'Top', en: 'Top', pos: [0.0, 1.24, -0.01], target: [0.0, 0.08, 0.0] },
  { id: 'bottom', key: '6', label: 'Bottom', en: 'Bottom', pos: [0.0, -1.12, -0.01], target: [0.0, 0.08, 0.0] },
];

// Clean, spacious, soft translucent white directional arrows for conveyor motion indicator
function createBeltMotionTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);

  // Single sleek soft-white chevron per tile (spacious, clean, not crowded!) pointing toward -X
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(255, 255, 255, 0.7)';
  ctx.shadowBlur = 5;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(138, 15);
  ctx.lineTo(118, 32);
  ctx.lineTo(138, 49);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Exact WS2027-WP-001 Standard Workpiece: Ø40.0 mm outer, Ø36.0 mm inner bore (2mm wall), 25.0 mm tall, 2.5 mm floor, 0.5x45 chamfer
let cachedCupGeometry = null;
function getCupGeometry() {
  if (cachedCupGeometry) return cachedCupGeometry;
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.0195, 0.0),
    new THREE.Vector2(0.02, 0.0005),
    new THREE.Vector2(0.02, 0.0246),
    new THREE.Vector2(0.0196, 0.025),
    new THREE.Vector2(0.0182, 0.025),
    new THREE.Vector2(0.018, 0.0246),
    new THREE.Vector2(0.018, 0.0025),
    new THREE.Vector2(0.0, 0.0025),
  ];
  cachedCupGeometry = new THREE.LatheGeometry(pts, 40);
  cachedCupGeometry.computeVertexNormals();
  return cachedCupGeometry;
}

// Exact WS2027-WP-002 Coin Workpiece: Ø32.0 x 7.0 mm (fillet R1.0) seated inside the Ø36 mm cup bore!
let cachedCoinGeometry = null;
function getCoinGeometry() {
  if (cachedCoinGeometry) return cachedCoinGeometry;
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.015, 0.0),
    new THREE.Vector2(0.016, 0.001),
    new THREE.Vector2(0.016, 0.006),
    new THREE.Vector2(0.015, 0.007),
    new THREE.Vector2(0.0, 0.007),
  ];
  cachedCoinGeometry = new THREE.LatheGeometry(pts, 32);
  cachedCoinGeometry.computeVertexNormals();
  return cachedCoinGeometry;
}

function createWorkpieceMesh(kind, hasCoin, materials) {
  const group = new THREE.Group();
  const mat =
    kind === 'metal'
      ? materials.metal
      : kind === 'red_plastic'
      ? materials.redPlastic
      : materials.blackPlastic;

  const cup = new THREE.Mesh(getCupGeometry(), mat);
  cup.castShadow = true;
  cup.receiveShadow = true;
  cup.userData.paintPartId =
    kind === 'metal' ? 'wp_metal' : kind === 'red_plastic' ? 'wp_red' : 'wp_black';
  group.add(cup);

  if (hasCoin) {
    const coin = new THREE.Mesh(getCoinGeometry(), materials.coin);
    coin.position.y = 0.0025; // Rests flush on the 2.5 mm cup floor
    coin.castShadow = true;
    coin.receiveShadow = true;
    coin.userData.paintPartId = 'wp_coin';
    group.add(coin);
  }

  return group;
}

export default function Viewport3D({
  snapshotRef,
  snapshot,
  dockOpen = true,
  onToggleInspector,
  onRefillMagazine,
  customColors = {},
  paintStrokes = [],
  selectedTargets = [],
  paintModeActive = false,
  paintTool = 'face',
  activePaintColor = '#1b8ff5',
  brushRadiusMm = 18,
  onPickPart,
  onToggleSelectTarget,
  onApplyPaintStroke,
  onPaintWorkpiece,
}) {
  const containerRef = useRef(null);
  const cameraTargetPresetRef = useRef(null);
  const cadGroupRef = useRef(null);
  const edgeObjectsRef = useRef([]);
  const gridRef = useRef(null);
  const axesRef = useRef(null);
  const bboxRef = useRef(null);
  const controlsRef = useRef(null);
  const paintableMeshesRef = useRef([]);
  const selectionOverlayRef = useRef(null);
  const wpMatsRef = useRef(null);
  const customColorsRef = useRef(customColors);
  const paintStrokesRef = useRef(paintStrokes);
  const selectedTargetsRef = useRef(selectedTargets);
  const paintModeActiveRef = useRef(paintModeActive);
  const paintToolRef = useRef(paintTool);
  const activePaintColorRef = useRef(activePaintColor);
  const brushRadiusMmRef = useRef(brushRadiusMm);
  const onPickPartRef = useRef(onPickPart);
  const onToggleSelectTargetRef = useRef(onToggleSelectTarget);
  const onApplyPaintStrokeRef = useRef(onApplyPaintStroke);
  const onPaintWorkpieceRef = useRef(onPaintWorkpiece);
  customColorsRef.current = customColors;
  paintStrokesRef.current = paintStrokes;
  selectedTargetsRef.current = selectedTargets;
  paintModeActiveRef.current = paintModeActive;
  paintToolRef.current = paintTool;
  activePaintColorRef.current = activePaintColor;
  brushRadiusMmRef.current = brushRadiusMm;
  onPickPartRef.current = onPickPart;
  onToggleSelectTargetRef.current = onToggleSelectTarget;
  onApplyPaintStrokeRef.current = onApplyPaintStroke;
  onPaintWorkpieceRef.current = onPaintWorkpiece;

  const [activeView, setActiveView] = useState('iso');
  const [viewToast, setViewToast] = useState(null);
  const [loadProgress, setLoadProgress] = useState(12);
  const [loadStage, setLoadStage] = useState('กำลังโหลดโมเดล Conveyor_Station.STEP...');
  const [triLabel, setTriLabel] = useState('กำลังเตรียมโมเดล CAD');
  const [cadLoaded, setCadLoaded] = useState(false);
  const [overlayMounted, setOverlayMounted] = useState(true);
  const [cadError, setCadError] = useState(null);

  // Left Vertical Tool Dock States (exact match to Initial 3D Viewer)
  const [shading, setShading] = useState('edges'); // 'edges' | 'shaded' | 'wireframe' | 'xray'
  const [showGrid, setShowGrid] = useState(true);
  const [showAxes, setShowAxes] = useState(false);
  const [showBbox, setShowBbox] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);

  const toastTimerRef = useRef(null);

  const showToast = useCallback((text) => {
    setViewToast(text);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setViewToast(null), 1500);
  }, []);

  const scaleViewForAspect = useCallback((viewObj) => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const aspect = w / Math.max(1, h);
    if (aspect >= 0.85) return { pos: viewObj.pos, target: viewObj.target };
    // Pull camera back on portrait mobile phones so the full 3D station fits cleanly inside the viewport
    const factor = Math.min(1.85, Math.max(1.25, 0.92 / Math.max(0.42, aspect)));
    const [tx, ty, tz] = viewObj.target;
    const [px, py, pz] = viewObj.pos;
    return {
      pos: [
        tx + (px - tx) * factor,
        ty + (py - ty) * factor,
        tz + (pz - tz) * factor,
      ],
      target: viewObj.target,
    };
  }, []);

  const triggerView = useCallback(
    (viewObj) => {
      setActiveView(viewObj.id);
      cameraTargetPresetRef.current = scaleViewForAspect(viewObj);
      showToast(`${viewObj.label} (${viewObj.en}) • Ctrl+${viewObj.key}`);
    },
    [showToast, scaleViewForAspect]
  );

  const fitToScreen = useCallback(() => {
    const iso = CAMERA_VIEWS.find((v) => v.id === 'iso');
    triggerView(iso);
  }, [triggerView]);

  // Keyboard Shortcuts: SolidWorks Ctrl+1..7 + Initial 3D Viewer hotkeys (G, X, B, R, F, I)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const digitMatch = e.code?.match(/^Digit([1-7])$/) || e.code?.match(/^Numpad([1-7])$/);
      if (digitMatch) {
        const num = digitMatch[1];
        const found = CAMERA_VIEWS.find((v) => v.key === num);
        if (found) {
          if (e.ctrlKey || e.metaKey || e.altKey) {
            e.preventDefault();
            e.stopPropagation();
          }
          triggerView(found);
        }
        return;
      }

      const k = e.key.toLowerCase();
      if (k === 'f') {
        e.preventDefault();
        fitToScreen();
      } else if (k === 'g') {
        setShowGrid((v) => !v);
      } else if (k === 'x') {
        setShowAxes((v) => !v);
      } else if (k === 'b') {
        setShowBbox((v) => !v);
      } else if (k === 'r') {
        setAutoRotate((v) => !v);
      } else if (k === 'i' && onToggleInspector) {
        onToggleInspector();
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [triggerView, fitToScreen, onToggleInspector]);

  // Apply Shading Mode (Edges / Shaded / Wireframe / X-Ray)
  useEffect(() => {
    if (!cadGroupRef.current) return;
    cadGroupRef.current.traverse((child) => {
      if (child.isMesh && child.material) {
        const list = Array.isArray(child.material) ? child.material : [child.material];
        list.forEach((m) => {
          m.wireframe = shading === 'wireframe';
          if (shading === 'xray') {
            m.transparent = true;
            m.opacity = 0.28;
            m.depthWrite = false;
          } else {
            m.transparent = false;
            m.opacity = 1.0;
            m.depthWrite = true;
          }
          m.needsUpdate = true;
        });
      }
    });
    for (const edge of edgeObjectsRef.current) {
      edge.visible = shading === 'edges' || shading === 'xray';
    }
  }, [shading, cadLoaded]);

  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
  }, [showGrid]);

  useEffect(() => {
    if (axesRef.current) axesRef.current.visible = showAxes;
  }, [showAxes]);

  useEffect(() => {
    if (bboxRef.current) bboxRef.current.visible = showBbox;
  }, [showBbox]);

  useEffect(() => {
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  // Lazily prepare a CAD mesh for per-triangle / per-sub-part-island vertex painting (zero startup cost!)
  const ensureVertexPaintReady = useCallback((mesh) => {
    if (!mesh || mesh.userData.paintReady) return true;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat || !mat.color || !mesh.geometry?.attributes?.position) return false;

    if (!mat.userData.origColor) {
      mat.userData.origColor = mat.color.clone();
    }
    const orig = mat.userData.origColor;

    // Convert indexed geometry to non-indexed for razor-sharp CAD edge color boundaries
    let geo = mesh.geometry;
    if (geo.index) {
      geo = geo.toNonIndexed();
      mesh.geometry = geo;
    }

    const pos = geo.attributes.position;
    const vCount = pos.count;
    const triCount = Math.floor(vCount / 3);

    // Compute per-triangle unit normals for Normal-Aware CAD Face grouping (stops cleanly at 90-deg edges like ENDCAPs!)
    const triNx = new Float32Array(triCount);
    const triNy = new Float32Array(triCount);
    const triNz = new Float32Array(triCount);
    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
      const bx = pos.getX(i0 + 1) - ax, by = pos.getY(i0 + 1) - ay, bz = pos.getZ(i0 + 1) - az;
      const cx = pos.getX(i0 + 2) - ax, cy = pos.getY(i0 + 2) - ay, cz = pos.getZ(i0 + 2) - az;
      const nx = by * cz - bz * cy;
      const ny = bz * cx - bx * cz;
      const nz = bx * cy - by * cx;
      const len = Math.hypot(nx, ny, nz) || 1;
      triNx[t] = nx / len;
      triNy[t] = ny / len;
      triNz[t] = nz / len;
    }

    // 1. Connected-component CAD sub-part islands (all triangles touching a shared vertex)
    const parentPart = new Int32Array(triCount);
    // 2. Normal-aware CAD Face groups (only merges triangles sharing a vertex AND coplanar within ~16 deg!)
    const parentFace = new Int32Array(triCount);
    for (let t = 0; t < triCount; t++) {
      parentPart[t] = t;
      parentFace[t] = t;
    }
    const find = (arr, a) => {
      while (arr[a] !== a) {
        arr[a] = arr[arr[a]];
        a = arr[a];
      }
      return a;
    };
    const union = (arr, a, b) => {
      const ra = find(arr, a);
      const rb = find(arr, b);
      if (ra !== rb) arr[ra] = rb;
    };

    const vertToTris = new Map();
    for (let t = 0; t < triCount; t++) {
      for (let k = 0; k < 3; k++) {
        const vi = t * 3 + k;
        const key = `${Math.round(pos.getX(vi) * 2000)},${Math.round(pos.getY(vi) * 2000)},${Math.round(pos.getZ(vi) * 2000)}`;
        let list = vertToTris.get(key);
        if (!list) {
          list = [t];
          vertToTris.set(key, list);
        } else {
          // Union with first triangle for sub-part island
          union(parentPart, t, list[0]);
          // Union only with coplanar neighbors (dot > 0.96 -> stops at sharp 90-deg edges!)
          const nx = triNx[t], ny = triNy[t], nz = triNz[t];
          for (let j = 0; j < list.length; j++) {
            const o = list[j];
            if (nx * triNx[o] + ny * triNy[o] + nz * triNz[o] > 0.96) {
              union(parentFace, t, o);
              break;
            }
          }
          list.push(t);
        }
      }
    }

    const islandIds = new Int32Array(triCount);
    const faceGroupIds = new Int32Array(triCount);
    for (let t = 0; t < triCount; t++) {
      islandIds[t] = find(parentPart, t);
      faceGroupIds[t] = find(parentFace, t);
    }
    mesh.userData.islandIds = islandIds;
    mesh.userData.faceGroupIds = faceGroupIds;

    // Initialize vertex color buffer to original CAD color, and set material base color to white
    const colors = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      colors[i * 3] = orig.r;
      colors[i * 3 + 1] = orig.g;
      colors[i * 3 + 2] = orig.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    mat.color.set('#ffffff');
    mat.vertexColors = true;
    mat.needsUpdate = true;
    mesh.userData.paintReady = true;
    return true;
  }, []);

  // Apply both module-wide customColors AND granular sub-part/brush paintStrokes live!
  const applyColorsToScene = useCallback(
    (colorMap, strokes = []) => {
      const map = colorMap || {};
      const tmpColor = new THREE.Color();
      const meshByKey = new Map();

      // 1. Reset / apply module-level base colors
      for (const mesh of paintableMeshesRef.current) {
        if (mesh.userData?.meshKey) meshByKey.set(mesh.userData.meshKey, mesh);
        const partId = mesh.userData?.paintPartId;
        if (!partId) continue;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat || !mat.color) continue;
          if (!mat.userData.origColor) {
            mat.userData.origColor = mat.color.clone();
          }
          const base = map[partId] ? tmpColor.set(map[partId]) : mat.userData.origColor;
          if (mesh.userData.paintReady && mesh.geometry?.attributes?.color) {
            mat.color.set('#ffffff');
            const cAttr = mesh.geometry.attributes.color;
            const arr = cAttr.array;
            for (let i = 0; i < cAttr.count; i++) {
              arr[i * 3] = base.r;
              arr[i * 3 + 1] = base.g;
              arr[i * 3 + 2] = base.b;
            }
            cAttr.needsUpdate = true;
          } else {
            mat.color.copy(base);
          }
        }
      }

      // 2. Replay granular Sub-Part Island & Freehand Brush strokes
      const invMat = new THREE.Matrix4();
      const localCenter = new THREE.Vector3();
      const worldPt = new THREE.Vector3();
      const triCenter = new THREE.Vector3();

      for (const st of strokes || []) {
        if (st.type === 'part' || st.type === 'face') {
          const mesh = meshByKey.get(st.meshKey);
          if (!mesh || !ensureVertexPaintReady(mesh)) continue;
          const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const fill = st.hex ? tmpColor.set(st.hex) : mat.userData.origColor;
          const ids = st.type === 'face' ? mesh.userData.faceGroupIds : mesh.userData.islandIds;
          const targetId = st.type === 'face' ? st.faceGroupId : st.islandId;
          const cAttr = mesh.geometry.attributes.color;
          const arr = cAttr.array;
          for (let t = 0; t < ids.length; t++) {
            if (ids[t] === targetId) {
              for (let k = 0; k < 3; k++) {
                const idx = (t * 3 + k) * 3;
                arr[idx] = fill.r;
                arr[idx + 1] = fill.g;
                arr[idx + 2] = fill.b;
              }
            }
          }
          cAttr.needsUpdate = true;
        } else if (st.type === 'brush' && Array.isArray(st.point)) {
          worldPt.set(st.point[0], st.point[1], st.point[2]);
          const r = Number(st.radius) || 0.018;
          const rSq = r * r;
          for (const mesh of paintableMeshesRef.current) {
            if (!mesh.visible) continue;
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            const wb = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
            if (wb.distanceToPoint(worldPt) > r) continue;
            if (!ensureVertexPaintReady(mesh)) continue;

            const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            const fill = st.hex ? tmpColor.set(st.hex) : mat.userData.origColor;
            invMat.copy(mesh.matrixWorld).invert();
            localCenter.copy(worldPt).applyMatrix4(invMat);

            const pos = mesh.geometry.attributes.position;
            const cAttr = mesh.geometry.attributes.color;
            const arr = cAttr.array;
            const triCount = Math.floor(pos.count / 3);
            let touched = false;
            for (let t = 0; t < triCount; t++) {
              const i0 = t * 3;
              triCenter.set(
                (pos.getX(i0) + pos.getX(i0 + 1) + pos.getX(i0 + 2)) / 3,
                (pos.getY(i0) + pos.getY(i0 + 1) + pos.getY(i0 + 2)) / 3,
                (pos.getZ(i0) + pos.getZ(i0 + 1) + pos.getZ(i0 + 2)) / 3
              );
              if (triCenter.distanceToSquared(localCenter) <= rSq) {
                touched = true;
                for (let k = 0; k < 3; k++) {
                  const idx = (i0 + k) * 3;
                  arr[idx] = fill.r;
                  arr[idx + 1] = fill.g;
                  arr[idx + 2] = fill.b;
                }
              }
            }
            if (touched) cAttr.needsUpdate = true;
          }
        }
      }

      // 3. Apply Workpiece colors (Red / Black / Metal Cups + Coin)
      const wpMats = wpMatsRef.current;
      if (wpMats) {
        const entries = [
          ['wp_red', wpMats.redPlastic],
          ['wp_black', wpMats.blackPlastic],
          ['wp_metal', wpMats.metal],
          ['wp_coin', wpMats.coin],
        ];
        for (const [id, mat] of entries) {
          if (!mat.userData.origColor) {
            mat.userData.origColor = mat.color.clone();
          }
          if (map[id]) {
            mat.color.set(map[id]);
          } else {
            mat.color.copy(mat.userData.origColor);
          }
        }
      }
    },
    [ensureVertexPaintReady]
  );

  useEffect(() => {
    applyColorsToScene(customColors, paintStrokes);
  }, [customColors, paintStrokes, applyColorsToScene]);

  // Render glowing Electric-Blue selection highlight over currently selected CAD Faces / Sub-Parts!
  useEffect(() => {
    const overlay = selectionOverlayRef.current;
    if (!overlay) return;
    if (!paintModeActive || !selectedTargets || selectedTargets.length === 0) {
      overlay.visible = false;
      return;
    }
    const meshByKey = new Map();
    for (const m of paintableMeshesRef.current) {
      if (m.userData?.meshKey) meshByKey.set(m.userData.meshKey, m);
    }
    const pts = [];
    const v = new THREE.Vector3();
    for (const sel of selectedTargets) {
      const mesh = meshByKey.get(sel.meshKey);
      if (!mesh || !ensureVertexPaintReady(mesh)) continue;
      mesh.updateWorldMatrix(true, false);
      const pos = mesh.geometry.attributes.position;
      const ids = sel.type === 'face' ? mesh.userData.faceGroupIds : mesh.userData.islandIds;
      const targetId = sel.type === 'face' ? sel.faceGroupId : sel.islandId;
      for (let t = 0; t < ids.length; t++) {
        if (ids[t] === targetId) {
          for (let k = 0; k < 3; k++) {
            v.fromBufferAttribute(pos, t * 3 + k).applyMatrix4(mesh.matrixWorld);
            pts.push(v.x, v.y, v.z);
          }
        }
      }
    }
    if (pts.length === 0) {
      overlay.visible = false;
      return;
    }
    const newGeo = new THREE.BufferGeometry();
    newGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    newGeo.computeVertexNormals();
    if (overlay.geometry) overlay.geometry.dispose();
    overlay.geometry = newGeo;
    overlay.visible = true;
  }, [selectedTargets, paintModeActive, ensureVertexPaintReady]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // 1. Transparent WebGL Renderer over CSS multi-radial studio backdrop!
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    container.appendChild(renderer.domElement);

    // 2. Scene + Soft Studio Lighting (no harsh black shadows)
    const scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(
      34,
      container.clientWidth / container.clientHeight,
      0.01,
      25
    );
    const isoPreset = CAMERA_VIEWS.find((v) => v.id === 'iso');
    const initFramed = scaleViewForAspect(isoPreset);
    camera.position.set(...initFramed.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.zoomSpeed = 2.6;
    controls.zoomToCursor = true;
    controls.panSpeed = 1.2;
    controls.autoRotateSpeed = 1.6;
    controls.target.set(...isoPreset.target);
    controls.minDistance = 0.12;
    controls.maxDistance = 3.2;
    controls.maxPolarAngle = Math.PI * 0.98;
    controlsRef.current = controls;

    const hemiLight = new THREE.HemisphereLight('#ffffff', '#94a3b8', 0.8);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.25);
    keyLight.position.set(-1.1, 2.2, -1.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 0.1;
    keyLight.shadow.camera.far = 5;
    keyLight.shadow.camera.left = -0.8;
    keyLight.shadow.camera.right = 0.8;
    keyLight.shadow.camera.top = 0.8;
    keyLight.shadow.camera.bottom = -0.8;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#dbeafe', 0.55);
    fillLight.position.set(1.4, 1.2, 1.2);
    scene.add(fillLight);

    // 3. Architectural CAD Floor Grid with Electric Blue (#1b8ff5) Center Axes
    const grid = new THREE.GridHelper(4.8, 48, '#1b8ff5', '#c7d6e8');
    grid.position.y = -0.0005;
    grid.material.transparent = true;
    grid.material.opacity = 0.72;
    scene.add(grid);
    gridRef.current = grid;

    // Subtle soft contact shadow plane (transparent except shadows!)
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      new THREE.ShadowMaterial({ opacity: 0.12 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.0002;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    // Optional Coordinate Axes [X]
    const axes = new THREE.AxesHelper(0.45);
    axes.visible = false;
    scene.add(axes);
    axesRef.current = axes;

    // 4. Load EXACT CAD Model: /models/conveyor_station.glb + Crisp Navy-Charcoal CAD Edges
    const cadRoot = new THREE.Group();
    scene.add(cadRoot);
    cadGroupRef.current = cadRoot;

    // Glowing Electric-Blue Selection Highlight Overlay for Select-First CAD Face / Sub-Part Painting
    const selectionOverlay = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: '#1b8ff5',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    selectionOverlay.visible = false;
    selectionOverlay.renderOrder = 5;
    scene.add(selectionOverlay);
    selectionOverlayRef.current = selectionOverlay;

    // Dedicated Rotary Gate Pivot Group (holds the EXACT detached CAD butterfly gate triangles!)
    const gatePivotGroup = new THREE.Group();
    gatePivotGroup.position.set(GATE_PIVOT_X, 0, GATE_PIVOT_Z);
    cadRoot.add(gatePivotGroup);

    // Dedicated Magazine Ejector Group (holds the EXACT detached CAD L-slider + clevis nut + chrome rod!)
    const CYL_AXIS_X = -0.1408;
    const CYL_AXIS_Y = 0.1631;
    const ejectorAssembly = new THREE.Group();
    cadRoot.add(ejectorAssembly);

    // Gleaming Chrome Pneumatic Piston Rod seated inside the real CAD cylinder barrel & clevis
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.14,
      metalness: 0.94,
    });
    const rodLen = 0.135;
    const pistonRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0030, 0.0030, rodLen, 18).rotateX(Math.PI / 2),
      chromeMat
    );
    pistonRod.castShadow = true;
    // Tip sits inside the real CAD clevis (Z = -0.032), rear extends deep inside cylinder barrel (+0.103)
    pistonRod.position.set(CYL_AXIS_X, CYL_AXIS_Y, -0.032 + rodLen / 2);
    ejectorAssembly.add(pistonRod);

    const edgeMaterial = new THREE.LineBasicMaterial({
      color: '#0f2d5c',
      transparent: true,
      opacity: 0.72,
    });

    let disposed = false;
    const loader = new GLTFLoader();
    loader.load(
      '/models/conveyor_station.glb',
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        model.position.set(MODEL_OFFSET_X, MODEL_OFFSET_Y, MODEL_OFFSET_Z);

        const classifyMeshPartId = (mesh) => {
          let cur = mesh;
          let nauo = '';
          while (cur) {
            if (cur.name && cur.name.includes('NAUO')) {
              nauo = cur.name;
              break;
            }
            cur = cur.parent;
          }
          if (nauo.includes('NAUO1')) return 'valve_unit';
          if (nauo.includes('NAUO2')) return 'magazine_body';
          if (nauo.includes('NAUO4')) return 'profile_plate';
          if (nauo.includes('NAUO3')) {
            const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            if (m?.color && m.color.b > m.color.r * 1.25 && m.color.b > 0.22) {
              return 'belt';
            }
            return 'conveyor_frame';
          }
          return 'conveyor_frame';
        };

        const meshes = [];
        let totalTris = 0;
        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            // Clone materials per mesh so painting one module never bleeds onto another!
            if (Array.isArray(child.material)) {
              child.material = child.material.map((m) => m.clone());
            } else if (child.material) {
              child.material = child.material.clone();
            }
            child.userData.paintPartId = classifyMeshPartId(child);
            meshes.push(child);
            if (child.geometry?.index) {
              totalTris += Math.floor(child.geometry.index.count / 3);
            }

            const matsList = Array.isArray(child.material) ? child.material : [child.material];
            matsList.forEach((mat) => {
              if (!mat || !mat.color) return;
              const { r, g, b } = mat.color;
              const sat = Math.max(r, g, b) - Math.min(r, g, b);
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              if (sat < 0.08 && lum > 0.55) {
                mat.color.multiplyScalar(0.9);
                mat.metalness = 0.48;
                mat.roughness = 0.36;
              } else if (sat < 0.08 && lum > 0.22) {
                mat.metalness = 0.58;
                mat.roughness = 0.34;
              } else if (lum < 0.16) {
                mat.metalness = 0.18;
                mat.roughness = 0.52;
              } else {
                mat.metalness = 0.2;
                mat.roughness = 0.38;
              }
              mat.envMapIntensity = 0.58;
            });
          }
        });

        cadRoot.add(model);
        model.updateMatrixWorld(true);

        // 1. Fix CAD bug: cleanly detach & move misplaced B1 back-side sensor onto the outer side rail
        const origMeshes = [...meshes];
        for (const child of origMeshes) {
          const movedB1 = detachAndMoveB1Sensor(child);
          if (movedB1) {
            movedB1.userData.paintPartId = 'conveyor_frame';
            cadRoot.add(movedB1);
            meshes.push(movedB1);
          }
          // Repair ONLY the exact 30x22mm cutout hole in the original blue belt (prim 6) — no edge outline!
          const holePatch = repairBeltCutout(child);
          if (holePatch) {
            holePatch.userData.paintPartId = 'belt';
            cadRoot.add(holePatch);
            paintableMeshesRef.current.push(holePatch);
          }
          // Strip static gray Magazine laser rod so our dynamic red laser beam replaces it cleanly
          stripStaticMagLaserRod(child);
        }

        // Hide static CAD red laser lines (prim 7) — replaced by dynamic occlusion-aware beams that stop on workpieces!
        for (const child of origMeshes) {
          const m = Array.isArray(child.material) ? child.material[0] : child.material;
          if (m?.color && m.color.r > 0.85 && m.color.g < 0.1 && m.color.b < 0.1) {
            child.visible = false;
          }
        }

        // 2. Detach the EXACT CAD Rotary Sorting Gate butterfly plate & Magazine Ejector Slider!
        for (const child of origMeshes) {
          const detachedGate = detachRotaryGateFromMesh(child);
          if (detachedGate) {
            detachedGate.userData.paintPartId = 'separator';
            gatePivotGroup.add(detachedGate);
            meshes.push(detachedGate);
          }
          const detachedEjector = detachMagazineEjectorFromMesh(child);
          if (detachedEjector) {
            detachedEjector.userData.paintPartId = 'ejector_slide';
            ejectorAssembly.add(detachedEjector);
            meshes.push(detachedEjector);
          }
        }

        // Register all paintable CAD meshes with stable deterministic keys and apply saved colors + strokes!
        const allPaintables = [...paintableMeshesRef.current, ...meshes];
        allPaintables.forEach((m, idx) => {
          m.userData.meshKey = `cad_${idx}`;
        });
        paintableMeshesRef.current = allPaintables;
        applyColorsToScene(customColorsRef.current, paintStrokesRef.current);

        setTriLabel(`${(totalTris / 1000).toFixed(1)}K สามเหลี่ยม`);

        const box = new THREE.Box3().setFromObject(cadRoot);
        const boxHelper = new THREE.Box3Helper(box, new THREE.Color('#1b8ff5'));
        boxHelper.visible = false;
        scene.add(boxHelper);
        bboxRef.current = boxHelper;

        // Reveal the 3D scene IMMEDIATELY (0 stall!) and glide camera in smoothly
        setLoadProgress(100);
        setLoadStage('พร้อมใช้งานแล้ว');
        const framedIso = scaleViewForAspect(isoPreset);
        camera.position.set(
          framedIso.pos[0] * 1.15,
          framedIso.pos[1] * 1.15,
          framedIso.pos[2] * 1.15
        );
        cameraTargetPresetRef.current = framedIso;

        setTimeout(() => {
          if (disposed) return;
          setCadLoaded(true);
          setTimeout(() => {
            if (!disposed) setOverlayMounted(false);
          }, 420);
        }, 120);

        // Attach crisp CAD Edges progressively in the background (1 chunk per frame, zero freeze!)
        edgeObjectsRef.current = [];
        let meshIdx = 0;
        const buildEdgesBackground = () => {
          if (disposed || meshIdx >= meshes.length) return;
          const startT = performance.now();
          while (meshIdx < meshes.length && performance.now() - startT < 10) {
            const child = meshes[meshIdx++];
            try {
              const edgesGeo = new THREE.EdgesGeometry(child.geometry, 32);
              const lineSegs = new THREE.LineSegments(edgesGeo, edgeMaterial);
              lineSegs.renderOrder = 1;
              child.add(lineSegs);
              edgeObjectsRef.current.push(lineSegs);
            } catch {
              // ignore
            }
          }
          if (meshIdx < meshes.length) {
            requestAnimationFrame(buildEdgesBackground);
          }
        };
        setTimeout(() => requestAnimationFrame(buildEdgesBackground), 180);
      },
      (xhr) => {
        if (disposed) return;
        if (xhr.total > 0) {
          const pct = Math.min(92, Math.round((xhr.loaded / xhr.total) * 92));
          setLoadProgress(Math.max(12, pct));
        }
      },
      (err) => {
        if (disposed) return;
        console.error('Failed to load CAD GLB:', err);
        setCadError('ไม่สามารถโหลดไฟล์โมเดล CAD (conveyor_station.glb) ได้');
      }
    );

    // 5. Dynamic Festo Hollow Cups (WS2027-WP-001) + Coin (WS2027-WP-002) + Magazine Stack
    const wpMats = {
      metal: new THREE.MeshStandardMaterial({ color: '#d8dee6', roughness: 0.24, metalness: 0.85 }),
      redPlastic: new THREE.MeshStandardMaterial({ color: '#d9481f', roughness: 0.34, metalness: 0.06 }),
      blackPlastic: new THREE.MeshStandardMaterial({ color: '#242930', roughness: 0.44, metalness: 0.1 }),
      coin: new THREE.MeshStandardMaterial({ color: '#e5b84b', roughness: 0.22, metalness: 0.88 }),
    };
    wpMatsRef.current = wpMats;
    applyColorsToScene(customColorsRef.current, paintStrokesRef.current);

    const activeMeshes = new Map();
    const workpiecesGroup = new THREE.Group();
    scene.add(workpiecesGroup);

    const magStackGroup = new THREE.Group();
    magStackGroup.position.set(MAG_TUBE_X, BELT_Y_TOP, MAG_TUBE_Z);
    scene.add(magStackGroup);
    let lastMagSig = '';

    // 4. Live Glowing Magnetic Reed-Switch LEDs on the real CAD cylinder barrel
    const makeReedLed = (zPos) => {
      const mat = new THREE.MeshStandardMaterial({
        color: '#334155',
        emissive: '#000000',
        emissiveIntensity: 0,
        roughness: 0.2,
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 12, 12), mat);
      led.position.set(CYL_AXIS_X + 0.008, CYL_AXIS_Y + 0.012, zPos);
      scene.add(led);
      return mat;
    };
    const reedRetMat = makeReedLed(0.118);
    const reedExtMat = makeReedLed(0.015);

    // 5. Live 3D Indicator LEDs mounted on the 3 Real Conveyor Laser Sensors (B1, B2, B3)
    const makeConvSensorLed = (xPos) => {
      const mat = new THREE.MeshStandardMaterial({
        color: '#334155',
        emissive: '#000000',
        emissiveIntensity: 0,
        roughness: 0.2,
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 14, 14), mat);
      led.position.set(xPos, 0.171, -0.138);
      scene.add(led);
      return mat;
    };
    const convLedB1 = makeConvSensorLed(SENSOR_B1_X);
    const convLedB2 = makeConvSensorLed(SENSOR_B2_X);
    const convLedB3 = makeConvSensorLed(SENSOR_B3_X);

    // 5a. Dynamic Occlusion-Aware Horizontal Laser Beams (B1, B2, B3) — stop cleanly on workpiece outer wall!
    const horizBeamMat = new THREE.MeshBasicMaterial({
      color: '#ff2b2b',
      transparent: true,
      opacity: 0.9,
    });
    const horizBeamGeo = new THREE.CylinderGeometry(0.00065, 0.00065, 1.0, 8).rotateX(Math.PI / 2);
    const horizDotGeo = new THREE.SphereGeometry(0.0018, 12, 12);
    const horizDotMat = new THREE.MeshBasicMaterial({ color: '#ff3b30' });

    const makeHorizLaser = (xPos, yPos, zStart, zEnd) => {
      const beam = new THREE.Mesh(horizBeamGeo, horizBeamMat);
      const len = Math.abs(zEnd - zStart);
      beam.scale.set(1, 1, len);
      beam.position.set(xPos, yPos, (zStart + zEnd) / 2);
      scene.add(beam);

      const dot = new THREE.Mesh(horizDotGeo, horizDotMat);
      dot.visible = false;
      scene.add(dot);
      return { xPos, yPos, zStart, zEnd, beam, dot };
    };

    const horizLasers = [
      makeHorizLaser(SENSOR_B1_X, 0.1608, -0.1235, -0.070),
      makeHorizLaser(SENSOR_B2_X, 0.1604, -0.1235, -0.078),
      makeHorizLaser(SENSOR_B3_X, 0.1608, -0.1235, -0.070),
    ];

    // 5a-2. Magazine Empty Optical Through-Beam Red Laser (along X axis: -0.1631 -> -0.2087 at Y=0.17315, Z=0.00015)
    const MAG_LASER_X_START = -0.1631; // Emitter (+X side)
    const MAG_LASER_X_END = -0.2087;   // Receiver (-X side)
    const MAG_LASER_Y = 0.17315;
    const MAG_LASER_Z = 0.00015;
    const magLaserGeo = new THREE.CylinderGeometry(0.00065, 0.00065, 1.0, 8).rotateZ(Math.PI / 2);
    const magLaserBeam = new THREE.Mesh(magLaserGeo, horizBeamMat);
    scene.add(magLaserBeam);

    const magLaserDot = new THREE.Mesh(horizDotGeo, horizDotMat);
    magLaserDot.visible = false;
    scene.add(magLaserDot);

    // 5b. Overhead Analog 0-10V Laser Distance Sensor Beam + Glowing Hit-Spot Dot
    const hBeamMat = new THREE.MeshBasicMaterial({
      color: '#ff2b2b',
      transparent: true,
      opacity: 0.85,
    });
    const hBeamGeo = new THREE.CylinderGeometry(0.00075, 0.00075, 1.0, 10);
    const hLaserBeam = new THREE.Mesh(hBeamGeo, hBeamMat);
    hLaserBeam.position.set(SENSOR_H_X, (SENSOR_H_LENS_Y + BELT_SURFACE_Y) / 2, SENSOR_H_Z);
    hLaserBeam.scale.set(1, SENSOR_H_LENS_Y - BELT_SURFACE_Y, 1);
    scene.add(hLaserBeam);

    const hHitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0024, 14, 14),
      new THREE.MeshBasicMaterial({ color: '#ff3b30' })
    );
    hHitDot.position.set(SENSOR_H_X, BELT_SURFACE_Y + 0.0006, SENSOR_H_Z);
    scene.add(hHitDot);

    const hHitHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.0024, 0.0052, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#ff3b30',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    hHitHalo.position.set(SENSOR_H_X, BELT_SURFACE_Y + 0.0008, SENSOR_H_Z);
    scene.add(hHitHalo);

    // 6. Soft Translucent White Conveyor Motion Arrows (fade in when moving, disappear when stopped, flip L/R!)
    const beltMotionTex = createBeltMotionTexture();
    const beltMotionMat = new THREE.MeshBasicMaterial({
      map: beltMotionTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const beltMotionStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(0.304, 0.036),
      beltMotionMat
    );
    beltMotionStrip.rotation.x = -Math.PI / 2;
    // Sit 0.5mm ABOVE the exact blue belt top surface (Y = 0.1480 m) so arrows are always cleanly visible!
    beltMotionStrip.position.set(-0.188, 0.1485, BELT_Z_CENTER);
    beltMotionStrip.renderOrder = 2;
    scene.add(beltMotionStrip);

    let rafId = 0;
    let arrowPhase = 0;
    let lastAnimTime = performance.now();
    const desiredPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const dtAnim = Math.min((now - lastAnimTime) / 1000, 0.05);
      lastAnimTime = now;

      if (cameraTargetPresetRef.current) {
        desiredPos.set(...cameraTargetPresetRef.current.pos);
        desiredTarget.set(...cameraTargetPresetRef.current.target);
        camera.position.lerp(desiredPos, 0.12);
        controls.target.lerp(desiredTarget, 0.12);
        if (camera.position.distanceTo(desiredPos) < 0.005) {
          camera.position.copy(desiredPos);
          controls.target.copy(desiredTarget);
          cameraTargetPresetRef.current = null;
        }
      }
      controls.update();

      const snap = snapshotRef.current;
      if (snap) {
        // Exact CAD slider pushing face (+0.0283) -> Ø40mm cup back wall on belt center (-0.0773) = 105.6 mm stroke
        const EJECTOR_STROKE = 0.1056;
        ejectorAssembly.position.z = -(snap.mag_pusher_pos || 0) * EJECTOR_STROKE;

        // Rotate the EXACT CAD Rotary Sorting Gate / Separator smoothly across the belt (~52 deg) and back!
        gatePivotGroup.rotation.y = (snap.sort_pusher_pos || 0) * 0.9;

        // Update cylinder magnetic reed-switch LEDs (Retracted = Blue, Extended = Orange)
        const retOn = !!snap.sensors?.mag_pusher_retracted;
        reedRetMat.color.set(retOn ? '#1b8ff5' : '#334155');
        reedRetMat.emissive.set(retOn ? '#1b8ff5' : '#000000');
        reedRetMat.emissiveIntensity = retOn ? 2.2 : 0;

        const extOn = !!snap.sensors?.mag_pusher_extended;
        reedExtMat.color.set(extOn ? '#fb9020' : '#334155');
        reedExtMat.emissive.set(extOn ? '#fb9020' : '#000000');
        reedExtMat.emissiveIntensity = extOn ? 2.2 : 0;

        // Update the 3 Conveyor Laser Sensor LEDs (B1, B2, B3)
        const setConvLed = (mat, on, hex) => {
          mat.color.set(on ? hex : '#334155');
          mat.emissive.set(on ? hex : '#000000');
          mat.emissiveIntensity = on ? 2.5 : 0;
        };
        setConvLed(convLedB1, !!snap.sensors?.conv_s1_left, '#1b8ff5');
        setConvLed(convLedB2, !!snap.sensors?.conv_s2_mid, '#fb9020');
        setConvLed(convLedB3, !!snap.sensors?.conv_s3_right, '#17a34a');

        // Update Overhead Analog 0-10V Laser Height Beam & Hit Dot dynamically!
        const estopOff = !!snap.estop_engaged;
        hLaserBeam.visible = !estopOff;
        hHitDot.visible = !estopOff;
        hHitHalo.visible = !estopOff;
        if (!estopOff) {
          const measuredH = Math.min(0.068, Math.max(0, (snap.analog_height_mm || 0) / 1000));
          const hitY = BELT_SURFACE_Y + measuredH;
          const beamLen = Math.max(0.004, SENSOR_H_LENS_Y - hitY);
          hLaserBeam.scale.set(1, beamLen, 1);
          hLaserBeam.position.set(SENSOR_H_X, hitY + beamLen / 2, SENSOR_H_Z);
          hHitDot.position.set(SENSOR_H_X, hitY + 0.0008, SENSOR_H_Z);
          hHitHalo.position.set(SENSOR_H_X, hitY + 0.001, SENSOR_H_Z);
        }

        // Update 3 Horizontal Through-Beam Lasers (B1, B2, B3) — stop cleanly at Ø40mm cup outer wall!
        const CUP_R = 0.020;
        for (const hl of horizLasers) {
          hl.beam.visible = !estopOff;
          if (estopOff) {
            hl.dot.visible = false;
            continue;
          }
          let closestZ = hl.zEnd;
          let blocked = false;
          for (const wp of snap.workpieces || []) {
            const [wx, wy, wz] = simToWorldPos(wp);
            // Cup vertically spans [wy, wy + CUP_HEIGHT]
            if (hl.yPos < wy || hl.yPos > wy + CUP_HEIGHT) continue;
            const dx = hl.xPos - wx;
            if (Math.abs(dx) < CUP_R) {
              const dz = Math.sqrt(CUP_R * CUP_R - dx * dx);
              const hitZ = wz - dz; // Front-facing outer wall of cup (facing emitter at zStart = -0.1235)
              if (hitZ > hl.zStart && hitZ < closestZ) {
                closestZ = hitZ;
                blocked = true;
              }
            }
          }
          const len = Math.max(0.002, closestZ - hl.zStart);
          hl.beam.scale.set(1, 1, len);
          hl.beam.position.set(hl.xPos, hl.yPos, hl.zStart + len / 2);
          hl.dot.visible = blocked;
          if (blocked) {
            hl.dot.position.set(hl.xPos, hl.yPos, closestZ - 0.0004);
          }
        }

        // Update Magazine Empty Optical Red Laser (stops on cup wall when Magazine has parts; shoots all the way across when empty!)
        magLaserBeam.visible = !estopOff;
        if (estopOff) {
          magLaserDot.visible = false;
        } else {
          const hasMagParts = (snap.magazine_stack || []).length > 0;
          const ejectingAtMag = (snap.workpieces || []).some(
            (wp) => wp.phase === 'ejecting' && wp.z < 0.22
          );
          const magBlocked = hasMagParts || ejectingAtMag;
          const endX = magBlocked ? MAG_TUBE_X + CUP_R : MAG_LASER_X_END;
          const magLen = Math.max(0.002, Math.abs(MAG_LASER_X_START - endX));
          magLaserBeam.scale.set(magLen, 1, 1);
          magLaserBeam.position.set((MAG_LASER_X_START + endX) / 2, MAG_LASER_Y, MAG_LASER_Z);
          magLaserDot.visible = magBlocked;
          if (magBlocked) {
            magLaserDot.position.set(endX + 0.0004, MAG_LASER_Y, MAG_LASER_Z);
          }
        }

        // Exact 1:1 no-slip physics sync between white belt arrows and workpiece velocity!
        // Strip length = 0.304 m, texture repeat.x = 3.5 -> 1 UV cycle = 0.304 / 3.5 = 0.0869 m
        const isFwd = !!snap.actuators?.conveyor_fwd;
        const isRev = !!snap.actuators?.conveyor_rev;
        const speedMps = Math.abs(snap.belt_speed_mms || 0) / 1000;

        if (isFwd || isRev) {
          beltMotionStrip.scale.x = isRev ? -1 : 1;
          arrowPhase = (arrowPhase + (speedMps * dtAnim * 3.5) / 0.304) % 1;
          beltMotionTex.offset.x = arrowPhase;
        }
        const targetOpacity = isFwd || isRev ? 0.72 : 0.0;
        beltMotionMat.opacity += (targetOpacity - beltMotionMat.opacity) * Math.min(1, dtAnim * 8);
        beltMotionStrip.visible = beltMotionMat.opacity > 0.01;

        const sig = (snap.magazine_stack || [])
          .map((item) => `${item.kind}:${item.has_coin ? 1 : 0}`)
          .join(',');
        if (sig !== lastMagSig) {
          lastMagSig = sig;
          while (magStackGroup.children.length > 0) {
            magStackGroup.remove(magStackGroup.children[0]);
          }
          (snap.magazine_stack || []).forEach((item, idx) => {
            const cup = createWorkpieceMesh(item.kind, !!item.has_coin, wpMats);
            cup.position.y = idx * CUP_HEIGHT;
            magStackGroup.add(cup);
          });
        }
        magStackGroup.position.y = MAG_BASE_Y + (snap.mag_stack_drop || 0) * CUP_HEIGHT;

        const aliveIds = new Set();
        for (const wp of snap.workpieces || []) {
          aliveIds.add(wp.id);
          let mesh = activeMeshes.get(wp.id);
          if (!mesh) {
            mesh = createWorkpieceMesh(wp.kind, !!wp.has_coin, wpMats);
            workpiecesGroup.add(mesh);
            activeMeshes.set(wp.id, mesh);
          }
          const [wx, wy, wz, tiltX = 0] = simToWorldPos(wp);
          mesh.position.set(wx, wy, wz);
          mesh.rotation.x = tiltX;
        }
        for (const [id, mesh] of activeMeshes.entries()) {
          if (!aliveIds.has(id)) {
            workpiecesGroup.remove(mesh);
            activeMeshes.delete(id);
          }
        }
      }

      renderer.render(scene, camera);
    };

    animate();

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Direct 3D Click-to-Paint (Sub-Part Island, Freehand Brush, Whole Module, or Eraser!)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e) => {
      if (!paintModeActiveRef.current) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects([workpiecesGroup, magStackGroup, cadRoot], true);
      for (const hit of hits) {
        if (!hit.object.visible || !hit.object.isMesh) continue;
        const mesh = hit.object;
        const pid = mesh.userData?.paintPartId;
        if (!pid) continue;

        const tool = paintToolRef.current || 'part';
        const hex = tool === 'eraser' ? null : activePaintColorRef.current || '#1b8ff5';

        // Workpiece cup or coin clicked -> update workpiece color directly
        if (pid.startsWith('wp_')) {
          onPaintWorkpieceRef.current?.(pid, hex);
          showToast(hex ? `ลงสี ${PART_LABEL_MAP[pid] || pid}` : `ลบสี ${PART_LABEL_MAP[pid] || pid}`);
          break;
        }

        if (tool === 'module') {
          onPickPartRef.current?.(pid);
          onPaintWorkpieceRef.current?.(pid, hex);
          showToast(`ลงสีทั้งชุด: ${PART_LABEL_MAP[pid] || pid}`);
          break;
        }

        if (tool === 'brush' || tool === 'eraser') {
          const radius = (brushRadiusMmRef.current || 18) / 1000;
          onApplyPaintStrokeRef.current?.({
            type: 'brush',
            point: [hit.point.x, hit.point.y, hit.point.z],
            radius,
            hex,
          });
          showToast(
            tool === 'eraser'
              ? `ลบสีจุดนี้ (${brushRadiusMmRef.current} mm)`
              : `แต้มสีพู่กัน (${brushRadiusMmRef.current} mm)`
          );
          break;
        }

        // 'face' (CAD Face — stops at 90° edges like ENDCAP!) or 'part' (Sub-Part Island):
        // SELECT FIRST so user sees blue highlight before pressing Apply Color!
        if (mesh.userData?.meshKey && typeof hit.faceIndex === 'number') {
          if (ensureVertexPaintReady(mesh)) {
            if (tool === 'face') {
              const faceGroupId = mesh.userData.faceGroupIds?.[hit.faceIndex];
              if (faceGroupId !== undefined) {
                onToggleSelectTargetRef.current?.({
                  type: 'face',
                  meshKey: mesh.userData.meshKey,
                  faceGroupId,
                  label: `ผิวหน้า · ${PART_LABEL_MAP[pid] || 'Station'}`,
                });
                showToast(`เลือกผิวหน้า (${PART_LABEL_MAP[pid] || 'CAD Face'}) — กด "ลงสีส่วนที่เลือก"`);
              }
            } else {
              const islandId = mesh.userData.islandIds?.[hit.faceIndex];
              if (islandId !== undefined) {
                onToggleSelectTargetRef.current?.({
                  type: 'part',
                  meshKey: mesh.userData.meshKey,
                  islandId,
                  label: `ชิ้นย่อย · ${PART_LABEL_MAP[pid] || 'Station'}`,
                });
                showToast(`เลือกชิ้นย่อย (${PART_LABEL_MAP[pid] || 'Sub-Part'}) — กด "ลงสีส่วนที่เลือก"`);
              }
            }
          }
          break;
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      edgeMaterial.dispose();
      beltMotionTex.dispose();
      beltMotionMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [snapshotRef]);

  return (
    <div className={`stage-backdrop ${dockOpen ? 'has-inspector' : ''}`}>
      <div className="viewport-shell">
        <div className="viewport-canvas" ref={containerRef} />

        {/* Smooth Animated Loading Overlay */}
        {overlayMounted && !cadError && (
          <div className={`cad-loading-overlay ${cadLoaded ? 'is-exiting' : ''}`}>
            <div className={`cad-loading-card glass ${cadLoaded ? 'is-exiting' : ''}`}>
              <div className="loader-orbit">
                <span className="orbit-ring orbit-blue" />
                <span className="orbit-ring orbit-orange" />
                <div className="orbit-core">
                  <img src="/logo.png" alt="Initial WCS Automation" />
                </div>
              </div>
              <div className="loader-copy">
                <strong>{loadStage}</strong>
                <span className="mono">Conveyor_Station.STEP · {triLabel} · {loadProgress}%</span>
              </div>
              <div className="load-bar">
                <div
                  className="load-bar-fill"
                  style={{ width: `${Math.max(loadProgress, 10)}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {cadError && (
          <div className="cad-loading-overlay">
            <div className="cad-loading-card glass">
              <strong>{cadError}</strong>
            </div>
          </div>
        )}

        {/* Left Floating Vertical Tool Dock (Exact Initial 3D Viewer style) */}
        <aside className="tool-dock glass" data-tour="sim-tool-dock">
          <button
            type="button"
            className={`dock-btn ${shading === 'edges' ? 'active' : ''}`}
            data-tip="ทึบ + เส้นขอบ"
            onClick={() => setShading('edges')}
          >
            <Box size={19} />
          </button>
          <button
            type="button"
            className={`dock-btn ${shading === 'shaded' ? 'active' : ''}`}
            data-tip="ทึบเรียบ"
            onClick={() => setShading('shaded')}
          >
            <Hexagon size={19} />
          </button>
          <button
            type="button"
            className={`dock-btn ${shading === 'wireframe' ? 'active' : ''}`}
            data-tip="โครงลวด"
            onClick={() => setShading('wireframe')}
          >
            <Triangle size={19} />
          </button>
          <button
            type="button"
            className={`dock-btn ${shading === 'xray' ? 'active' : ''}`}
            data-tip="โปร่งแสง (X-Ray)"
            onClick={() => setShading('xray')}
          >
            <Eye size={19} />
          </button>

          <div className="dock-sep" />

          <button
            type="button"
            className={`dock-btn ${showGrid ? 'active' : ''}`}
            data-tip="พื้นกริด [G]"
            onClick={() => setShowGrid((v) => !v)}
          >
            <Grid3X3 size={19} />
          </button>
          <button
            type="button"
            className={`dock-btn ${showAxes ? 'active' : ''}`}
            data-tip="แกนพิกัด [X]"
            onClick={() => setShowAxes((v) => !v)}
          >
            <Axis3D size={19} />
          </button>
          <button
            type="button"
            className={`dock-btn ${showBbox ? 'active' : ''}`}
            data-tip="กรอบขอบเขต [B]"
            onClick={() => setShowBbox((v) => !v)}
          >
            <Scan size={19} />
          </button>

          <div className="dock-sep" />

          <button
            type="button"
            className={`dock-btn ${autoRotate ? 'active' : ''}`}
            data-tip="หมุนอัตโนมัติ [R]"
            onClick={() => setAutoRotate((v) => !v)}
          >
            <RotateCw size={19} />
          </button>
          <button
            type="button"
            className="dock-btn"
            data-tip="พอดีหน้าจอ [F]"
            onClick={fitToScreen}
          >
            <Maximize2 size={19} />
          </button>
        </aside>

        {/* Bottom Center Floating Camera View Bar (Thai + Ctrl+1..7 SolidWorks hotkeys) */}
        <nav className="view-bar glass" data-tour="sim-camera-bar" aria-label="Camera Views">
          {CAMERA_VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={`view-btn ${activeView === v.id ? 'active' : ''}`}
              onClick={() => triggerView(v)}
              title={`${v.label} (${v.en}) — กด Ctrl+${v.key} หรือ ${v.key}`}
            >
              {v.label}
            </button>
          ))}
        </nav>

        {/* View Change Toast */}
        {viewToast && <div className="view-toast">{viewToast}</div>}

        {/* Magazine Empty Banner + 1-Click Refill */}
        {snapshot?.sensors?.mag_empty && !snapshot?.estop_engaged && (
          <div className="mag-empty-banner glass">
            <span className="mag-empty-dot" />
            <span>ชิ้นงานใน Magazine หมดแล้ว (0/{snapshot?.mag_capacity ?? 7})</span>
            <button type="button" className="mag-refill-cta" onClick={onRefillMagazine}>
              <PackagePlus size={14} />
              <span>เติม Magazine (7 ชิ้น)</span>
            </button>
          </div>
        )}

        {/* E-Stop Banner */}
        {snapshot?.estop_engaged && (
          <div className="estop-banner">
            <OctagonAlert size={16} />
            <span>EMERGENCY STOP ACTIVE — ระบบหยุดฉุกเฉิน กรุณาปลดปุ่ม E-Stop</span>
          </div>
        )}
      </div>
    </div>
  );
}
