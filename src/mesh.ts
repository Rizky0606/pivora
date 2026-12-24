import { meshOffsetsAt, type MeshWorldBasis } from "./animationEvaluator";
import {
  MAX_MESH_GRID,
  MAX_MESH_INFLUENCES,
  uid,
  type Clip,
  type MeshAttachment,
  type MeshKeyframe,
  type MeshPoint,
  type MeshVertex,
  type Slot,
} from "./model";

export function createGridMesh(assetId: string, cols: number, rows: number): MeshAttachment {
  const gridSize = (size: number) => Math.max(1, Math.min(MAX_MESH_GRID, Math.trunc(size) || 1));
  const width = gridSize(cols);
  const height = gridSize(rows);
  const vertices: MeshVertex[] = [];
  const triangles: MeshAttachment["triangles"] = [];
  for (let row = 0; row <= height; row += 1) {
    for (let col = 0; col <= width; col += 1) {
      const x = col / width;
      const y = row / height;
      vertices.push({ x, y, u: x, v: y, weights: [] });
      if (row < height && col < width) {
        const a = row * (width + 1) + col;
        const c = a + width + 1;
        triangles.push([a, a + 1, c + 1], [a, c + 1, c]);
      }
    }
  }
  return { kind: "mesh", assetId, vertices, triangles };
}

/** Preserve the painted influence; leave unused weight on the owning slot. */
export function setMeshWeight(vertex: MeshVertex, boneId: string, weight: number): void {
  if (!Number.isFinite(weight)) return;
  const painted = Math.max(0, Math.min(1, weight));
  const weights = vertex.weights;
  const index = weights.findIndex((influence) => influence.boneId === boneId);
  if (painted === 0) {
    if (index >= 0) weights.splice(index, 1);
    return;
  }
  if (painted === 1) {
    weights.splice(0, weights.length, { boneId, weight: painted });
    return;
  }
  let paintedIndex = index;
  if (paintedIndex < 0) {
    paintedIndex = weights.length;
    if (weights.length === MAX_MESH_INFLUENCES) {
      // Make room by replacing the weakest influence (latest on a tie).
      paintedIndex = 0;
      for (let i = 1; i < weights.length; i += 1) {
        if (weights[i]!.weight <= weights[paintedIndex]!.weight) paintedIndex = i;
      }
    }
    weights[paintedIndex] = { boneId, weight: painted };
  } else {
    weights[paintedIndex]!.weight = painted;
  }
  let others = 0;
  for (let i = 0; i < weights.length; i += 1) {
    if (i !== paintedIndex) others += weights[i]!.weight;
  }
  const remaining = 1 - painted;
  if (others > remaining) {
    const scale = remaining / others;
    for (let i = 0; i < weights.length; i += 1) {
      if (i !== paintedIndex) weights[i]!.weight *= scale;
    }
  }
}

export function ensureMeshKey(clip: Clip, slot: Slot & { attachment: MeshAttachment }, frame: number): MeshKeyframe {
  const tracks = (clip.meshTracks ??= []);
  let track = tracks.find((item) => item.slotId === slot.id);
  if (!track) {
    track = { slotId: slot.id, keys: [] };
    tracks.push(track);
  }
  const existing = track.keys.find((key) => key.frame === frame);
  if (existing) return existing;
  const sampled = meshOffsetsAt(clip, slot.id, frame);
  const key: MeshKeyframe = {
    id: uid("mesh-key"),
    frame,
    interp: "linear",
    offsets: slot.attachment.vertices.map((_, i) => ({ x: sampled?.[i]?.x ?? 0, y: sampled?.[i]?.y ?? 0 })),
  };
  track.keys.push(key);
  track.keys.sort((a, b) => a.frame - b.frame);
  return key;
}

/** Convert a world-space drag into a normalized mesh offset, if the basis is invertible. */
export function meshPointDelta(basis: MeshWorldBasis, dx: number, dy: number): MeshPoint | null {
  const { xx, xy, yx, yy } = basis;
  const determinant = xx * yy - xy * yx;
  const columnProduct = Math.hypot(xx, xy) * Math.hypot(yx, yy);
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= Number.EPSILON * columnProduct) return null;
  return { x: (yy * dx - yx * dy) / determinant, y: (xx * dy - xy * dx) / determinant };
}
