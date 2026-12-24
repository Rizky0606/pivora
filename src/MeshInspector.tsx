import { useState, type Dispatch, type SetStateAction } from "react";
import { NumField, ToolButton } from "./editorControls";
import type { Mode, UpdateDoc } from "./editorTypes";
import { meshOffsetsAt } from "./animationEvaluator";
import { createGridMesh, ensureMeshKey, setMeshWeight } from "./mesh";
import { activeClip, MAX_MESH_GRID, MESH_COORD_LIMIT, type Clip, type Interp, type MeshAttachment, type MeshPoint, type ProjectDoc, type Slot } from "./model";

export type MeshEditSettings = {
  vertex: number;
  paintBoneId: string;
  paintWeight: number;
  paintRadius: number;
  paint: boolean;
};

type Props = {
  doc: ProjectDoc;
  clip: Clip;
  slot: Slot;
  frame: number;
  mode: Mode;
  setMode: (mode: Mode) => void;
  updateDoc: UpdateDoc;
  beginGesture: () => void;
  endGesture: () => void;
  meshSettings: MeshEditSettings;
  setMeshSettings: Dispatch<SetStateAction<MeshEditSettings>>;
  onEditMesh: () => void;
  onRevertMesh: () => void;
  setFrame: (frame: number) => void;
};

type MeshSlot = Slot & { attachment: MeshAttachment };
const fieldClass = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]";
const groupClass = "flex min-w-0 flex-col gap-2 disabled:opacity-60";
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const gridSize = (value: number) => clamp(Math.round(value), 1, MAX_MESH_GRID);
const isMesh = (slot: Slot | undefined): slot is MeshSlot => slot?.attachment.kind === "mesh";

