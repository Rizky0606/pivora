import { useState, type Dispatch, type SetStateAction } from "react";
import { IKInspector } from "./IKInspector";
import { MeshInspector, type MeshEditSettings } from "./MeshInspector";
import {
  boneLocalAt,
  boneWorldPoses,
  effectiveSequenceFrames,
  effectiveSpriteAssetId,
  rotatePoint,
  sequenceAt,
  slotTransformAt,
  slotWorld,
} from "./animationEvaluator";
import { Icon, ICONS, NumField, SectionTitle, ToolButton } from "./editorControls";
import type { Mode, UpdateDoc } from "./editorTypes";
import {
  CANVAS_PRESETS,
  MAX_EXPOSURE_OFFSET,
  activeClip,
  partRoleInfo,
  uid,
  wouldCycle,
  type Asset,
  type Bone,
  type Clip,
  type Interp,
  type Keyframe,
  type ProjectDoc,
  type SeqFrame,
  type Slot,
  type SlotTransform,
  type SlotTransformKeyframe,
} from "./model";
import {
  ALL_PRESET_CLIPS, BONE_ROLE_LABELS, PRESET_CLIPS, SIDE_PRESET_CLIPS,
  applyPresetAfterRigCompletion, applyPresetClip, presetCompatibility,
} from "./animationPresets";

