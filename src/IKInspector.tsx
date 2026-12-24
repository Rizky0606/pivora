import { sampleIKTarget } from "./animationEvaluator";
import { NumField, ToolButton } from "./editorControls";
import type { UpdateDoc } from "./editorTypes";
import { ensureIKTargetKey, resolveTwoBoneIKChain } from "./inverseKinematics";
import {
  MAX_IK_COORD,
  activeClip,
  uid,
  type Bone,
  type Clip,
  type IKAngleLimit,
  type IKConstraintTrack,
  type IKPoint,
  type IKTargetKeyframe,
  type Interp,
  type ProjectDoc,
} from "./model";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clampCoord = (value: number) => clamp(value, -MAX_IK_COORD, MAX_IK_COORD);
const boundedPoint = ({ x, y }: IKPoint) => ({ x: clampCoord(x), y: clampCoord(y) });
const axes = ["x", "y"] as const;
const joints = [["upperLimit", "atas"], ["lowerLimit", "bawah"]] as const;

type JointLimit = (typeof joints)[number][0];

export function IKInspector({
  doc,
  clip,
  bone,
  frame,
  beginGesture,
  endGesture,
  updateDoc,
  onActivateIK,
  onRemoveIKConstraint,
  setFrame,
}: {
  doc: ProjectDoc;
  clip: Clip;
  bone: Bone;
  frame: number;
  beginGesture: () => void;
  endGesture: () => void;
  updateDoc: UpdateDoc;
  onActivateIK: () => void;
  onRemoveIKConstraint: (lowerBoneId: string) => void;
  setFrame: (frame: number) => void;
}) {
  const tracks = clip.ikTracks;
  const findTrack = (source: Clip) => source.ikTracks?.find((track) => track.lowerBoneId === bone.id);
  const track = findTrack(clip);
  const overlaps = tracks?.some(({ upperBoneId, lowerBoneId }) =>
    upperBoneId === bone.id || lowerBoneId === bone.id ||
    upperBoneId === bone.parentId || lowerBoneId === bone.parentId,
  );
  const chain = !track && bone.parentId && !overlaps ? resolveTwoBoneIKChain(doc, clip, frame, bone.id) : null;
  if (!track && !chain) return null;

  const sample = track ? sampleIKTarget(track, clip, frame) : null;
  const pole = sample?.pole;
  let keyAtFrame: IKTargetKeyframe | undefined;
  let previous: IKTargetKeyframe | undefined;
  let next: IKTargetKeyframe | undefined;
  if (track) {
    let first: IKTargetKeyframe | undefined;
    let last: IKTargetKeyframe | undefined;
    for (const key of track.keys) {
      if (!first || key.frame < first.frame) first = key;
      if (!last || key.frame > last.frame) last = key;
      if (key.frame === frame) keyAtFrame = key;
      else if (key.frame < frame && (!previous || key.frame > previous.frame)) previous = key;
      else if (key.frame > frame && (!next || key.frame < next.frame)) next = key;
    }
    if (clip.loop) {
      previous ??= last;
      next ??= first;
    }
  }
  const gesture = { onBegin: beginGesture, onEnd: endGesture };

  const patchTrack = (patch: (target: IKConstraintTrack, draftClip: Clip) => void, record = true) => {
    updateDoc((draft) => {
      const draftClip = activeClip(draft);
      const target = findTrack(draftClip);
      if (target) patch(target, draftClip);
    }, record);
  };
  const patchKey = (patch: (key: IKTargetKeyframe) => void, record = true) =>
    patchTrack((target, draftClip) => patch(ensureIKTargetKey(target, draftClip, frame)), record);
  const setBlend = (blend: number, record = true) => patchKey((key) => {
    key.blend = blend;
    if (blend < 1) key.locked = false;
  }, record);
  const setLimit = (joint: JointLimit, side: keyof IKAngleLimit, value: number) => patchTrack((target) => {
    const limit = target[joint];
    if (limit) limit[side] = side === "min" ? clamp(value, -180, limit.max) : clamp(value, limit.min, 180);
  }, false);
  const deleteKey = () => {
    if (!track || !keyAtFrame) return;
    if (track.keys.length === 1) onRemoveIKConstraint(bone.id);
    else patchTrack((target) => { target.keys = target.keys.filter((key) => key.frame !== frame); });
  };

  return (
    <section aria-label="IK lanjutan" className="flex flex-col gap-3 rounded-xl bg-[var(--surface-2)] p-3">
      <div>
        <h3 className="text-xs font-bold">IK lanjutan</h3>
        <p className="text-[11px] text-[var(--dim)]">Atur target animasi rantai dua bone pada klip ini.</p>
      </div>
      {chain && (
        <ToolButton label="Tambah constraint IK" onClick={() => {
          updateDoc((draft) => {
            const draftClip = activeClip(draft);
            const target = boundedPoint(chain.tip);
            const keys: IKTargetKeyframe[] = [{
              id: uid("ik"), frame, target, pole: null, blend: 1, locked: false, interp: "linear",
            }];
            if (frame > 0) keys.unshift({
              id: uid("ik"), frame: 0, target: { ...target }, pole: null, blend: 0, locked: false, interp: "step",
            });
            (draftClip.ikTracks ??= []).push({
              upperBoneId: chain.upperBoneId,
              lowerBoneId: chain.lowerBoneId,
              keys,
            });
          });
          onActivateIK();
        }}>Tambah constraint IK</ToolButton>
      )}
      {track && sample && (
        <>
          <div className="flex flex-wrap gap-2">
            <ToolButton label="Aktifkan alat IK" onClick={onActivateIK}>Aktifkan alat IK</ToolButton>
            <ToolButton label="Hapus constraint IK" onClick={() => onRemoveIKConstraint(bone.id)}>Hapus constraint IK</ToolButton>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {axes.map((axis) => (
              <NumField key={axis} label={`Target ${axis.toUpperCase()}`} value={sample.target[axis]}
                min={-MAX_IK_COORD} max={MAX_IK_COORD} {...gesture}
                onChange={(value) => patchKey((key) => { key.target[axis] = clampCoord(value); }, false)} />
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={pole != null} onChange={(event) => {
              const enabled = event.currentTarget.checked;
              const elbow = enabled ? resolveTwoBoneIKChain(doc, clip, frame, bone.id)?.currentElbow : null;
              patchKey((key) => { key.pole = enabled ? boundedPoint(elbow ?? key.target) : null; });
            }} />
            Gunakan pole
          </label>
          {pole && (
            <div className="grid grid-cols-2 gap-2">
              {axes.map((axis) => (
                <NumField key={axis} label={`Pole ${axis.toUpperCase()}`} value={pole[axis]}
                  min={-MAX_IK_COORD} max={MAX_IK_COORD} {...gesture}
                  onChange={(value) => patchKey((key) => { if (key.pole) key.pole[axis] = clampCoord(value); }, false)} />
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            {([["IK", 1], ["FK", 0]] as const).map(([label, blend]) => (
              <button key={label} type="button" aria-pressed={sample.blend === blend} onClick={() => setBlend(blend)}
                className={`rounded-lg border px-2.5 py-1.5 text-sm ${sample.blend === blend ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]" : "border-[var(--border)] hover:border-[var(--dim)]"}`}>
                {label}
              </button>
            ))}
            <NumField label="Blend IK (%)" value={sample.blend * 100} min={0} max={100} {...gesture}
              onChange={(value) => setBlend(clamp(value / 100, 0, 1), false)} />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={sample.locked} onChange={(event) => {
              const locked = event.currentTarget.checked;
              const planted = locked && sample.blend < 1 ? resolveTwoBoneIKChain(doc, clip, frame, bone.id)?.tip : undefined;
              patchKey((key) => {
                if (planted) key.target = boundedPoint(planted);
                key.locked = locked;
              });
            }} />
            Kunci kaki
          </label>
          <p className="text-[11px] text-[var(--dim)]">Kunci kaki menahan posisi target dengan IK penuh sampai key berikutnya.</p>
          <div className="flex flex-col gap-2">
            <p className="text-[11px] text-[var(--dim)]">Batas sudut adalah selisih dari rotasi lokal rest pose (°).</p>
            {joints.map(([joint, name]) => {
              const limit = track[joint];
              return (
                <div key={joint}>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={limit !== undefined} onChange={(event) => {
                      const enabled = event.currentTarget.checked;
                      patchTrack((target) => {
                        if (enabled) target[joint] = { min: -180, max: 180 };
                        else delete target[joint];
                      });
                    }} />
                    Batasi bone {name}
                  </label>
                  {limit && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <NumField label={`Minimum bone ${name} (°)`} value={limit.min} min={-180} max={limit.max} {...gesture}
                        onChange={(value) => setLimit(joint, "min", value)} />
                      <NumField label={`Maksimum bone ${name} (°)`} value={limit.max} min={limit.min} max={180} {...gesture}
                        onChange={(value) => setLimit(joint, "max", value)} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <ToolButton label="Key target IK sebelumnya" disabled={!previous || previous.frame === frame}
              onClick={() => { if (previous) setFrame(previous.frame); }}>‹ Key</ToolButton>
            <ToolButton label="Key target IK berikutnya" disabled={!next || next.frame === frame}
              onClick={() => { if (next) setFrame(next.frame); }}>Key ›</ToolButton>
            <ToolButton label="Tambah key target IK" disabled={Boolean(keyAtFrame)}
              onClick={() => patchTrack((target, draftClip) => { ensureIKTargetKey(target, draftClip, frame); })}>Tambah key target IK</ToolButton>
            <ToolButton label="Hapus key target IK" disabled={!keyAtFrame} onClick={deleteKey}>Hapus key target IK</ToolButton>
          </div>
          {keyAtFrame && (
            <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
              <span>Interpolasi target IK</span>
              <select value={keyAtFrame.interp} onChange={(event) => {
                const interp = event.currentTarget.value as Interp;
                patchKey((key) => { key.interp = interp; });
              }} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]">
                <option value="smooth">Smooth (kurva natural)</option>
                <option value="easeInOut">Ease in-out (berhenti di tiap key)</option>
                <option value="linear">Linear</option>
                <option value="step">Step (tahan, lalu lompat)</option>
              </select>
            </label>
          )}
        </>
      )}
    </section>
  );
}
