import { useState, type RefObject } from "react";
import { activeClip, uid, type Asset, type ProjectDoc, type Slot } from "./model";
import { effectiveSequenceFrames, sequenceAt } from "./animationEvaluator";
import { canvasToBlob } from "./canvasRenderer";
import type { Selection, UpdateDoc } from "./editorTypes";

const MAX_CEL_TRACK_DURATION = 960;

type CelEditingOptions = {
  docRef: RefObject<ProjectDoc | null>;
  activeIdRef: RefObject<string | null>;
  frameStateRef: RefObject<number>;
  setSelection: (selection: Selection) => void;
  inspectSelection: (selection: NonNullable<Selection>) => void;
  showMobileInspector: () => void;
  setPlaying: (playing: boolean) => void;
  setFrame: (frame: number) => void;
  updateDoc: UpdateDoc;
  showNotice: (text: string) => void;
  cleanupDiscardedHistory: (discarded: readonly string[]) => void;
  uploadAssetBytes: (name: string, blob: Blob, mimeType: string) => Promise<{ blobKey: string }>;
};

export function useCelEditing({
  docRef, activeIdRef, frameStateRef, setSelection, inspectSelection, showMobileInspector,
  setPlaying, setFrame, updateDoc, showNotice, cleanupDiscardedHistory, uploadAssetBytes,
}: CelEditingOptions) {
  const [celEditor, setCelEditor] = useState<{ slotId: string; clipId: string; frameId: string; assetId: string } | null>(null);

  const createCelTrack = async () => {
    const current = docRef.current;
    const projectId = activeIdRef.current;
    if (!current || !projectId) return;
    if (current.width * current.height > 16_777_216) {
      showNotice("Kanvas proyek terlalu besar untuk dibuat sebagai satu cel. Kecilkan ukuran kanvas terlebih dahulu.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = current.width;
    canvas.height = current.height;
    let uploadedKey: string | null = null;
    let committed = false;
    try {
      const blob = await canvasToBlob(canvas);
      const uploaded = await uploadAssetBytes("Cel 1.png", blob, "image/png");
      uploadedKey = uploaded.blobKey;
      if (activeIdRef.current !== projectId || docRef.current !== current) return;
      const asset: Asset = {
        id: uid("aset"), name: "Cel 1", kind: "blob", blobKey: uploaded.blobKey, generatedCel: true,
        width: canvas.width, height: canvas.height, mime: "image/png",
      };
      const slot: Slot = {
        id: uid("slot"), name: "Gambar frame per frame", boneId: null,
        visible: true, locked: false,
        z: current.slots.reduce((max, item) => Math.max(max, item.z), 0) + 1,
        x: current.width / 2, y: current.height / 2, rotation: 0,
        scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
        attachment: { kind: "sequence", loop: true, frames: [{ id: uid("cel"), assetId: asset.id, duration: 2 }] },
      };
      updateDoc((draft) => { draft.assets.push(asset); draft.slots.push(slot); });
      committed = true;
      setSelection({ type: "slot", id: slot.id });
      setPlaying(false);
      setFrame(0);
      showMobileInspector();
      showNotice("Track cel baru dibuat. Pilih exposure lalu gambar atau tambah cel.");
    } catch (error) {
      showNotice(`Gagal membuat track cel: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`);
    } finally {
      if (uploadedKey && !committed) cleanupDiscardedHistory([JSON.stringify({ assets: [{ blobKey: uploadedKey }] })]);
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  const addBlankCel = async (slotId: string) => {
    const current = docRef.current;
    const projectId = activeIdRef.current;
    const slot = current?.slots.find((item) => item.id === slotId);
    if (!current || !projectId || !slot || slot.locked || slot.attachment.kind !== "sequence") return;
    const clipAtStart = activeClip(current);
    const frames = effectiveSequenceFrames(clipAtStart, slot) ?? slot.attachment.frames;
    const reference = current.assets.find((asset) => asset.id === frames.at(-1)?.assetId);
    if (!reference) return;
    const startFrame = frames.reduce((total, item) => total + Math.max(1, item.duration), 0);
    if (startFrame >= MAX_CEL_TRACK_DURATION) {
      showNotice(`Track sudah mencapai batas durasi ${MAX_CEL_TRACK_DURATION} frame.`);
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = reference.width;
    canvas.height = reference.height;
    let uploadedKey: string | null = null;
    let committed = false;
    try {
      const blob = await canvasToBlob(canvas);
      const uploaded = await uploadAssetBytes(
        `${slot.name} cel ${frames.length + 1}.png`,
        blob,
        "image/png",
      );
      uploadedKey = uploaded.blobKey;
      if (activeIdRef.current !== projectId || docRef.current !== current) return;

      const asset: Asset = {
        id: uid("aset"),
        name: `${slot.name} cel ${frames.length + 1}`,
        kind: "blob",
        blobKey: uploaded.blobKey,
        generatedCel: true,
        width: canvas.width,
        height: canvas.height,
        mime: "image/png",
      };
      const exposure = {
        id: uid("cel"),
        assetId: asset.id,
        duration: Math.min(2, MAX_CEL_TRACK_DURATION - startFrame),
      };
      let added = false;
      updateDoc((draft) => {
        const target = draft.slots.find((item) => item.id === slotId);
        const clipDraft = draft.clips.find((item) => item.id === clipAtStart.id);
        if (!target || target.attachment.kind !== "sequence" || !clipDraft) return;
        const effectiveFrames = effectiveSequenceFrames(clipDraft, target) ?? target.attachment.frames;
        clipDraft.sequenceOverrides = {
          ...clipDraft.sequenceOverrides,
          [slotId]: (clipDraft.sequenceOverrides?.[slotId] ?? effectiveFrames).map((item) => ({ ...item })),
        };
        clipDraft.sequenceOverrides[slotId]!.push(exposure);
        clipDraft.duration = Math.max(clipDraft.duration, startFrame + exposure.duration);
        draft.assets.push(asset);
        added = true;
      });
      if (!added) return;
      committed = true;
      setPlaying(false);
      setFrame(startFrame);
      inspectSelection({ type: "slot", id: slotId });
      showNotice(`Cel kosong ${frames.length + 1} ditambahkan dan dipilih.`);
    } catch (error) {
      showNotice(`Gagal menambahkan cel: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`);
    } finally {
      if (uploadedKey && !committed) {
        cleanupDiscardedHistory([JSON.stringify({ assets: [{ blobKey: uploadedKey }] })]);
      }
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  const duplicateCel = (slotId: string, exposureId?: string) => {
    const current = docRef.current;
    const slot = current?.slots.find((item) => item.id === slotId);
    if (!current || !slot || slot.locked || slot.attachment.kind !== "sequence") return;
    const clip = activeClip(current);
    const frames = effectiveSequenceFrames(clip, slot) ?? slot.attachment.frames;
    const index = exposureId === undefined
      ? (sequenceAt(frames, frameStateRef.current, slot.attachment.loop)?.index ?? -1)
      : frames.findIndex((item) => item.id === exposureId);
    const source = frames[index];
    if (!source) return;
    let duplicateStart = 0;
    let duration = source.duration;
    for (let i = 0; i < frames.length; i += 1) {
      const exposureDuration = Math.max(1, frames[i]!.duration);
      duration += exposureDuration;
      if (i <= index) duplicateStart += exposureDuration;
    }
    if (duration > MAX_CEL_TRACK_DURATION) {
      showNotice(`Duplikat cel akan melebihi batas ${MAX_CEL_TRACK_DURATION} frame.`);
      return;
    }

    updateDoc((draft) => {
      const clipDraft = activeClip(draft);
      const target = draft.slots.find((item) => item.id === slotId);
      if (!target || target.attachment.kind !== "sequence") return;
      const overrides = (clipDraft.sequenceOverrides ??= {});
      const exposures = (overrides[slotId] ??= target.attachment.frames.map((item) => ({ ...item })));
      exposures.splice(index + 1, 0, { ...source, id: uid("cel") });
      clipDraft.duration = Math.max(clipDraft.duration, duration);
    });
    setPlaying(false);
    setFrame(duplicateStart);
    inspectSelection({ type: "slot", id: slotId });
    showNotice("Cel aktif diduplikat dan dipilih.");
  };

  const openCelEditor = (slotId: string) => {
    const current = docRef.current;
    const slot = current?.slots.find((item) => item.id === slotId);
    if (!current || !slot || slot.locked || !slot.visible || slot.attachment.kind !== "sequence") return;
    const clipNow = activeClip(current);
    const frames = effectiveSequenceFrames(clipNow, slot) ?? slot.attachment.frames;
    const hit = sequenceAt(frames, frameStateRef.current, slot.attachment.loop);
    if (!hit) return;
    const exposure = frames[hit.index];
    if (!exposure) return;
    setPlaying(false);
    setCelEditor({
      slotId,
      clipId: clipNow.id,
      frameId: exposure.id,
      assetId: exposure.assetId,
    });
  };

  const saveCel = async (canvas: HTMLCanvasElement) => {
    const target = celEditor;
    const projectId = activeIdRef.current;
    const current = docRef.current;
    if (!target || !projectId || !current) return;

    const source = current.assets.find((asset) => asset.id === target.assetId);
    const slot = current.slots.find((item) => item.id === target.slotId);
    const clipNow = current.clips.find((item) => item.id === target.clipId);
    if (!source || slot?.locked || slot?.attachment.kind !== "sequence" || !clipNow) {
      showNotice("Exposure cel sudah tidak tersedia.");
      return;
    }
    const effectiveFrames = effectiveSequenceFrames(clipNow, slot) ?? slot.attachment.frames;
    if (!effectiveFrames.some((item) => item.id === target.frameId && item.assetId === target.assetId)) {
      showNotice("Exposure cel sudah tidak tersedia.");
      return;
    }

    let uploadedKey: string | null = null;
    let committed = false;
    try {
      const blob = await canvasToBlob(canvas);
      const uploaded = await uploadAssetBytes(source.name, blob, "image/png");
      uploadedKey = uploaded.blobKey;
      if (activeIdRef.current !== projectId) return;
      if (docRef.current !== current) {
        showNotice("Proyek berubah saat menyimpan. Simpan cel lagi untuk mencoba ulang.");
        return;
      }

      const asset: Asset = {
        id: uid("aset"),
        name: source.name,
        kind: "blob",
        blobKey: uploaded.blobKey,
        generatedCel: true,
        width: canvas.width,
        height: canvas.height,
        mime: "image/png",
      };
      let replaced = false;
      updateDoc((draft) => {
        const targetSlot = draft.slots.find((item) => item.id === target.slotId);
        const clipDraft = draft.clips.find((item) => item.id === target.clipId);
        if (!targetSlot || targetSlot.locked || targetSlot.attachment.kind !== "sequence" || !clipDraft) return;
        const frames = effectiveSequenceFrames(clipDraft, targetSlot) ?? targetSlot.attachment.frames;
        const index = frames.findIndex((item) => item.id === target.frameId && item.assetId === target.assetId);
        const exposure = frames[index];
        if (!exposure) return;
        const overrides = (clipDraft.sequenceOverrides ??= {});
        const exposures = (overrides[target.slotId] ??= frames.map((item) => ({ ...item })));
        exposures[index] = { ...exposure, assetId: asset.id };
        draft.assets.push(asset);
        replaced = true;
      });
      if (!replaced) return;
      committed = true;
      setCelEditor((current) => current === target ? null : current);
      showNotice("Cel disimpan sebagai gambar PNG dan bisa di-undo.");
    } catch (error) {
      showNotice(`Gagal menyimpan cel: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`);
    } finally {
      if (uploadedKey && !committed) {
        cleanupDiscardedHistory([JSON.stringify({ assets: [{ blobKey: uploadedKey }] })]);
      }
    }
  };

  return { celEditor, setCelEditor, createCelTrack, addBlankCel, duplicateCel, openCelEditor, saveCel };
}