export function SlotInspector({
  doc,
  clip,
  slot,
  frame,
  mode,
  setMode,
  transform,
  keyAtFrame,
  ensureTransformKey,
  thumb,
  beginGesture,
  endGesture,
  updateDoc,
  onDelete,
  onAppendFrames,
  onEditCel,
  onAddCel,
  onDuplicateCel,
  onSelectBone,
  onOpenSlice,
  showNotice,
  meshSettings,
  setMeshSettings,
  onEditMesh,
  onRevertMesh,
  setFrame,
}: {
  doc: ProjectDoc;
  clip: Clip;
  slot: Slot;
  frame: number;
  mode: Mode;
  setMode: (mode: Mode) => void;
  transform: SlotTransform;
  keyAtFrame: SlotTransformKeyframe | null;
  ensureTransformKey: (draft: ProjectDoc, slotId: string, atFrame: number) => SlotTransformKeyframe;
  thumb: (asset: Asset) => string | null;
  beginGesture: () => void;
  endGesture: () => void;
  updateDoc: UpdateDoc;
  onDelete: () => void;
  onAppendFrames: () => void;
  onEditCel: () => void;
  onAddCel: () => void;
  onDuplicateCel: (exposureId?: string) => void;
  onSelectBone: (id: string) => void;
  onOpenSlice: (tab: "potong" | "perbaiki") => void;
  showNotice: (text: string) => void;
  meshSettings: MeshEditSettings;
  setMeshSettings: Dispatch<SetStateAction<MeshEditSettings>>;
  onEditMesh: () => void;
  onRevertMesh: () => void;
  setFrame: (frame: number) => void;
}) {
  const patch = (values: Partial<Slot>, record = false) =>
    updateDoc((draft) => {
      const s = draft.slots.find((x) => x.id === slot.id);
      if (s) Object.assign(s, values);
    }, record);
  const patchTransform = (values: Partial<SlotTransform>) =>
    updateDoc((draft) => {
      if (mode === "rig") {
        const target = draft.slots.find((item) => item.id === slot.id);
        if (target) Object.assign(target, values);
      } else {
        const key = ensureTransformKey(draft, slot.id, frame);
        Object.assign(key, values);
      }
    }, false);

  const currentAsset =
    slot.attachment.kind !== "sequence"
      ? doc.assets.find((a) => a.id === effectiveSpriteAssetId(clip, slot, frame))
      : (() => {
          const frames = effectiveSequenceFrames(clip, slot) ?? [];
          const hit = sequenceAt(frames, frame, slot.attachment.loop);
          return doc.assets.find((a) => a.id === (hit?.assetId ?? frames[0]?.assetId));
        })();

  const attachToBone = (boneId: string | null) => {
    const bonePoses = boneWorldPoses(doc, clip, frame);
    const world = slotWorld(slot, bonePoses);
    updateDoc((draft) => {
      const s = draft.slots.find((x) => x.id === slot.id);
      if (!s) return;
      s.boneId = boneId;
      if (!boneId) {
        s.x = world.x;
        s.y = world.y;
        s.rotation = world.rotation;
      } else {
        const bonePose = bonePoses.get(boneId);
        if (bonePose) {
          const local = rotatePoint(world.x - bonePose.x, world.y - bonePose.y, -bonePose.rotation);
          s.x = local.x;
          s.y = local.y;
          s.rotation = world.rotation - bonePose.rotation;
        }
      }
    });
    if (boneId) {
      const boneName = doc.bones.find((b) => b.id === boneId)?.name;
      showNotice(`Slot "${slot.name}" terpasang ke bone ${boneName ?? ""}. Posisinya dipertahankan.`);
    }
  };

  const setPivot = (pivotX: number, pivotY: number) => {
    if (!currentAsset) return;
    const bonePoses = boneWorldPoses(doc, clip, frame);
    const poseTransform = slotTransformAt(clip, slot, frame);
    const transform = mode === "rig"
      ? { x: slot.x, y: slot.y, rotation: slot.rotation, scaleX: slot.scaleX, scaleY: slot.scaleY }
      : poseTransform;
    const world = slotWorld({ ...slot, ...transform }, bonePoses);
    const boneRotation = slot.boneId ? (bonePoses.get(slot.boneId)?.rotation ?? 0) : 0;
    const deltaImg = {
      x: (pivotX - slot.pivotX) * currentAsset.width * transform.scaleX,
      y: (pivotY - slot.pivotY) * currentAsset.height * transform.scaleY,
    };
    const deltaWorld = rotatePoint(deltaImg.x, deltaImg.y, world.rotation);
    const deltaLocal = rotatePoint(deltaWorld.x, deltaWorld.y, -boneRotation);
    if (mode === "rig") {
      patch({ pivotX, pivotY, x: transform.x + deltaLocal.x, y: transform.y + deltaLocal.y }, false);
    } else {
      updateDoc((draft) => {
        const target = draft.slots.find((item) => item.id === slot.id);
        if (target) {
          target.pivotX = pivotX;
          target.pivotY = pivotY;
        }
        const key = ensureTransformKey(draft, slot.id, frame);
        key.x = transform.x + deltaLocal.x;
        key.y = transform.y + deltaLocal.y;
      }, false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle>
        Inspector slot — {slot.attachment.kind === "sequence" ? "frame per frame" : slot.attachment.kind === "mesh" ? "mesh" : "potongan gambar"}
      </SectionTitle>
      <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
        <span>Nama slot</span>
        <input
          aria-label="Nama slot"
          value={slot.name}
          onFocus={beginGesture}
          onBlur={endGesture}
          onChange={(e) => patch({ name: e.target.value })}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
        <span>Terpasang ke bone</span>
        <select
          aria-label="Bone tempat slot terpasang"
          value={slot.boneId ?? ""}
          onChange={(e) => attachToBone(e.target.value || null)}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
        >
          <option value="">Berdiri sendiri (tanpa bone)</option>
          {doc.bones.map((bone) => (
            <option key={bone.id} value={bone.id}>
              {bone.name}
            </option>
          ))}
        </select>
      </label>
      {slot.boneId && (
        <button
          type="button"
          className="self-start text-xs font-semibold text-[var(--teal)] underline"
          onClick={() => slot.boneId && onSelectBone(slot.boneId)}
        >
          Pilih bone {doc.bones.find((b) => b.id === slot.boneId)?.name}
        </button>
      )}

      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold">{mode === "rig" ? "Transform statis" : `Transform frame ${frame}`}</p>
            <p className="text-[11px] text-[var(--dim)]">{mode === "rig" ? "Nilai dasar slot sebelum animasi." : keyAtFrame ? "Ada key transform." : "Belum ada key — ubah nilai untuk membuatnya."}</p>
          </div>
          <div className="flex gap-1">
            <button type="button" aria-pressed={mode === "rig"} onClick={() => setMode("rig")} className={`rounded-md px-2 py-1 text-[11px] font-bold ${mode === "rig" ? "bg-[var(--teal)] text-[#04211c]" : "bg-[var(--surface)]"}`}>Rig</button>
            <button type="button" aria-pressed={mode === "pose"} onClick={() => setMode("pose")} className={`rounded-md px-2 py-1 text-[11px] font-bold ${mode === "pose" ? "bg-[var(--teal)] text-[#04211c]" : "bg-[var(--surface)]"}`}>Pose</button>
            {mode === "pose" && <button type="button" aria-label={`Tambah key transform frame ${frame}`} onClick={() => updateDoc((draft) => { ensureTransformKey(draft, slot.id, frame); })} className="rounded-md bg-[var(--surface)] px-2 py-1 text-[11px] font-bold">◆ Key</button>}
          </div>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
        <NumField label="Posisi X" value={mode === "rig" ? slot.x : transform.x} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchTransform({ x: v })} />
        <NumField label="Posisi Y" value={mode === "rig" ? slot.y : transform.y} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchTransform({ y: v })} />
        <NumField label="Rotasi (°)" value={mode === "rig" ? slot.rotation : transform.rotation} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchTransform({ rotation: v })} />
        <NumField label="Skala X" value={mode === "rig" ? slot.scaleX : transform.scaleX} step={0.05} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchTransform({ scaleX: v })} />
        <NumField label="Skala Y" value={mode === "rig" ? slot.scaleY : transform.scaleY} step={0.05} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchTransform({ scaleY: v })} />
        <NumField label="Opacity %" value={(mode === "rig" ? slot.opacity : transform.opacity) * 100} min={0} max={100} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchTransform({ opacity: Math.max(0, Math.min(1, v / 100)) })} />
        </div>
        {mode === "pose" && keyAtFrame && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="rounded-md bg-[var(--surface)] px-2 py-1 text-[11px] font-semibold" onClick={() => updateDoc((draft) => {
              const track = activeClip(draft).slotTracks?.find((item) => item.slotId === slot.id);
              if (track) track.keys = track.keys.filter((key) => key.frame !== frame);
            })}>Hapus key</button>
            <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
              <span>Interpolasi</span>
              <select aria-label="Interpolasi transform slot" value={keyAtFrame.interp} onChange={(e) => {
                const interp = e.target.value as Interp;
                updateDoc((draft) => { ensureTransformKey(draft, slot.id, frame).interp = interp; });
              }} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]">
                <option value="smooth">Smooth</option>
                <option value="easeInOut">Ease in-out</option>
                <option value="linear">Linear</option>
                <option value="step">Step</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
              <span>Spin segmen</span>
              <select aria-label="Mode spin key transform slot" value={keyAtFrame.rotationMode ?? "legacy"} onChange={(e) => {
                const mode = e.target.value as "legacy" | "shortest" | "continuous";
                updateDoc((draft) => {
                  const key = ensureTransformKey(draft, slot.id, frame);
                  if (mode === "legacy") delete key.rotationMode;
                  else key.rotationMode = mode;
                });
              }} className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]">
                <option value="legacy">Legacy</option>
                <option value="shortest">Shortest</option>
                <option value="continuous">Continuous</option>
              </select>
            </label>
          </div>
        )}
      </div>

      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <p className="text-xs font-bold text-[var(--text)]">Pivot / titik registrasi</p>
        <p className="mt-0.5 text-[11px] text-[var(--dim)]">
          Titik putar gambar. Drag titik kuning di kanvas dengan alat Pivot,
          atau atur persennya. Gambar tidak bergeser saat pivot diubah.
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <NumField label="Pivot X %" value={slot.pivotX * 100} step={1} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => setPivot(v / 100, slot.pivotY)} />
          <NumField label="Pivot Y %" value={slot.pivotY * 100} step={1} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => setPivot(slot.pivotX, v / 100)} />
          <button
            type="button"
            className="self-end rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-xs font-semibold"
            onClick={() => {
              beginGesture();
              setPivot(0.5, 0.5);
              endGesture();
            }}
          >
            Ke tengah
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <ToolButton
          label={`${slot.visible ? "Sembunyikan" : "Tampilkan"} slot`}
          active={slot.visible}
          onClick={() => patch({ visible: !slot.visible }, true)}
        >
          {slot.visible ? "Terlihat" : "Tersembunyi"}
        </ToolButton>
        <ToolButton
          label={`${slot.locked ? "Buka kunci" : "Kunci"} slot`}
          active={slot.locked}
          onClick={() => patch({ locked: !slot.locked }, true)}
        >
          {slot.locked ? "Terkunci" : "Kunci"}
        </ToolButton>
        <ToolButton
          label="Duplikat slot"
          onClick={() =>
            updateDoc((draft) => {
              const copy: Slot = JSON.parse(JSON.stringify(slot)) as Slot;
              copy.id = uid("slot");
              copy.name = `${slot.name} salinan`;
              copy.z = draft.slots.reduce((m, s) => Math.max(m, s.z), 0) + 1;
              copy.x += 24;
              copy.y += 24;
              for (const clipDraft of draft.clips) {
                const meshTrack = clipDraft.meshTracks?.find((track) => track.slotId === slot.id);
                if (copy.attachment.kind === "mesh" && meshTrack) {
                  (clipDraft.meshTracks ??= []).push({
                    slotId: copy.id,
                    keys: meshTrack.keys.map((key) => ({
                      ...key,
                      id: uid("mesh-key"),
                      offsets: key.offsets.map((offset) => ({ ...offset })),
                    })),
                  });
                }
                const swaps = clipDraft.attachmentSwaps?.[slot.id];
                if (copy.attachment.kind !== "sequence" && swaps?.length) {
                  (clipDraft.attachmentSwaps ??= {})[copy.id] = swaps.map((swap) => ({ ...swap }));
                }
                const sourceTrack = clipDraft.slotTracks?.find((track) => track.slotId === slot.id);
                if (sourceTrack) {
                  (clipDraft.slotTracks ??= []).push({
                    slotId: copy.id,
                    keys: sourceTrack.keys.map((key) => ({
                      ...key,
                      id: uid("slot-key"),
                      x: key.x + 24,
                      y: key.y + 24,
                    })),
                  });
                }
              }
              if (copy.attachment.kind === "sequence") {
                copy.attachment.frames = copy.attachment.frames.map((f) => ({
                  ...f,
                  id: uid("frm"),
                }));
              }
              draft.slots.push(copy);
            })
          }
        >
          <Icon d={ICONS.copy} /> Duplikat
        </ToolButton>
        <ToolButton label="Hapus slot" onClick={onDelete}>
          <Icon d={ICONS.trash} /> Hapus
        </ToolButton>
      </div>

      {slot.sourceId && (
        <div className="rounded-xl border border-[var(--teal)]/50 bg-[var(--teal)]/10 p-3 text-xs">
          <p className="font-bold text-[var(--teal)]">
            Hasil potongan gambar utuh
            {slot.partRole ? ` · peran ${partRoleInfo(slot.partRole).label}` : ""}
          </p>
          <p className="mt-1 leading-relaxed text-[var(--dim)]">
            {slot.boneId
              ? `Sudah terpasang ke bone ${doc.bones.find((b) => b.id === slot.boneId)?.name ?? ""}.`
              : "Belum terpasang ke bone — buat rig dari ruang potong gambar."}{" "}
            Gambar sumber aslinya tersimpan utuh dan tidak diubah.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenSlice("potong")}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold"
            >
              ✂ Potong ulang
            </button>
            <button
              type="button"
              onClick={() => onOpenSlice("perbaiki")}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold"
            >
              🖌 Patch / rapikan tepi
            </button>
          </div>
        </div>
      )}

      {slot.attachment.kind !== "sequence" && (
        <MeshInspector
          doc={doc}
          clip={clip}
          slot={slot}
          frame={frame}
          mode={mode}
          setMode={setMode}
          updateDoc={updateDoc}
          beginGesture={beginGesture}
          endGesture={endGesture}
          meshSettings={meshSettings}
          setMeshSettings={setMeshSettings}
          onEditMesh={onEditMesh}
          onRevertMesh={onRevertMesh}
          setFrame={setFrame}
        />
      )}

      {slot.attachment.kind !== "sequence" && (
        <div className="rounded-xl bg-[var(--surface-2)] p-3 text-xs text-[var(--dim)]">
          <p>
            Gambar: <span className="text-[var(--text)]">{currentAsset?.name ?? "—"}</span>
            {currentAsset ? ` · ${currentAsset.width}×${currentAsset.height}px` : ""}
          </p>
          {slot.attachment.kind === "sprite" && <button
            type="button"
            disabled={slot.locked}
            className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--text)] disabled:opacity-35"
            onClick={() =>
              updateDoc((draft) => {
                const s = draft.slots.find((x) => x.id === slot.id);
                if (s && s.attachment.kind === "sprite") {
                  s.attachment = {
                    kind: "sequence",
                    loop: true,
                    frames: [{ id: uid("frm"), assetId: s.attachment.assetId, duration: 2 }],
                  };
                }
              })
            }
          >
            Ubah jadi urutan frame per frame
          </button>}
          <SwapEditor
            doc={doc}
            clip={clip}
            slot={slot}
            frame={frame}
            updateDoc={updateDoc}
            showNotice={showNotice}
          />
        </div>
      )}

      {slot.attachment.kind === "sequence" && (
        <SequenceEditor
          doc={doc}
          clip={clip}
          slot={slot}
          frame={frame}
          thumb={thumb}
          beginGesture={beginGesture}
          endGesture={endGesture}
          updateDoc={updateDoc}
          onAppendFrames={onAppendFrames}
          onEditCel={onEditCel}
          onAddCel={onAddCel}
          onDuplicateCel={onDuplicateCel}
        />
      )}
    </div>
  );
}


