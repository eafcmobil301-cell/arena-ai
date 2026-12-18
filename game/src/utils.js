// Shared helpers
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core";

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function toPersianDigits(s) {
  return String(s).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}

export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(2, "0")}`;
}

export function formatTimePersian(seconds) {
  return toPersianDigits(formatTime(seconds));
}

/**
 * Reparent a node under a new parent while preserving its world transform.
 * Works for meshes and TransformNodes (uses matrix decompose, no assumptions
 * about Babylon's setParent semantics).
 */
export function reparentPreserve(node, parent) {
  const world = node.getWorldMatrix().clone();
  node.parent = parent;
  if (parent) parent.computeWorldMatrix(true);
  // NOTE: Matrix has no invertToNew() in Babylon 9 — invert into a fresh clone of Identity
  const inv = Matrix.Identity().clone();
  const src = parent ? parent.getWorldMatrix() : Matrix.Identity();
  src.invertToRef(inv);
  const local = inv.multiply(world);
  if (node.rotationQuaternion) {
    local.decompose(node.scaling, node.rotationQuaternion, node.position);
  } else {
    const q = new Quaternion();
    local.decompose(node.scaling, q, node.position);
    node.rotationQuaternion = q;
  }
  node.computeWorldMatrix(true);
}

/** Combined world-space bounding box of a node subtree (via its meshes). */
export function subtreeBounds(node) {
  const meshes = node.getChildMeshes ? node.getChildMeshes() : [];
  let min = null;
  let max = null;
  for (const m of meshes) {
    m.computeWorldMatrix(true);
    const bi = m.getBoundingInfo();
    if (!bi) continue;
    const b = bi.boundingBox;
    if (!min) {
      min = b.minimumWorld.clone();
      max = b.maximumWorld.clone();
    } else {
      min = Vector3.Minimize(min, b.minimumWorld);
      max = Vector3.Maximize(max, b.maximumWorld);
    }
  }
  if (!min) return null;
  return { min, max, center: min.add(max).scale(0.5), size: max.subtract(min) };
}

/** Recursively tint PBR materials of a model (car paint selection). */
export function tintModel(root, hex) {
  const color = hexToColor3(hex);
  const meshes = root.getChildMeshes ? root.getChildMeshes() : [];
  for (const m of meshes) {
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const mat of mats) {
      if (!mat || !mat.albedoColor) continue;
      const n = (mat.name || "").toLowerCase();
      if (/glass|window|tyre|tire|wheel|rim|light|lamp|chrome|mirror|dark|black/.test(n)) continue;
      if (mat.alpha !== undefined && mat.alpha < 0.95) continue; // transparent parts
      // Only tint clearly paint-like (reasonably bright, not metallic trim)
      const avg = (mat.albedoColor.r + mat.albedoColor.g + mat.albedoColor.b) / 3;
      if (avg < 0.06) continue; // keep black trim black
      mat.albedoColor = color;
      if (mat.metallic !== undefined && mat.metallic > 0.75) mat.metallic = 0.35;
    }
  }
}

export function hexToColor3(hex) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return { r, g, b }; // plain object; callers wrap with Color3
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
