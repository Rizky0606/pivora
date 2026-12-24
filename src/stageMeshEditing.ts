import { ensureMeshKey, setMeshWeight } from "./mesh";
import { MESH_COORD_LIMIT, type MeshAttachment, type MeshPoint, type ProjectDoc, type Slot } from "./model";
import { distanceToSegment } from "./stageViewport";

export function meshSlot(slot: Slot): slot is Slot & { attachment: MeshAttachment } {
  return slot.attachment.kind === "mesh";
}

function replaceSlot(doc: ProjectDoc, index: number, slot: Slot): ProjectDoc {
  const slots = doc.slots.slice();
  slots[index] = slot;
  return { ...doc, slots };
}

export function moveMeshVertex(doc: ProjectDoc, slotId: string, index: number, position: MeshPoint, pose?: { clipId: string; frame: number }): ProjectDoc {
  const slotIndex = doc.slots.findIndex((slot) => slot.id === slotId);
  const slot = doc.slots[slotIndex];
  if (!slot || slot.locked || !meshSlot(slot) || !slot.attachment.vertices[index]) return doc;
  const point = {
    x: Math.max(-MESH_COORD_LIMIT, Math.min(MESH_COORD_LIMIT, position.x)),
    y: Math.max(-MESH_COORD_LIMIT, Math.min(MESH_COORD_LIMIT, position.y)),
  };
  if (!pose) {
    const vertex = slot.attachment.vertices[index]!;
    if (vertex.x === point.x && vertex.y === point.y) return doc;
    const vertices = slot.attachment.vertices.slice();
    vertices[index] = { ...vertex, ...point };
    return replaceSlot(doc, slotIndex, { ...slot, attachment: { ...slot.attachment, vertices } });
  }

  const clipIndex = doc.clips.findIndex((clip) => clip.id === pose.clipId);
  const clip = doc.clips[clipIndex];
  if (!clip || pose.frame < 0 || pose.frame >= clip.duration) return doc;
  const trackIndex = clip.meshTracks?.findIndex((track) => track.slotId === slotId) ?? -1;
  const track = clip.meshTracks?.[trackIndex];
  const keyIndex = track?.keys.findIndex((key) => key.frame === pose.frame) ?? -1;
  const existing = track?.keys[keyIndex];
  const previous = existing?.offsets[index];
  if (previous && previous.x === point.x && previous.y === point.y) return doc;

  const draft = { ...clip, meshTracks: clip.meshTracks?.slice() ?? [] };
  if (track) draft.meshTracks[trackIndex] = { ...track, keys: track.keys.slice() };
  if (existing) {
    const offsets = existing.offsets.slice();
    offsets[index] = point;
    draft.meshTracks[trackIndex]!.keys[keyIndex] = { ...existing, offsets };
  } else {
    ensureMeshKey(draft, slot, pose.frame).offsets[index] = point;
  }
  const clips = doc.clips.slice();
  clips[clipIndex] = draft;
  return { ...doc, clips };
}

export function paintMeshWeights(doc: ProjectDoc, slotId: string, points: readonly MeshPoint[], from: MeshPoint, to: MeshPoint, radius: number, visited: Set<number>, boneId: string, weight: number): ProjectDoc {
  const index = doc.slots.findIndex((slot) => slot.id === slotId);
  const slot = doc.slots[index];
  if (!slot || slot.locked || !meshSlot(slot) || !doc.bones.some((bone) => bone.id === boneId)) return doc;
  let vertices: MeshAttachment["vertices"] | undefined;
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    const vertex = slot.attachment.vertices[i];
    if (!point || !vertex || visited.has(i) || distanceToSegment(point, from, to) > radius) continue;
    visited.add(i);
    if ((vertex.weights.find((entry) => entry.boneId === boneId)?.weight ?? 0) === weight) continue;
    const next = { ...vertex, weights: vertex.weights.map((entry) => ({ ...entry })) };
    setMeshWeight(next, boneId, weight);
    (vertices ??= slot.attachment.vertices.slice())[i] = next;
  }
  return vertices ? replaceSlot(doc, index, { ...slot, attachment: { ...slot.attachment, vertices } }) : doc;
}

export function meshContainsPoint(points: readonly MeshPoint[], triangles: MeshAttachment["triangles"], point: MeshPoint): boolean {
  const side = (a: MeshPoint, b: MeshPoint, c: MeshPoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return triangles.some(([i, j, k]) => {
    const a = points[i];
    const b = points[j];
    const c = points[k];
    if (!a || !b || !c || Math.abs(side(a, b, c)) < 1e-8) return false;
    const ab = side(a, b, point);
    const bc = side(b, c, point);
    const ca = side(c, a, point);
    return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
  });
}