/**
 * Timed attachment swaps for an image slot in the active clip
 * (e.g. open hand -> fist at the punch beat). Stored on the clip, so
 * each clip can swap at its own beats; preview/export share it.
 */

function SwapEditor({
  doc,
  clip,
  slot,
  frame,
  updateDoc,
  showNotice,
}: {
  doc: ProjectDoc;
  clip: Clip;
  slot: Slot;
  frame: number;
  updateDoc: UpdateDoc;
  showNotice: (text: string) => void;
}) {
  const swaps = [...(clip.attachmentSwaps?.[slot.id] ?? [])].sort(
    (a, b) => a.frame - b.frame,
  );
  const [assetId, setAssetId] = useState("");
  const chosen = doc.assets.find((asset) => asset.id === assetId)?.id ?? doc.assets[0]?.id ?? "";
  return (
    <fieldset disabled={slot.locked} className="mt-3 min-w-0 border-t border-[var(--border)] pt-3 disabled:opacity-60">
      <p className="font-bold text-[var(--text)]">
        Pergantian gambar terjadwal (clip "{clip.name}")
      </p>
      <p className="mt-0.5 leading-relaxed">
        Ganti gambar slot ini mulai frame tertentu — misalnya tangan
        terbuka jadi kepalan di beat hantaman. Bone, pivot, dan posisi
        tidak berubah. {slot.attachment.kind === "mesh" && "Kisi mesh memakai posisi tekstur relatif yang sama pada gambar pengganti."}
      </p>
      {swaps.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {swaps.map((swap) => (
            <li
              key={`${swap.frame}-${swap.assetId}`}
              className="flex items-center gap-2 rounded-lg bg-[var(--surface)] px-2 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate">
                Frame {swap.frame} →{" "}
                {doc.assets.find((a) => a.id === swap.assetId)?.name ?? "gambar hilang"}
              </span>
              <button
                type="button"
                aria-label={`Hapus pergantian gambar frame ${swap.frame}`}
                className="shrink-0 rounded-md px-2 py-1 font-semibold text-[var(--coral)]"
                onClick={() =>
                  updateDoc((draft) => {
                    const c = activeClip(draft);
                    const list = c.attachmentSwaps?.[slot.id];
                    if (list && c.attachmentSwaps) {
                      c.attachmentSwaps[slot.id] = list.filter(
                        (x) => !(x.frame === swap.frame && x.assetId === swap.assetId),
                      );
                      if (c.attachmentSwaps[slot.id]?.length === 0) {
                        delete c.attachmentSwaps[slot.id];
                      }
                    }
                  })
                }
              >
                Hapus
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <select
          aria-label="Gambar pengganti untuk pergantian terjadwal"
          value={chosen}
          onChange={(e) => setAssetId(e.target.value)}
          className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
        >
          {doc.assets.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text)]"
          onClick={() => {
            if (!chosen) return;
            updateDoc((draft) => {
              const c = activeClip(draft);
              c.attachmentSwaps = c.attachmentSwaps ?? {};
              const list = (c.attachmentSwaps[slot.id] ?? []).filter(
                (x) => x.frame !== frame,
              );
              list.push({ frame, assetId: chosen });
              list.sort((a, b) => a.frame - b.frame);
              c.attachmentSwaps[slot.id] = list;
            });
            showNotice(
              `Slot "${slot.name}" berganti gambar mulai frame ${frame} di clip "${clip.name}".`,
            );
          }}
        >
          Ganti mulai frame {frame}
        </button>
      </div>
    </fieldset>
  );
}

function SequenceEditor({
  doc,
  clip,
  slot,
  frame,
  thumb,
  beginGesture,
  endGesture,
  updateDoc,
  onAppendFrames,
  onEditCel,
  onAddCel,
  onDuplicateCel,
}: {
  doc: ProjectDoc;
  clip: Clip;
  slot: Slot;
  frame: number;
  thumb: (asset: Asset) => string | null;
  beginGesture: () => void;
  endGesture: () => void;
  updateDoc: UpdateDoc;
  onAppendFrames: () => void;
  onEditCel: () => void;
  onAddCel: () => void;
  onDuplicateCel: (exposureId?: string) => void;
}) {
  if (slot.attachment.kind !== "sequence") return null;
  const attachment = slot.attachment;
  const hasOverride = Boolean(clip.sequenceOverrides?.[slot.id]);
  const frames = effectiveSequenceFrames(clip, slot) ?? attachment.frames;
  const hit = sequenceAt(frames, frame, attachment.loop);
  const total = frames.reduce((s, f) => s + Math.max(1, f.duration), 0);
  const activeExposure = hit ? frames[hit.index] : undefined;
  const offsetX = activeExposure?.offsetX ?? 0;
  const offsetY = activeExposure?.offsetY ?? 0;

  const registerExposure = (values: Pick<SeqFrame, "offsetX" | "offsetY">, record = false) => {
    if (slot.locked || !activeExposure) return;
    if ((values.offsetX ?? offsetX) === offsetX && (values.offsetY ?? offsetY) === offsetY) return;
    updateDoc((draft) => {
      const target = draft.slots.find((item) => item.id === slot.id);
      const clipDraft = draft.clips.find((item) => item.id === clip.id);
      if (!target || target.locked || !clipDraft || target.attachment.kind !== "sequence") return;
      const exposures = effectiveSequenceFrames(clipDraft, target) ?? target.attachment.frames;
      const index = exposures.findIndex((item) => item.id === activeExposure.id);
      const exposure = exposures[index];
      if (!exposure) return;
      const overrides = (clipDraft.sequenceOverrides ??= {});
      const localExposures = (overrides[slot.id] ??= exposures.map((item) => ({ ...item })));
      localExposures[index] = { ...exposure, ...values };
    }, record);
  };

  const mutateFrames = (
    mutate: (frames: SeqFrame[]) => void,
    record = true,
  ) =>
    updateDoc((draft) => {
      const s = draft.slots.find((x) => x.id === slot.id);
      if (!s || s.attachment.kind !== "sequence") return;
      const override = activeClip(draft).sequenceOverrides?.[slot.id];
      mutate(override ?? s.attachment.frames);
    }, record);

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[var(--surface-2)] p-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onEditCel} disabled={slot.locked || !slot.visible || !activeExposure} className="flex-1 rounded-lg bg-[var(--teal)] px-3 py-2 text-xs font-bold text-[#04211c] disabled:opacity-40">✎ Gambar cel frame aktif</button>
        <button type="button" onClick={onAddCel} disabled={slot.locked} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold disabled:opacity-40">+ Cel kosong</button>
        <button type="button" onClick={() => onDuplicateCel()} disabled={slot.locked || !activeExposure} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold disabled:opacity-40">Duplikat cel aktif</button>
      </div>
      {activeExposure && (
        <fieldset disabled={slot.locked} className="grid min-w-0 grid-cols-3 gap-2 disabled:opacity-40">
          <legend className="mb-1 text-xs font-bold">Registrasi cel aktif · clip ini</legend>
          <NumField label="Registrasi X (px)" value={offsetX} min={-MAX_EXPOSURE_OFFSET} max={MAX_EXPOSURE_OFFSET} step={0.01} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => registerExposure({ offsetX: Math.max(-MAX_EXPOSURE_OFFSET, Math.min(MAX_EXPOSURE_OFFSET, v)) })} />
          <NumField label="Registrasi Y (px)" value={offsetY} min={-MAX_EXPOSURE_OFFSET} max={MAX_EXPOSURE_OFFSET} step={0.01} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => registerExposure({ offsetY: Math.max(-MAX_EXPOSURE_OFFSET, Math.min(MAX_EXPOSURE_OFFSET, v)) })} />
          <button
            type="button"
            disabled={offsetX === 0 && offsetY === 0}
            onClick={() => registerExposure({ offsetX: 0, offsetY: 0 }, true)}
            className="self-end rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs font-semibold disabled:opacity-40"
          >
            Reset registrasi
          </button>
        </fieldset>
      )}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold">
          Exposure frame per frame
          <span className="block font-normal text-[var(--dim)]">
            Total {total} frame · sekarang gambar {(hit?.index ?? 0) + 1}
            {hasOverride
              ? ` · urutan khusus clip "${clip.name}"`
              : " · urutan yang sama di semua clip"}
          </span>
        </p>
        <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
          <input
            type="checkbox"
            aria-label="Loop urutan frame"
            checked={attachment.loop}
            onChange={(e) =>
              updateDoc((draft) => {
                const s = draft.slots.find((x) => x.id === slot.id);
                if (s && s.attachment.kind === "sequence") s.attachment.loop = e.target.checked;
              })
            }
            className="h-4 w-4 accent-[var(--accent)]"
          />
          Loop
        </label>
      </div>
      {frames.map((seqFrame, index) => {
        const asset = doc.assets.find((a) => a.id === seqFrame.assetId);
        const thumbUrl = asset ? thumb(asset) : null;
        const isCurrent = hit?.index === index;
        return (
          <div
            key={seqFrame.id}
            className={`flex items-center gap-2 rounded-lg border p-1.5 ${
              isCurrent ? "border-[var(--teal)] bg-[var(--surface)]" : "border-transparent bg-[var(--surface)]/70"
            }`}
          >
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={asset?.name ?? `Frame ${index + 1}`}
                className="checkerboard h-10 w-10 shrink-0 rounded object-contain"
              />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[var(--bg)] text-xs text-[var(--dim)]">
                {index + 1}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">
                {index + 1}. {asset?.name ?? "Gambar hilang"}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {(
                  [
                    [1, "on 1s"],
                    [2, "on 2s"],
                    [24, "hold"],
                  ] as [number, string][]
                ).map(([dur, label]) => (
                  <button
                    key={label}
                    type="button"
                    aria-label={`Exposure gambar ${index + 1} ${label}`}
                    aria-pressed={seqFrame.duration === dur}
                    onClick={() =>
                      mutateFrames((frames) => {
                        const f = frames[index];
                        if (f) f.duration = dur;
                      })
                    }
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                      seqFrame.duration === dur
                        ? "bg-[var(--teal)] text-[#04211c]"
                        : "bg-[var(--surface-2)] text-[var(--dim)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <input
                  aria-label={`Durasi exposure gambar ${index + 1} dalam frame`}
                  type="number"
                  min={1}
                  max={480}
                  value={seqFrame.duration}
                  onFocus={beginGesture}
                  onBlur={endGesture}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(480, Number(e.target.value) || 1));
                    mutateFrames((frames) => {
                      const f = frames[index];
                      if (f) f.duration = v;
                    }, false);
                  }}
                  className="w-16 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-xs text-[var(--text)]"
                />
                <span className="text-[11px] text-[var(--dim)]">frame</span>
              </div>
            </div>
            <div className="flex shrink-0 flex-col gap-0.5">
              <button
                type="button"
                aria-label={`Geser gambar ${index + 1} lebih awal`}
                disabled={index === 0}
                onClick={() =>
                  mutateFrames((frames) => {
                    const tmp = frames[index - 1];
                    const cur = frames[index];
                    if (tmp && cur) {
                      frames[index - 1] = cur;
                      frames[index] = tmp;
                    }
                  })
                }
                className="rounded p-1 text-[var(--dim)] disabled:opacity-30"
              >
                <Icon d={ICONS.up} size={13} />
              </button>
              <button
                type="button"
                aria-label={`Geser gambar ${index + 1} lebih akhir`}
                disabled={index === frames.length - 1}
                onClick={() =>
                  mutateFrames((frames) => {
                    const tmp = frames[index + 1];
                    const cur = frames[index];
                    if (tmp && cur) {
                      frames[index + 1] = cur;
                      frames[index] = tmp;
                    }
                  })
                }
                className="rounded p-1 text-[var(--dim)] disabled:opacity-30"
              >
                <Icon d={ICONS.down} size={13} />
              </button>
            </div>
            <div className="flex shrink-0 flex-col gap-0.5">
              <button
                type="button"
                aria-label={`Duplikat gambar ${index + 1}`}
                onClick={() => onDuplicateCel(seqFrame.id)}
                disabled={slot.locked}
                className="rounded p-1 text-[var(--dim)] disabled:opacity-30"
              >
                <Icon d={ICONS.copy} size={13} />
              </button>
              <button
                type="button"
                aria-label={`Hapus gambar ${index + 1} dari urutan`}
                disabled={frames.length <= 1}
                onClick={() =>
                  mutateFrames((frames) => {
                    frames.splice(index, 1);
                  })
                }
                className="rounded p-1 text-[var(--dim)] disabled:opacity-30"
              >
                <Icon d={ICONS.trash} size={13} />
              </button>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        onClick={onAppendFrames}
        className="rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--text)]"
      >
        + Tambah gambar ke urutan ini
      </button>
    </div>
  );
}

export function BoneInspector({
  doc,
  clip,
  bone,
  frame,
  mode,
  setMode,
  beginGesture,
  endGesture,
  updateDoc,
  ensureKey,
  keyAtFrame,
  onDelete,
  onReparent,
  onResetPose,
  onSelectSlot,
  onActivateIK,
  onRemoveIKConstraint,
  setFrame,
}: {
  doc: ProjectDoc;
  clip: Clip;
  bone: Bone;
  frame: number;
  mode: Mode;
  setMode: (m: Mode) => void;
  beginGesture: () => void;
  endGesture: () => void;
  updateDoc: UpdateDoc;
  ensureKey: (draft: ProjectDoc, boneId: string, atFrame: number) => Keyframe;
  keyAtFrame: Keyframe | null;
  onDelete: () => void;
  onReparent: (parentId: string | null) => void;
  onResetPose: () => void;
  onSelectSlot: (id: string) => void;
  onActivateIK: () => void;
  onRemoveIKConstraint: (lowerBoneId: string) => void;
  setFrame: (frame: number) => void;
}) {
  const pose = boneLocalAt(doc, clip, bone, frame);
  const attachedSlots = doc.slots.filter((s) => s.boneId === bone.id);
  const trackKeys = clip.tracks.find((t) => t.boneId === bone.id)?.keys ?? [];

  const patchBone = (values: Partial<Bone>) =>
    updateDoc((draft) => {
      const b = draft.bones.find((x) => x.id === bone.id);
      if (b) Object.assign(b, values);
    }, false);

  const patchPose = (values: Partial<{ x: number; y: number; rotation: number }>) =>
    updateDoc((draft) => {
      const key = ensureKey(draft, bone.id, frame);
      Object.assign(key, values);
    }, false);

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle>Inspector bone</SectionTitle>
      <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
        <span>Nama bone</span>
        <input
          aria-label="Nama bone"
          value={bone.name}
          onFocus={beginGesture}
          onBlur={endGesture}
          onChange={(e) => patchBone({ name: e.target.value })}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
        <span>Bone induk (parent)</span>
        <select
          aria-label="Bone induk"
          value={bone.parentId ?? ""}
          onChange={(e) => onReparent(e.target.value || null)}
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
        >
          <option value="">Tanpa induk (root)</option>
          {doc.bones
            .filter((b) => b.id !== bone.id)
            .map((b) => (
              <option key={b.id} value={b.id} disabled={wouldCycle(doc, bone.id, b.id)}>
                {b.name}
                {wouldCycle(doc, bone.id, b.id) ? " (anak bone ini)" : ""}
              </option>
            ))}
        </select>
      </label>

      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold">Rest pose (mode Rig)</p>
          <button
            type="button"
            onClick={() => setMode("rig")}
            aria-pressed={mode === "rig"}
            className={`rounded-md px-2 py-1 text-[11px] font-bold ${mode === "rig" ? "bg-[var(--teal)] text-[#04211c]" : "bg-[var(--surface)] text-[var(--dim)]"}`}
          >
            Rig
          </button>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <NumField label="Rest X" value={bone.restX} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchBone({ restX: v })} />
          <NumField label="Rest Y" value={bone.restY} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchBone({ restY: v })} />
          <NumField label="Rest rotasi (°)" value={bone.restRotation} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchBone({ restRotation: v })} />
          <NumField label="Panjang bone" value={bone.length} min={10} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchBone({ length: Math.max(10, v) })} />
        </div>
      </div>

      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold">
            Pose frame {frame}
            <span className="block font-normal text-[var(--dim)]">
              {keyAtFrame
                ? "Ada keyframe di frame ini."
                : "Belum ada keyframe — mengubah nilai membuat keyframe."}
            </span>
          </p>
          <button
            type="button"
            onClick={() => setMode("pose")}
            aria-pressed={mode === "pose"}
            className={`rounded-md px-2 py-1 text-[11px] font-bold ${mode === "pose" ? "bg-[var(--teal)] text-[#04211c]" : "bg-[var(--surface)] text-[var(--dim)]"}`}
          >
            Pose
          </button>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <NumField label="Pose X" value={pose.x} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchPose({ x: v })} />
          <NumField label="Pose Y" value={pose.y} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchPose({ y: v })} />
          <NumField label="Pose rotasi (°)" value={pose.rotation} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patchPose({ rotation: v })} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <ToolButton
            label={`Tambah keyframe di frame ${frame}`}
            onClick={() =>
              updateDoc((draft) => {
                ensureKey(draft, bone.id, frame);
              })
            }
          >
            ◆ Keyframe di frame {frame}
          </ToolButton>
          <ToolButton
            label={`Hapus keyframe di frame ${frame}`}
            disabled={!keyAtFrame}
            onClick={() =>
              updateDoc((draft) => {
                const track = activeClip(draft).tracks.find((t) => t.boneId === bone.id);
                if (track) track.keys = track.keys.filter((k) => k.frame !== frame);
              })
            }
          >
            Hapus key
          </ToolButton>
          <ToolButton label="Reset pose semua bone di frame ini ke rest pose" onClick={onResetPose}>
            Reset pose frame ini
          </ToolButton>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-[var(--dim)]">
          Reset pose hanya mengembalikan pose frame ini ke rest pose. Untuk
          memulihkan seluruh karakter contoh ke animasi semula, pakai tombol
          "Reset contoh" di toolbar atas.
        </p>
        {keyAtFrame && (
          <label className="mt-3 flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Interpolasi dari keyframe ini ke berikutnya</span>
            <select
              aria-label="Interpolasi keyframe"
              value={keyAtFrame.interp}
              onChange={(e) => {
                const interp = e.target.value as Interp;
                updateDoc((draft) => {
                  const key = ensureKey(draft, bone.id, frame);
                  key.interp = interp;
                });
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
            >
              <option value="smooth">Smooth (kurva natural)</option>
              <option value="easeInOut">Ease in-out (berhenti di tiap key)</option>
              <option value="linear">Linear</option>
              <option value="step">Step (tahan, lalu lompat)</option>
            </select>
          </label>
        )}
        {keyAtFrame && (
          <label className="mt-2 flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Spin segmen rotasi</span>
            <select
              aria-label="Mode spin keyframe bone"
              value={keyAtFrame.rotationMode ?? "legacy"}
              onChange={(e) => {
                const mode = e.target.value as "legacy" | "shortest" | "continuous";
                updateDoc((draft) => {
                  const key = ensureKey(draft, bone.id, frame);
                  if (mode === "legacy") delete key.rotationMode;
                  else key.rotationMode = mode;
                });
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
            >
              <option value="legacy">Legacy (lama)</option>
              <option value="shortest">Shortest</option>
              <option value="continuous">Continuous</option>
            </select>
          </label>
        )}
        {trackKeys.length > 0 && (
          <p className="mt-2 text-[11px] text-[var(--dim)]">
            Keyframe bone ini: {trackKeys.map((k) => k.frame).sort((a, b) => a - b).join(", ")}
          </p>
        )}
      </div>

      <IKInspector
        key={`${clip.id}:${bone.id}`}
        doc={doc}
        clip={clip}
        bone={bone}
        frame={frame}
        beginGesture={beginGesture}
        endGesture={endGesture}
        updateDoc={updateDoc}
        onActivateIK={onActivateIK}
        onRemoveIKConstraint={onRemoveIKConstraint}
        setFrame={setFrame}
      />

      {attachedSlots.length > 0 && (
        <div>
          <p className="text-xs font-bold">Slot terpasang</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {attachedSlots.map((slot) => (
              <button
                key={slot.id}
                type="button"
                onClick={() => onSelectSlot(slot.id)}
                className="rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5 text-xs font-medium"
              >
                {slot.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <ToolButton label={`Hapus bone ${bone.name}`} onClick={onDelete}>
        <Icon d={ICONS.trash} /> Hapus bone
      </ToolButton>
    </div>
  );
}

export function ProjectInspector({
  doc,
  clip,
  frame,
  setFrame,
  onPlayClip,
  beginGesture,
  endGesture,
  updateDoc,
  showNotice,
}: {
  doc: ProjectDoc;
  clip: Clip;
  frame: number;
  setFrame: (f: number) => void;
  onPlayClip: () => void;
  beginGesture: () => void;
  endGesture: () => void;
  updateDoc: UpdateDoc;
  showNotice: (text: string) => void;
}) {
  const [presetClipId, setPresetClipId] = useState(
    doc.facing === "depan"
      ? (PRESET_CLIPS[2]?.id ?? SIDE_PRESET_CLIPS[2]?.id ?? "")
      : (SIDE_PRESET_CLIPS[2]?.id ?? PRESET_CLIPS[2]?.id ?? ""),
  );
  const [presetMessage, setPresetMessage] = useState("");
  const selectedPreset =
    ALL_PRESET_CLIPS.find((c) => c.id === presetClipId) ?? SIDE_PRESET_CLIPS[2];
  const compatibility = selectedPreset
    ? presetCompatibility(doc, selectedPreset)
    : null;
  const missingPresetBones = compatibility
    ? [...new Set([...compatibility.missingEssential, ...compatibility.missingTracks])]
    : [];
  const presetValue = `${doc.width}x${doc.height}`;
  const isPreset = CANVAS_PRESETS.some((p) => `${p.width}x${p.height}` === presetValue);

  const resizeCanvas = (width: number, height: number) => {
    updateDoc((draft) => {
      const s = Math.min(width / draft.width, height / draft.height);
      const offsetX = (width - draft.width * s) / 2;
      const offsetY = (height - draft.height * s) / 2;
      for (const bone of draft.bones) {
        if (bone.parentId === null) {
          bone.restX = bone.restX * s + offsetX;
          bone.restY = bone.restY * s + offsetY;
        } else {
          bone.restX *= s;
          bone.restY *= s;
        }
        bone.length *= s;
      }
      for (const slot of draft.slots) {
        if (slot.boneId) {
          slot.x *= s;
          slot.y *= s;
        } else {
          slot.x = slot.x * s + offsetX;
          slot.y = slot.y * s + offsetY;
        }
        slot.scaleX *= s;
        slot.scaleY *= s;
      }
      for (const c of draft.clips) {
        for (const track of c.slotTracks ?? []) {
          const slot = draft.slots.find((item) => item.id === track.slotId);
          for (const key of track.keys) {
            if (slot && slot.boneId === null) {
              key.x = key.x * s + offsetX;
              key.y = key.y * s + offsetY;
            } else {
              key.x *= s;
              key.y *= s;
            }
            key.scaleX *= s;
            key.scaleY *= s;
          }
        }
      }
      for (const c of draft.clips) {
        for (const track of c.tracks) {
          const bone = draft.bones.find((b) => b.id === track.boneId);
          for (const k of track.keys) {
            if (bone && bone.parentId === null) {
              k.x = k.x * s + offsetX;
              k.y = k.y * s + offsetY;
            } else {
              k.x *= s;
              k.y *= s;
            }
          }
        }
      }
      for (const source of draft.artworkSources ?? []) {
        source.x = source.x * s + offsetX;
        source.y = source.y * s + offsetY;
        source.scale *= s;
      }
      draft.width = width;
      draft.height = height;
    });
    showNotice(`Kanvas diubah ke ${width}×${height}; isi diskalakan dan dipusatkan.`);
  };

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle>Pengaturan proyek & clip</SectionTitle>
      <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
        <span>Nama proyek</span>
        <input
          aria-label="Nama proyek"
          value={doc.name}
          onFocus={beginGesture}
          onBlur={endGesture}
          onChange={(e) =>
            updateDoc((draft) => {
              draft.name = e.target.value;
            }, false)
          }
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
          <span>Preset kanvas</span>
          <select
            aria-label="Preset kanvas"
            value={isPreset ? presetValue : "custom"}
            onChange={(e) => {
              const preset = CANVAS_PRESETS.find(
                (p) => `${p.width}x${p.height}` === e.target.value,
              );
              if (preset) resizeCanvas(preset.width, preset.height);
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
          >
            {CANVAS_PRESETS.map((p) => (
              <option key={p.label} value={`${p.width}x${p.height}`}>
                {p.label}
              </option>
            ))}
            {!isPreset && (
              <option value="custom">
                {doc.width} × {doc.height}
              </option>
            )}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
          <span>FPS</span>
          <select
            aria-label="FPS proyek"
            value={doc.fps}
            onChange={(e) =>
              updateDoc((draft) => {
                draft.fps = Number(e.target.value);
              })
            }
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
          >
            <option value={24}>24 FPS</option>
            <option value={30}>30 FPS</option>
          </select>
        </label>
      </div>
      <div className="flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-xs text-[var(--dim)]">
          <span>Background</span>
          <select
            aria-label="Background kanvas"
            value={doc.background ? "solid" : "transparent"}
            onChange={(e) =>
              updateDoc((draft) => {
                draft.background = e.target.value === "solid" ? "#20242c" : null;
              })
            }
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
          >
            <option value="transparent">Transparan (alpha)</option>
            <option value="solid">Warna solid</option>
          </select>
        </label>
        {doc.background && (
          <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Warna</span>
            <input
              aria-label="Warna background"
              type="color"
              value={doc.background}
              onChange={(e) =>
                updateDoc((draft) => {
                  draft.background = e.target.value;
                }, false)
              }
              className="h-10 w-14 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1"
            />
          </label>
        )}
      </div>

      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <p className="text-xs font-bold">Clip aktif</p>
        <label className="mt-2 flex flex-col gap-1 text-xs text-[var(--dim)]">
          <span>Nama clip</span>
          <input
            aria-label="Nama clip"
            value={clip.name}
            onFocus={beginGesture}
            onBlur={endGesture}
            onChange={(e) =>
              updateDoc((draft) => {
                activeClip(draft).name = e.target.value;
              }, false)
            }
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
          />
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
            <input
              type="checkbox"
              aria-label="Loop clip (interpolasi menyambung ke awal)"
              checked={clip.loop}
              onChange={(e) =>
                updateDoc((draft) => {
                  activeClip(draft).loop = e.target.checked;
                })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
            Loop clip
          </label>
          <ToolButton
            label="Tambah clip baru"
            onClick={() => {
              const newClip: Clip = {
                id: uid("clip"),
                name: `Clip ${doc.clips.length + 1}`,
                duration: clip.duration,
                loop: true,
                tracks: [],
                markers: [],
              };
              updateDoc((draft) => {
                draft.clips.push(newClip);
                draft.activeClipId = newClip.id;
              });
              setFrame(0);
            }}
          >
            <Icon d={ICONS.plus} /> Clip
          </ToolButton>
          <ToolButton
            label="Duplikat clip aktif"
            onClick={() => {
              const copy: Clip = JSON.parse(JSON.stringify(clip)) as Clip;
              copy.id = uid("clip");
              copy.name = `${clip.name} salinan`;
              updateDoc((draft) => {
                draft.clips.push(copy);
                draft.activeClipId = copy.id;
              });
            }}
          >
            <Icon d={ICONS.copy} /> Duplikat clip
          </ToolButton>
          <ToolButton
            label="Hapus clip aktif"
            disabled={doc.clips.length <= 1}
            onClick={() =>
              updateDoc((draft) => {
                draft.clips = draft.clips.filter((c) => c.id !== clip.id);
                draft.activeClipId = (draft.clips[0] as Clip).id;
              })
            }
          >
            <Icon d={ICONS.trash} /> Hapus clip
          </ToolButton>
        </div>
        <p className="mt-2 text-[11px] text-[var(--dim)]">
          Durasi {clip.duration} frame = {(clip.duration / doc.fps).toFixed(2)} detik
          pada {doc.fps} FPS. Frame aktif: {frame}.
        </p>
      </div>

      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <p className="text-xs font-bold">Perpustakaan clip preset — Depan &amp; Samping</p>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--dim)]">
          Bisa diterapkan dari proyek mana pun. Preset <strong>Samping</strong>{" "}
          adalah gait profil kanan/kiri dengan lutut dan pergelangan
          (Paha/Betis/Kaki dan Lengan dekat-jauh); preset{" "}
          <strong>Depan</strong> memakai Lengan/Kaki kanan-kiri. Bila rig
          belum punya bone yang dibutuhkan, tombol{" "}
          <strong>Lengkapi rig &amp; terapkan</strong> memetakan bone lama
          (mis. Kaki kanan menjadi Paha dekat), menambah Betis/Kaki dan
          pergelangan yang kurang, lalu preset langsung diterapkan —
          tanpa menghapus aset, slot, atau clip yang sudah ada.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select
            aria-label="Clip preset Depan atau Samping yang akan diterapkan"
            value={presetClipId}
            onChange={(e) => {
              setPresetClipId(e.target.value);
              setPresetMessage("");
            }}
            className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-sm"
          >
            <optgroup label="Preset Samping — profil kanan/kiri">
              {SIDE_PRESET_CLIPS.map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.name} · {spec.duration} frame
                </option>
              ))}
            </optgroup>
            <optgroup label="Preset Depan — menghadap depan">
              {PRESET_CLIPS.map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.name} (depan) · {spec.duration} frame
                </option>
              ))}
            </optgroup>
          </select>
          <ToolButton
            label="Terapkan clip preset ke rig ini"
            onClick={() => {
              if (!selectedPreset) return;
              let message = "";
              let applied = false;
              updateDoc((draft) => {
                const result = applyPresetClip(draft, selectedPreset);
                message = result.message;
                applied = result.clip !== null;
              });
              setPresetMessage(message);
              if (applied) onPlayClip();
              showNotice(message);
            }}
          >
            Terapkan preset
          </ToolButton>
        </div>
        {selectedPreset && missingPresetBones.length > 0 && (
          <div className="mt-2 rounded-lg border border-[var(--accent)]/60 bg-[var(--bg)] p-2.5">
            <p className="text-xs leading-relaxed">
              Rig ini belum punya bone{" "}
              <strong>
                {missingPresetBones
                  .map((role) => BONE_ROLE_LABELS[role])
                  .join(", ")}
              </strong>{" "}
              untuk preset {selectedPreset.view === "samping" ? "Samping" : "Depan"}.
              Itu bukan jalan buntu: lengkapi rig-nya sekarang, preset{" "}
              {selectedPreset.name} langsung diterapkan dan diputar.
            </p>
            <button
              type="button"
              aria-label={`Lengkapi rig ${selectedPreset.view} dan terapkan preset ${selectedPreset.name}`}
              onClick={() => {
                let message = "";
                let applied = false;
                updateDoc((draft) => {
                  const result = applyPresetAfterRigCompletion(
                    draft,
                    selectedPreset,
                  );
                  message = result.message;
                  applied = result.clip !== null;
                });
                setPresetMessage(message);
                if (applied) onPlayClip();
                showNotice(message);
              }}
              className="mt-2 min-h-10 w-full rounded-lg bg-[var(--teal)] px-3 text-sm font-bold text-[#04211c]"
            >
              Lengkapi rig {selectedPreset.view} &amp; terapkan
            </button>
          </div>
        )}
        {presetMessage && (
          <p
            role="status"
            className="mt-2 rounded-lg bg-[var(--bg)] p-2.5 text-xs leading-relaxed"
          >
            {presetMessage}
          </p>
        )}
      </div>

      {clip.markers.length > 0 && (
        <div>
          <p className="text-xs font-bold">Penanda beat</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {clip.markers.map((marker) => (
              <span
                key={marker.id}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-2)] px-2 py-1 text-xs"
              >
                <button
                  type="button"
                  aria-label={`Ke penanda ${marker.label} frame ${marker.frame}`}
                  onClick={() => setFrame(marker.frame)}
                  className="font-medium"
                >
                  ⚑ {marker.label} · {marker.frame}
                </button>
                <button
                  type="button"
                  aria-label={`Hapus penanda ${marker.label}`}
                  onClick={() =>
                    updateDoc((draft) => {
                      const c = activeClip(draft);
                      c.markers = c.markers.filter((m) => m.id !== marker.id);
                    })
                  }
                  className="text-[var(--dim)]"
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
        <p className="font-bold text-[var(--text)]">Alur kerja</p>
        <p className="mt-1">
          Gambar utuh → ✂ Potong gambar → beri peran → Buat rig dari bagian →
          terapkan preset → export. Atau impor potongan/frame siap pakai →
          atur pivot → pasang ke bone → keyframe/exposure → putar → export
          PNG transparan.
        </p>
      </div>
    </div>
  );
}
