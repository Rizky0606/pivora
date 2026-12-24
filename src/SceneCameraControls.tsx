import { useState, type ChangeEvent } from "react";
import { NumField, ToolButton } from "./editorControls";
import { activeClip, MAX_IK_COORD, uid, type BackgroundLayer, type CameraPose, type Clip, type Interp, type ProjectDoc } from "./model";
import { cameraAt, DEFAULT_CAMERA, ensureCameraKey } from "./sceneCamera";
import { readImageFileDimensions } from "./imageLimits";
import type { UpdateDoc } from "./editorTypes";

type Props = {
  doc: ProjectDoc;
  clip: Clip;
  frame: number;
  previewCamera: boolean;
  setPreviewCamera: (value: boolean) => void;
  updateDoc: UpdateDoc;
  beginGesture: () => void;
  endGesture: () => void;
  setFrame: (frame: number) => void;
  uploadAsset: (name: string, blob: Blob, mimeType: string) => Promise<{ blobKey: string }>;
  isCurrent: (doc: ProjectDoc) => boolean;
  onDiscardBlob: (key: string) => void;
  showNotice: (text: string) => void;
};

const sectionClass = "flex min-w-0 flex-col gap-2 rounded-xl bg-[var(--surface-2)] p-3";
const fieldClass = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-sm";
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function SceneCameraControls({ doc, clip, frame, previewCamera, setPreviewCamera, updateDoc, beginGesture, endGesture, setFrame, uploadAsset, isCurrent, onDiscardBlob, showNotice }: Props) {
  const [loading, setLoading] = useState(false);
  const layer = doc.backgroundLayer;
  const camera = cameraAt(clip, frame);
  const key = clip.cameraKeys?.find((item) => item.frame === frame);
  let previous = -1;
  let next = clip.duration;
  for (const item of clip.cameraKeys ?? []) {
    if (item.frame < frame) previous = Math.max(previous, item.frame);
    if (item.frame > frame) next = Math.min(next, item.frame);
  }
  const changeCamera = (pose: Partial<CameraPose>, record: boolean) => updateDoc((draft) => {
    Object.assign(ensureCameraKey(activeClip(draft), frame), pose);
  }, record);
  const patchLayer = (props: Partial<BackgroundLayer>, record = true) => updateDoc((draft) => {
    if (draft.backgroundLayer) Object.assign(draft.backgroundLayer, props);
  }, record);
  const importBackground = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || loading) return;
    const snapshot = doc;
    setLoading(true);
    let blobKey: string | undefined;
    try {
      const dimensions = await readImageFileDimensions(file);
      if (!isCurrent(snapshot)) throw new Error("Proyek berubah; pilih gambar lagi.");
      const uploaded = await uploadAsset(file.name, file, file.type);
      blobKey = uploaded.blobKey;
      if (!isCurrent(snapshot)) throw new Error("Proyek berubah; pilih gambar lagi.");
      const assetId = uid("latar");
      updateDoc((draft) => {
        draft.assets.push({ id: assetId, name: file.name, kind: "blob", blobKey: uploaded.blobKey, mime: file.type,
          width: dimensions.width, height: dimensions.height });
        draft.backgroundLayer = { assetId, fit: "cover", opacity: 1 };
      });
      blobKey = undefined;
      showNotice("Gambar dijadikan latar tetap scene.");
    } catch (error) {
      if (blobKey) onDiscardBlob(blobKey);
      showNotice(error instanceof Error ? error.message : "Gagal mengimpor latar.");
    } finally { setLoading(false); }
  };
  return (
    <>
      <section aria-label="Latar scene" className={sectionClass}>
        <h3 className="text-xs font-bold">Latar scene</h3>
        <p className="text-xs text-[var(--dim)]">Latar tetap di layar; kamera dan Balik arah hanya mengubah objek scene.</p>
        <label className="flex flex-col gap-1 text-xs">Impor gambar latar
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void importBackground(event)} disabled={loading} />
        </label>
        <label className="flex flex-col gap-1 text-xs">Gambar latar
          <select className={fieldClass} value={layer?.assetId ?? ""} onChange={(event) => {
            const assetId = event.target.value;
            updateDoc((draft) => {
              if (!assetId) delete draft.backgroundLayer;
              else draft.backgroundLayer = { fit: "cover", opacity: 1, ...draft.backgroundLayer, assetId };
            });
          }}>
            <option value="">Tanpa gambar latar</option>
            {doc.assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
          </select>
        </label>
        {layer && <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-xs">Penyesuaian latar
            <select value={layer.fit} className={fieldClass} onChange={(e) => {
              const fit = e.target.value;
              if (fit === "cover" || fit === "contain" || fit === "stretch") patchLayer({ fit });
            }}>
              <option value="cover">Penuhi kanvas</option><option value="contain">Muat utuh</option><option value="stretch">Regangkan</option>
            </select>
          </label>
          <NumField label="Opacity latar (%)" value={layer.opacity * 100} min={0} max={100}
            onBegin={beginGesture} onEnd={endGesture} onChange={(value) => patchLayer({ opacity: clamp(value / 100, 0, 1) }, false)} />
        </div>}
      </section>
      <section aria-label="Kamera scene" className={sectionClass}>
        <h3 className="text-xs font-bold">Kamera · frame {frame}</h3>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={previewCamera} onChange={(e) => setPreviewCamera(e.target.checked)} />
          Preview dari kamera
        </label>
        <p className="text-xs text-[var(--dim)]">X/Y menggeser pusat kamera. Ekspor selalu memakai kamera clip, meski preview dimatikan.</p>
        <div className="grid grid-cols-2 gap-2">
          {(["x", "y"] as const).map((axis) => <NumField key={axis} label={`Kamera ${axis.toUpperCase()} (px)`}
            value={camera[axis]} min={-MAX_IK_COORD} max={MAX_IK_COORD} onBegin={beginGesture} onEnd={endGesture}
            onChange={(value) => changeCamera({ [axis]: clamp(value, -MAX_IK_COORD, MAX_IK_COORD) }, false)} />)}
          <NumField label="Zoom kamera (%)" value={camera.zoom * 100} min={12.5} max={800} step={0.5}
            onBegin={beginGesture} onEnd={endGesture} onChange={(value) => changeCamera({ zoom: clamp(value / 100, 0.125, 8) }, false)} />
        </div>
        <div className="flex flex-wrap gap-1">
          <ToolButton label="Key kamera sebelumnya" disabled={previous < 0} onClick={() => setFrame(previous)}>‹ Key</ToolButton>
          <ToolButton label="Key kamera berikutnya" disabled={next >= clip.duration} onClick={() => setFrame(next)}>Key ›</ToolButton>
          <ToolButton label="Tambah key kamera" disabled={!!key} onClick={() => changeCamera({}, true)}>Tambah key</ToolButton>
          <ToolButton label="Reset posisi kamera" onClick={() => changeCamera(DEFAULT_CAMERA, true)}>Reset posisi</ToolButton>
          {key && <ToolButton label="Hapus key kamera" onClick={() => updateDoc((draft) => {
            const target = activeClip(draft);
            const remaining = target.cameraKeys?.filter((item) => item.id !== key.id);
            if (remaining?.length) target.cameraKeys = remaining;
            else delete target.cameraKeys;
          })}>Hapus key</ToolButton>}
        </div>
        {key && <label className="flex flex-col gap-1 text-xs">Interpolasi kamera
          <select value={key.interp} className={fieldClass} onChange={(event) => {
            const interp = event.target.value as Interp;
            updateDoc((draft) => { ensureCameraKey(activeClip(draft), frame).interp = interp; });
          }}>
            <option value="linear">Linear</option><option value="easeInOut">Masuk–keluar</option>
            <option value="smooth">Halus</option><option value="step">Tahan</option>
          </select>
        </label>}
      </section>
    </>
  );
}
