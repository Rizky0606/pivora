import { boneFKWorldPoses, restBoneWorldPoses, rotatePoint } from "./animationEvaluator";
import { uid, type Bone, type Clip, type Keyframe, type ProjectDoc } from "./model";
import { solveTwoBoneIK } from "./twoBoneSolver";

const smooth = (t: number) => t * t * (3 - 2 * t);

function curve(points: readonly (readonly [number, number])[], t: number): number {
  for (let i = 1; i < points.length; i++) {
    const [end, value] = points[i]!;
    if (t <= end) {
      const [start, previous] = points[i - 1]!;
      return previous + (value - previous) * smooth((t - start) / (end - start));
    }
  }
  return points.at(-1)![1];
}

const WALK_ROLL = [[0, -11], [0.20, 0], [0.68, 0], [1, 23]] as const;
const RUN_ROLL = [[0, -6], [0.30, 0], [0.60, 2], [1, 29]] as const;
const WALK_SWING = [[0, 23], [0.28, 26], [0.70, -14], [1, -11]] as const;
const RUN_SWING = [[0, 29], [0.32, 48], [0.70, -14], [1, -6]] as const;

export function sampleGaitKind(clip: Clip): "walk" | "run" | undefined {
  if (clip.id === "clip-samping-berjalan") return "walk";
  if (clip.id === "clip-samping-berlari") return "run";
}

/** Bake a right-facing, in-place treadmill cycle to ordinary editable FK keys. */
export function bakeSampleGait(doc: ProjectDoc, clip: Clip): void {
  const kind = sampleGaitKind(clip);
  if (!kind) return;
  const running = kind === "run";
  const byId = new Map(doc.bones.map((bone) => [bone.id, bone]));
  const root = byId.get("bone-root");
  const hip = byId.get("bone-pinggul");
  const thigh = byId.get("bone-paha-dekat");
  const shin = byId.get("bone-betis-dekat");
  const foot = byId.get("bone-kaki-dekat");
  if (!root || !hip || !thigh || !shin || !foot) return;
  const legs = [{ thigh, shin, foot }];
  const farThigh = byId.get("bone-paha-jauh"), farShin = byId.get("bone-betis-jauh"), farFoot = byId.get("bone-kaki-jauh");
  if (!farThigh || !farShin || !farFoot) return;
  legs.push({ thigh: farThigh, shin: farShin, foot: farFoot });
  if (hip.parentId !== root.id || legs.some(({ thigh, shin, foot }) =>
    thigh.parentId !== hip.id || shin.parentId !== thigh.id || foot.parentId !== shin.id || foot.restX !== 0 || foot.restY <= 0,
  )) return;
  const rest = restBoneWorldPoses(doc);
  const distance = Math.hypot(shin.restX, shin.restY) + foot.restY;
  const floor = rest.get(thigh.id)!.y + distance * 0.91 + 53 * distance / 330;
  const half = clip.duration / 2;
  const stance = running ? 0.35 : 0.59;
  const scale = distance / 330;
  const tracks = new Map<string, Keyframe[]>();
  const put = (bone: Bone, frame: number, rotation: number, y = bone.restY) => {
    const keys = tracks.get(bone.id) ?? [];
    keys.push({ id: uid("key"), frame, x: bone.restX, y, rotation, interp: "smooth" });
    tracks.set(bone.id, keys);
  };
  const chest = byId.get("bone-dada");
  const head = byId.get("bone-kepala");
  for (let frame = 0; frame < clip.duration; frame++) {
    const cycle = frame / clip.duration * 2 * Math.PI;
    const compression = Math.cos(2 * cycle - (running ? 1.65 : 1.45));
    put(root, frame, root.restRotation, root.restY + scale * (running ? -8 + 20 * compression : -2 + 9 * compression));
    put(hip, frame, hip.restRotation + (running ? 4 : 0) + 2.4 * Math.cos(cycle));
    if (chest) put(chest, frame, chest.restRotation + (running ? 9 : 2) - 3.6 * Math.cos(cycle - 0.24));
    if (head) put(head, frame, head.restRotation - (running ? 8 : 1) + 1.4 * Math.cos(cycle - 0.55));
    for (const [side, sign] of [["dekat", 1], ["jauh", -1]] as const) {
      const arm = byId.get(`bone-lengan-atas-${side}`);
      const elbow = byId.get(`bone-lengan-bawah-${side}`);
      const hand = byId.get(`bone-tangan-${side}`);
      const swing = Math.cos(cycle - (running ? 0.22 : 0.34)) * sign;
      if (arm) put(arm, frame, (running ? 3 : 5) + swing * (running ? 27 : 17));
      if (elbow) put(elbow, frame, (running ? -76 : -21) + (running ? 10 : 8) * Math.cos(cycle - 0.75) * sign);
      if (hand) put(hand, frame, 8 * Math.cos(cycle - 0.95) * sign);
    }
  }
  const bodyClip = { ...clip, tracks: [...tracks].map(([boneId, keys]) => ({ boneId, keys })) };
  for (let frame = 0; frame < clip.duration; frame++) {
    const poses = boneFKWorldPoses(doc, bodyClip, frame);
    const parent = poses.get(hip.id)!;
    for (const [index, leg] of legs.entries()) {
      const phase = (frame + index * half) % clip.duration / clip.duration;
      const planted = phase < stance;
      const t = planted ? phase / stance : (phase - stance) / (1 - stance);
      const front = running ? 0.29 : 0.32, back = running ? -0.38 : -0.31;
      const travel = planted ? front + (back - front) * t : back + (front - back) * smooth(t);
      const rotation = curve(planted ? (running ? RUN_ROLL : WALK_ROLL) : (running ? RUN_SWING : WALK_SWING), t);
      // A runner picks up the trailing foot earlier and reaches down later.
      const lift = planted ? 0 : (running ? 0.42 : 0.19) * distance * Math.sin(Math.PI * t) ** (running ? 1.2 : 2);
      // The stance shoe rolls about the heel or toe of its sole, not the ankle.
      const edgeX = (rotation < 0 ? -38 : 104) * scale;
      const soleY = 53 * scale;
      const sole = rotatePoint(edgeX, soleY, rotation);
      const target = { x: rest.get(leg.thigh.id)!.x + travel * distance + edgeX - sole.x, y: floor - lift - sole.y };
      const origin = poses.get(leg.thigh.id)!;
      const solution = solveTwoBoneIK({
        root: origin, parentRotation: parent.rotation, childOffset: { x: leg.shin.restX, y: leg.shin.restY },
        childLength: leg.foot.restY, currentElbow: poses.get(leg.shin.id)!, target,
        pole: { x: origin.x + distance, y: origin.y },
      });
      if (!solution) return;
      put(leg.thigh, frame, solution.upperRotation);
      put(leg.shin, frame, solution.lowerRotation);
      put(leg.foot, frame, rotation - parent.rotation - solution.upperRotation - solution.lowerRotation);
    }
  }
  clip.tracks = clip.tracks.filter((track) => !tracks.has(track.boneId));
  for (const [boneId, keys] of tracks) clip.tracks.push({ boneId, keys });
}