export function MeshInspector({
  doc, clip, slot, frame, mode, setMode, updateDoc, beginGesture, endGesture,
  meshSettings, setMeshSettings, onEditMesh, onRevertMesh, setFrame,
}: Props) {
  const [cols, setCols] = useState(2);
  const [rows, setRows] = useState(2);
  const setSetting = <K extends keyof MeshEditSettings>(key: K, value: MeshEditSettings[K]) =>
    setMeshSettings((settings) => ({ ...settings, [key]: value }));
  const editMesh = (mutate: (target: MeshSlot, currentClip: Clip) => void, record = true) =>
    updateDoc((draft) => {
      const target = draft.slots.find((item) => item.id === slot.id);
      if (!isMesh(target) || target.locked) return;
      mutate(target, activeClip(draft));
    }, record);

  if (slot.attachment.kind === "sequence") return null;
  if (slot.attachment.kind === "sprite") {
    return (
      <div className="rounded-xl bg-[var(--surface-2)] p-3">
        <fieldset disabled={slot.locked || mode !== "rig"} className={groupClass}>
          <legend className="mb-1 text-xs font-bold">Mesh</legend>
          <p className="text-[11px] text-[var(--dim)]">Bagi gambar menjadi kisi segitiga yang bisa dibentuk dan dianimasikan. Buat mesh di mode Rig.</p>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Kolom kisi mesh" value={cols} min={1} max={MAX_MESH_GRID} onChange={(value) => setCols(gridSize(value))} />
            <NumField label="Baris kisi mesh" value={rows} min={1} max={MAX_MESH_GRID} onChange={(value) => setRows(gridSize(value))} />
          </div>
          <ToolButton label="Ubah sprite jadi mesh" onClick={() => {
            updateDoc((draft) => {
              const target = draft.slots.find((item) => item.id === slot.id);
              if (target?.attachment.kind !== "sprite" || target.locked) return;
              target.attachment = createGridMesh(target.attachment.assetId, cols, rows);
            });
            setMeshSettings((settings) => ({ ...settings, vertex: 0, paint: false }));
            onEditMesh();
          }}>Ubah sprite jadi mesh</ToolButton>
        </fieldset>
      </div>
    );
  }

  const { vertices, triangles } = slot.attachment;
  const vertex = clamp(meshSettings.vertex, 0, vertices.length - 1);
  const point = vertices[vertex];
  const keys = clip.meshTracks?.find((track) => track.slotId === slot.id)?.keys;
  const key = mode === "pose" ? keys?.find((item) => item.frame === frame) : undefined;
  const offset = mode === "pose" ? meshOffsetsAt(clip, slot.id, frame)?.[vertex] : undefined;
  let previous: number | undefined;
  let next: number | undefined;
  if (mode === "pose" && keys) {
    for (const item of keys) {
      if (item.frame < frame && (previous === undefined || item.frame > previous)) previous = item.frame;
      if (item.frame > frame && (next === undefined || item.frame < next)) next = item.frame;
    }
  }
  const paintBoneId = doc.bones.find((bone) => bone.id === meshSettings.paintBoneId)?.id ?? doc.bones[0]?.id ?? "";
  const setPoint = (axis: keyof MeshPoint, percent: number) => editMesh((target, currentClip) => {
    const targetPoint = mode === "rig"
      ? target.attachment.vertices[vertex]
      : ensureMeshKey(currentClip, target, frame).offsets[vertex];
    if (targetPoint) targetPoint[axis] = clamp(percent / 100, -MESH_COORD_LIMIT, MESH_COORD_LIMIT);
  }, false);

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-[var(--surface-2)] p-3">
      <div>
        <p className="text-xs font-bold">Mesh · {vertices.length} vertex · {triangles.length} segitiga</p>
        <p className="mt-0.5 text-[11px] text-[var(--dim)]">{mode === "rig" ? "Atur posisi dasar vertex relatif terhadap lebar dan tinggi gambar." : "Atur offset vertex relatif terhadap ukuran gambar. Mengubah nilai akan membuat key deformasi."}</p>
      </div>
      <fieldset disabled={slot.locked} className={groupClass}>
        <ToolButton label="Edit vertex mesh di kanvas" onClick={() => {
          setSetting("paint", false);
          onEditMesh();
        }}>Edit vertex di kanvas</ToolButton>
        <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
          <span>Vertex mesh</span>
          <select aria-label="Vertex mesh" value={vertex} onChange={(event) => setSetting("vertex", Number(event.target.value))} className={fieldClass}>
            {vertices.map((_, index) => <option key={index} value={index}>Vertex {index + 1}</option>)}
          </select>
        </label>
        {point && <div className="grid grid-cols-2 gap-2">
          <NumField label={mode === "rig" ? "Vertex X (%)" : "Offset vertex X (%)"} value={(mode === "rig" ? point.x : offset?.x ?? 0) * 100} step={0.1} onBegin={beginGesture} onEnd={endGesture} onChange={(value) => setPoint("x", value)} />
          <NumField label={mode === "rig" ? "Vertex Y (%)" : "Offset vertex Y (%)"} value={(mode === "rig" ? point.y : offset?.y ?? 0) * 100} step={0.1} onBegin={beginGesture} onEnd={endGesture} onChange={(value) => setPoint("y", value)} />
        </div>}
        {mode === "rig" && <ToolButton label="Kembalikan mesh ke sprite" onClick={onRevertMesh}>Kembalikan ke sprite</ToolButton>}
      </fieldset>
      <fieldset disabled={slot.locked} className={groupClass}>
        <legend className="mb-1 text-xs font-bold">Bobot bone</legend>
        {mode === "rig" && <p className="text-[11px] text-[var(--dim)]">Bobot 0 menghapus pengaruh bone. Sisa bobot mengikuti slot.</p>}
        {mode === "rig" && point && doc.bones.length > 0 && <div className="grid grid-cols-2 gap-2">
          {doc.bones.map((bone) => <NumField key={bone.id} label={`Bobot vertex untuk ${bone.name}`} value={point.weights.find((weight) => weight.boneId === bone.id)?.weight ?? 0} step={0.01} min={0} max={1} onBegin={beginGesture} onEnd={endGesture} onChange={(value) => editMesh((target) => {
            const targetVertex = target.attachment.vertices[vertex];
            if (targetVertex) setMeshWeight(targetVertex, bone.id, value);
          }, false)} />)}
        </div>}
        {doc.bones.length === 0 && <p className="text-[11px] text-[var(--dim)]">Tambahkan bone untuk mengatur bobot vertex.</p>}
        {doc.bones.length > 0 && <>
          <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Bone kuas bobot</span>
            <select aria-label="Bone kuas bobot" className={fieldClass} value={paintBoneId} onChange={(event) => {
              setSetting("paintBoneId", event.target.value);
            }}>
              {doc.bones.map((bone) => <option key={bone.id} value={bone.id}>{bone.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Bobot kuas" value={meshSettings.paintWeight} min={0} max={1} step={0.01} onChange={(value) => setSetting("paintWeight", clamp(value, 0, 1))} />
            <NumField label="Radius kuas (px)" value={meshSettings.paintRadius} min={1} onChange={(value) => setSetting("paintRadius", Math.max(1, value))} />
          </div>
          <label className="flex items-center gap-2 self-start text-xs font-semibold">
            <input type="checkbox" checked={mode === "rig" && meshSettings.paint && !!paintBoneId} onChange={(event) => {
              const paint = event.target.checked;
              setMeshSettings((settings) => ({ ...settings, paintBoneId, paint }));
              if (paint) {
                setMode("rig");
                onEditMesh();
              }
            }} />
            Lukis bobot di kanvas
          </label>
          <p className="text-[11px] text-[var(--dim)]">Pilih bone dan aktifkan kuas, lalu seret di kanvas untuk menerapkan bobot ke vertex dalam radius. Gunakan bobot 0 untuk menghapusnya.</p>
        </>}
      </fieldset>
      {mode === "pose" && <div className="flex flex-col gap-2">
        <p className="text-xs font-bold">Deformasi · frame {frame}</p>
        <div className="flex flex-wrap gap-1">
          <ToolButton label="Key deformasi sebelumnya" disabled={previous === undefined} onClick={() => { if (previous !== undefined) setFrame(previous); }}>← Key</ToolButton>
          <ToolButton label="Key deformasi berikutnya" disabled={next === undefined} onClick={() => { if (next !== undefined) setFrame(next); }}>Key →</ToolButton>
        </div>
        <fieldset disabled={slot.locked} className={groupClass}>
          {key ? <>
            <ToolButton label="Hapus key deformasi" onClick={() => editMesh((_target, currentClip) => {
              const track = currentClip.meshTracks?.find((item) => item.slotId === slot.id);
              if (!track) return;
              track.keys = track.keys.filter((item) => item.id !== key.id);
              if (!track.keys.length) currentClip.meshTracks = currentClip.meshTracks?.filter((item) => item !== track);
            })}>Hapus key deformasi</ToolButton>
            <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
              <span>Interpolasi deformasi</span>
              <select aria-label="Interpolasi deformasi" className={fieldClass} value={key.interp} onChange={(event) => {
                const interp = event.target.value as Interp;
                editMesh((target, currentClip) => { ensureMeshKey(currentClip, target, frame).interp = interp; });
              }}>
                <option value="smooth">Halus</option>
                <option value="easeInOut">Perlahan di awal dan akhir</option>
                <option value="linear">Linear</option>
                <option value="step">Tanpa transisi</option>
              </select>
            </label>
          </> : <ToolButton label="Tambah key deformasi" onClick={() => editMesh((target, currentClip) => { ensureMeshKey(currentClip, target, frame); })}>◆ Tambah key deformasi</ToolButton>}
        </fieldset>
      </div>}
    </div>
  );
}
