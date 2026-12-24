import { useRef, useState, type ChangeEvent, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { Clip, ProjectDoc } from "./model";
import { canvasToBlob, downloadBlob, renderFrameCanvas, type ImageSource } from "./canvasRenderer";
import { NumField, Modal } from "./editorControls";
import { makeZip } from "./zip";
import { encodeMotion, type ExportQuality } from "./motionEncoder";
import { webmRuntimeAvailable } from "./webmExport";
import {
  addExportArchiveEntry,
  createExportArchiveLayout,
  MAX_EXPORT_ARCHIVE_BYTES,
  MAX_EXPORT_FRAME_COUNT,
  MAX_RENDERED_FRAME_EDGE,
  MAX_RENDERED_FRAME_RGBA_BYTES,
  MAX_SPRITESHEET_DIMENSION,
  MAX_SPRITESHEET_PIXEL_COUNT,
  validateExportArchiveLayout,
  validateExportFrameCount,
  validateRenderedFrameDimensions,
  validateSpritesheetDimensions,
  type MotionFormat,
} from "./exportLimits";

type ExportOptions = {
  doc: ProjectDoc | null;
  clip: Clip | null;
  images: Map<string, ImageSource>;
  activeId: string | null;
  activeIdRef: RefObject<string | null>;
  flushProject: () => Promise<unknown> | undefined;
  openProject: (id: string) => Promise<boolean>;
  showNotice: (text: string) => void;
};

export function useExportManager({
  doc, clip, images, activeId, activeIdRef, flushProject, openProject, showNotice,
}: ExportOptions) {
  const queryClient = useQueryClient();
  const [showExport, setShowExport] = useState(false);
  const [exportStart, setExportStart] = useState(0);
  const [exportEnd, setExportEnd] = useState(47);
  const [exportScale, setExportScale] = useState(1);
  const [quality, setQuality] = useState<ExportQuality>("balanced");
  const [keepAlpha, setKeepAlpha] = useState(true);
  const [matte, setMatte] = useState("#ffffff");
  const [motionProgress, setMotionProgress] = useState<{ processed: number; total: number } | null>(null);
  const webmAvailable = webmRuntimeAvailable();
  const [exportBusy, setExportBusy] = useState("");
  const [exportRunning, setExportRunning] = useState(false);
  const [exportError, setExportError] = useState("");
  const exportRunRef = useRef<{ cancelled: boolean; cancel: () => void } | null>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [archiveBusy, setArchiveBusy] = useState<"export" | "import" | null>(null);

  const openExport = () => {
    if (clip) {
      setExportStart(0);
      setExportEnd(clip.duration - 1);
    }
    setExportError("");
    setShowExport(true);
  };

  const exportProjectArchive = async () => {
    if (!activeId || archiveBusy) return;
    const id = activeId;
    const projectName = doc?.name ?? "proyek";
    setArchiveBusy("export");
    try {
      await flushProject();
      const archive = await api.exportProjectArchive({ id });
      const filename = projectName.replace(/[^\w-]+/g, "_") || "proyek";
      downloadBlob(archive, `${filename}.animproj`);
      showNotice(`Cadangan proyek "${projectName}" berhasil diunduh.`);
    } catch (error) {
      showNotice(
        `Gagal membuat cadangan proyek: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
      );
    } finally {
      setArchiveBusy(null);
    }
  };

  const importProjectArchive = async (file: File) => {
    if (archiveBusy) return;
    setArchiveBusy("import");
    try {
      try {
        if (activeIdRef.current) {
          await flushProject();
        }
      } catch (error) {
        showNotice(
          `Gagal menyimpan proyek aktif; cadangan tidak diimpor: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
        );
        return;
      }

      let imported: { id: string; name: string; doc: string };
      try {
        imported = await api.importProjectArchive({ file });
      } catch (error) {
        showNotice(
          `Cadangan tidak diimpor: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
        );
        return;
      }

      try {
        await queryClient.invalidateQueries({ queryKey: ["projects"] });
      } catch {
        // Opening by id does not depend on the project-list refresh succeeding.
      }
      const opened = await openProject(imported.id);
      if (opened) {
        showNotice(`Cadangan "${imported.name}" berhasil diimpor sebagai salinan baru dan dibuka.`);
      } else {
        showNotice(
          `Salinan "${imported.name}" berhasil diimpor, tetapi tidak dapat dibuka. ${activeIdRef.current ? "Proyek aktif tetap terbuka dan tidak diubah." : "Tidak ada proyek yang diubah."}`,
        );
      }
    } finally {
      setArchiveBusy(null);
    }
  };

  const onProjectArchiveSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) {
      input.value = "";
      return;
    }
    void importProjectArchive(file)
      .catch((error: unknown) => {
        showNotice(
          `Gagal mengimpor cadangan: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
        );
      })
      .finally(() => {
        input.value = "";
      });
  };

  const exportFrames = async (
    kind: "png-sequence" | "spritesheet" | MotionFormat,
  ): Promise<void> => {
    if (!doc || !clip || exportRunRef.current) return;
    const start = Math.max(0, Math.min(exportStart, clip.duration - 1));
    const end = Math.max(start, Math.min(exportEnd, clip.duration - 1));
    const count = end - start + 1;
    const entries: { name: string; data: Uint8Array }[] = [];
    let sheet: HTMLCanvasElement | null = null;
    let sheetBlob: Blob | null = null;
    const checkCancelled = () => {
      if (run.cancelled) throw new Error("Export dibatalkan.");
    };
    const releaseCanvas = (canvas: HTMLCanvasElement | null) => {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
    const abort = new AbortController();
    const run = {
      cancelled: false,
      cancel: () => {
        run.cancelled = true;
        abort.abort();
        entries.length = 0;
        sheetBlob = null;
        releaseCanvas(exportCanvasRef.current);
        exportCanvasRef.current = null;
      },
    };
    exportRunRef.current = run;
    setExportError("");
    setExportRunning(true);
    setExportBusy("Menyiapkan export…");
    try {
      validateExportFrameCount(count);
      checkCancelled();
      if (kind === "gif" || kind === "webm") {
        const file = await encodeMotion({
          kind, doc, images, start, count, scale: exportScale, loop: clip.loop, quality,
          matte: keepAlpha ? null : matte, signal: abort.signal,
          onProgress: (processed) => {
            setMotionProgress({ processed, total: count });
            setExportBusy(processed === count
              ? `Menyelesaikan ${kind.toUpperCase()}…`
              : `Mengenkode frame ${processed + 1}/${count}…`);
          },
        });
        checkCancelled();
        const filename = `${doc.name.replace(/[^\w-]+/g, "_")}-${clip.name.replace(/[^\w-]+/g, "_")}`;
        downloadBlob(file, `${filename}.${kind}`);
        showNotice(`${kind.toUpperCase()} · ${count} frame · ${doc.fps} FPS diunduh.`);
        setShowExport(false);
        return;
      }
      const encoder = new TextEncoder();
      if (kind === "png-sequence") {
        const frameWidth = Math.max(1, Math.round(doc.width * exportScale));
        const frameHeight = Math.max(1, Math.round(doc.height * exportScale));
        validateRenderedFrameDimensions(frameWidth, frameHeight);
        let zipLayout = createExportArchiveLayout();
        for (let i = 0; i < count; i += 1) {
          checkCancelled();
          setExportBusy(`Merender frame ${i + 1}/${count}…`);
          const canvas = renderFrameCanvas(doc, start + i, images, exportScale);
          exportCanvasRef.current = canvas;
          let blob: Blob | null = null;
          try {
            blob = await canvasToBlob(canvas);
            checkCancelled();
            const name = `frame_${String(i + 1).padStart(4, "0")}.png`;
            const nameByteLength = encoder.encode(name).byteLength;
            zipLayout = addExportArchiveEntry(zipLayout, { nameByteLength, dataLength: blob.size });
            validateExportArchiveLayout(zipLayout);
            checkCancelled();
            releaseCanvas(canvas);
            if (exportCanvasRef.current === canvas) exportCanvasRef.current = null;
            const buffer = await blob.arrayBuffer();
            if (run.cancelled) {
              new Uint8Array(buffer).fill(0);
              checkCancelled();
            }
            const data = new Uint8Array(buffer);
            entries.push({ name, data });
          } finally {
            blob = null;
            releaseCanvas(canvas);
            if (exportCanvasRef.current === canvas) exportCanvasRef.current = null;
          }
          checkCancelled();
          await new Promise((resolve) => setTimeout(resolve, 0));
          checkCancelled();
        }
        checkCancelled();
        setExportBusy("Mengemas ZIP…");
        const archive = makeZip(entries);
        checkCancelled();
        downloadBlob(
          archive,
          `${doc.name.replace(/[^\w-]+/g, "_")}-${clip.name.replace(/[^\w-]+/g, "_")}-png-sequence.zip`,
        );
        showNotice(
          `${count} frame PNG ${doc.background ? "" : "transparan "}diunduh sebagai ZIP (frame_0001.png dst).`,
        );
      } else {
        const cols = Math.ceil(Math.sqrt(count));
        const rows = Math.ceil(count / cols);
        const effScale = exportScale;
        const cellW = Math.max(1, Math.round(doc.width * effScale));
        const cellH = Math.max(1, Math.round(doc.height * effScale));
        validateRenderedFrameDimensions(cellW, cellH);
        const sheetWidth = cellW * cols;
        const sheetHeight = cellH * rows;
        validateSpritesheetDimensions(sheetWidth, sheetHeight);
        checkCancelled();
        sheet = document.createElement("canvas");
        exportCanvasRef.current = sheet;
        sheet.width = sheetWidth;
        sheet.height = sheetHeight;
        const ctx = sheet.getContext("2d");
        if (!ctx) throw new Error("Canvas 2D tidak tersedia.");
        const frameMeta: Record<string, unknown>[] = [];
        for (let i = 0; i < count; i += 1) {
          checkCancelled();
          setExportBusy(`Merender frame ${i + 1}/${count}…`);
          const frameCanvas = renderFrameCanvas(doc, start + i, images, effScale);
          try {
            const x = (i % cols) * cellW;
            const y = Math.floor(i / cols) * cellH;
            ctx.drawImage(frameCanvas, x, y);
            frameMeta.push({
              index: i,
              timelineFrame: start + i,
              file: `frame_${String(i + 1).padStart(4, "0")}.png`,
              x,
              y,
              width: cellW,
              height: cellH,
              durationSeconds: 1 / doc.fps,
            });
          } finally {
            releaseCanvas(frameCanvas);
          }
          checkCancelled();
          await new Promise((resolve) => setTimeout(resolve, 0));
          checkCancelled();
        }
        checkCancelled();
        const metadata = {
          project: doc.name,
          clip: clip.name,
          fps: doc.fps,
          canvasWidth: doc.width,
          canvasHeight: doc.height,
          frameWidth: cellW,
          frameHeight: cellH,
          columns: cols,
          rows,
          transparent: doc.background === null,
          frames: frameMeta,
        };
        setExportBusy("Mengenkode spritesheet…");
        sheetBlob = await canvasToBlob(sheet);
        checkCancelled();
        releaseCanvas(sheet);
        if (exportCanvasRef.current === sheet) exportCanvasRef.current = null;
        const metadataBytes = encoder.encode(JSON.stringify(metadata, null, 2));
        const imageName = "spritesheet.png";
        const metadataName = "spritesheet.json";
        let archiveLayout = createExportArchiveLayout();
        archiveLayout = addExportArchiveEntry(archiveLayout, {
          nameByteLength: encoder.encode(imageName).byteLength,
          dataLength: sheetBlob.size,
        });
        archiveLayout = addExportArchiveEntry(archiveLayout, {
          nameByteLength: encoder.encode(metadataName).byteLength,
          dataLength: metadataBytes.byteLength,
        });
        validateExportArchiveLayout(archiveLayout);
        checkCancelled();
        const sheetBuffer = await sheetBlob.arrayBuffer();
        sheetBlob = null;
        if (run.cancelled) {
          new Uint8Array(sheetBuffer).fill(0);
          checkCancelled();
        }
        const sheetData = new Uint8Array(sheetBuffer);
        entries.push({ name: imageName, data: sheetData }, { name: metadataName, data: metadataBytes });
        checkCancelled();
        const archive = makeZip(entries);
        checkCancelled();
        downloadBlob(
          archive,
          `${doc.name.replace(/[^\w-]+/g, "_")}-${clip.name.replace(/[^\w-]+/g, "_")}-spritesheet.zip`,
        );
        showNotice(
          `Spritesheet ${cols}×${rows} (${cellW}×${cellH} per frame) + metadata JSON diunduh.`,
        );
      }
      setShowExport(false);
    } catch (error) {
      if (run.cancelled) {
        setExportError("Export dibatalkan. Tidak ada file yang diunduh.");
      } else {
        setExportError(
          error instanceof Error
            ? `Export gagal: ${error.message}`
            : "Export gagal karena kesalahan tidak dikenal.",
        );
      }
    } finally {
      entries.length = 0;
      sheetBlob = null;
      releaseCanvas(sheet);
      if (exportCanvasRef.current === sheet) exportCanvasRef.current = null;
      if (exportRunRef.current === run) exportRunRef.current = null;
      setExportBusy("");
      setMotionProgress(null);
      setExportRunning(false);
    }
  };

  const cancelExport = () => {
    const run = exportRunRef.current;
    if (!run || run.cancelled) return;
    run.cancel();
    setExportBusy("");
    setExportError("Export dibatalkan. Tidak ada file yang diunduh.");
  };

  const exportDialog = doc && clip && showExport ? (
    <Modal title="Export animasi" onClose={() => !exportRunRef.current && setShowExport(false)}>
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          Export dirender frame demi frame dari evaluator yang sama dengan
          preview, jadi urutan dan posisi frame identik.
          {doc.background
            ? " Background solid ikut ter-render."
            : " Background transparan (alpha) — siap ditempel di atas latar video apa pun."}
          {" "}Ini hanya hasil render frame animasi, bukan cadangan rig/proyek
          yang bisa diedit. Gunakan "Cadangkan proyek" di toolbar untuk
          menyimpan proyek beserta gambarnya.
        </p>
        <p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
          Batas export: maksimal {MAX_EXPORT_FRAME_COUNT.toLocaleString("id-ID")} frame dan ukuran ZIP PNG sequence maksimal {Math.round(MAX_EXPORT_ARCHIVE_BYTES / (1024 * 1024))} MiB. Render per frame dibatasi hingga {MAX_RENDERED_FRAME_EDGE.toLocaleString("id-ID")} px per sisi dan {Math.round(MAX_RENDERED_FRAME_RGBA_BYTES / (1024 * 1024))} MiB RGBA; spritesheet hingga {MAX_SPRITESHEET_DIMENSION.toLocaleString("id-ID")} px per sisi dan {MAX_SPRITESHEET_PIXEL_COUNT.toLocaleString("id-ID")} piksel. Jika batas terlampaui, export menampilkan alasan dan tidak mengubah skala atau rentang frame.
        </p>
        <fieldset disabled={exportRunning} className="grid min-w-0 grid-cols-3 gap-2">
          <NumField label="Frame awal" value={exportStart} min={0} max={clip.duration - 1} onChange={(v) => setExportStart(Math.round(v))} />
          <NumField label="Frame akhir" value={exportEnd} min={0} max={clip.duration - 1} onChange={(v) => setExportEnd(Math.round(v))} />
          <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Skala</span>
            <select
              aria-label="Skala export"
              value={exportScale}
              onChange={(e) => setExportScale(Number(e.target.value))}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
            >
              <option value={1}>100% ({doc.width}×{doc.height})</option>
              <option value={0.5}>50%</option>
              <option value={0.25}>25%</option>
            </select>
          </label>
        </fieldset>
        <button
          type="button"
          disabled={exportRunning || !!exportRunRef.current}
          onClick={() => void exportFrames("png-sequence")}
          className="rounded-xl bg-[var(--accent)] px-4 py-3 text-left font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          PNG sequence (ZIP)
          <span className="block text-xs font-normal opacity-80">
            frame_0001.png, frame_0002.png, … — format jembatan terbaik ke video.
          </span>
        </button>
        <button
          type="button"
          disabled={exportRunning || !!exportRunRef.current}
          onClick={() => void exportFrames("spritesheet")}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-left font-bold disabled:opacity-50"
        >
          Spritesheet PNG + metadata JSON (ZIP)
          <span className="block text-xs font-normal text-[var(--dim)]">
            Satu gambar grid plus posisi tiap frame, FPS, dan durasi.
          </span>
        </button>
        <fieldset disabled={exportRunning} className="flex min-w-0 flex-col gap-2 rounded-lg border border-[var(--border)] p-3">
          <legend className="px-1 text-sm font-bold">GIF dan WebM</legend>
          <label className="flex items-center gap-2 text-sm">
            Kualitas GIF/WebM
            <select aria-label="Kualitas GIF/WebM" value={quality}
              onChange={(e) => {
                const next = e.target.value;
                if (next === "compact" || next === "balanced" || next === "high") setQuality(next);
              }}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2"
            >
              <option value="compact">Ringkas · GIF 64 warna</option>
              <option value="balanced">Seimbang · GIF 128 warna</option>
              <option value="high">Tinggi · GIF 256 warna</option>
            </select>
          </label>
          {doc.background ? <p className="text-xs text-[var(--dim)]">Menggunakan latar solid proyek.</p> : (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={keepAlpha} onChange={(e) => setKeepAlpha(e.target.checked)} />
                Pertahankan transparansi
              </label>
              {!keepAlpha && (
                <label className="flex items-center gap-2 text-sm">
                  Warna latar ekspor
                  <input type="color" value={matte} onChange={(e) => setMatte(e.target.value)} />
                </label>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void exportFrames("gif")}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold disabled:opacity-50">
              Export GIF
            </button>
            <button type="button" disabled={!webmAvailable} onClick={() => void exportFrames("webm")}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold disabled:opacity-50">
              Export WebM
            </button>
          </div>
          <p className="text-xs text-[var(--dim)]">
            GIF maksimal 50 FPS, memakai transparansi 1-bit, dan mengikuti loop klip. WebM menyertakan audio WAV klip yang tidak dibisukan (Opus); transparansi bergantung pada pemutar.
            {" "}{webmAvailable ? "Dukungan encoder dan ukuran WebM diperiksa saat ekspor." : "WebCodecs tidak tersedia; gunakan GIF atau PNG sequence."}
          </p>
        </fieldset>
        {motionProgress && exportBusy && (
          <progress aria-label="Progress encoding" value={motionProgress.processed} max={motionProgress.total} className="w-full" />
        )}
        {exportBusy && (
          <p role="status" className="text-sm text-[var(--accent)]">
            {exportBusy}
          </p>
        )}
        {exportRunning && exportRunRef.current && !exportRunRef.current.cancelled && (
          <button
            type="button"
            onClick={cancelExport}
            className="rounded-lg border border-[var(--coral)] px-3 py-2 text-sm font-semibold text-[var(--coral)]"
          >
            Batalkan export
          </button>
        )}
        {exportError && (
          <p role="alert" className="text-sm text-[var(--coral)]">
            {exportError}
          </p>
        )}
      </div>
    </Modal>
  ) : null;

  return { openExport, exportDialog, archiveBusy, exportProjectArchive, onProjectArchiveSelected };
}
