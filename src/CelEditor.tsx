import type { ImageSource } from "./canvasRenderer";
import { ToolButton } from "./editorControls";
import type { Asset } from "./model";
import type { CelPainter } from "./useCelPainter";

export type StageCelEdit = {
  clipId: string;
  slotId: string;
  frameId: string;
  asset: Asset;
  image: ImageSource | null;
  onClose: () => void;
  onSave: (canvas: HTMLCanvasElement) => Promise<void>;
};

export function CelEditor({ edit, painter, canPaint }: {
  edit: StageCelEdit;
  painter: CelPainter;
  canPaint: boolean;
}) {
  const { saving, tool, history } = painter;
  return (
    <fieldset aria-label="Editor cel di stage" disabled={saving} className="absolute inset-x-2 bottom-2 z-20 flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg">
      <span className="text-xs font-semibold">Cel · {edit.asset.name}</span>
      <ToolButton label="Kuas cel (B)" active={tool === "brush"} onClick={() => painter.setTool("brush")}>Kuas</ToolButton>
      <ToolButton label="Penghapus cel (E)" active={tool === "eraser"} onClick={() => painter.setTool("eraser")}>Penghapus</ToolButton>
      <label className="flex items-center gap-1 text-xs">Warna <input aria-label="Warna kuas" type="color" value={painter.color} onChange={(e) => painter.setColor(e.target.value)} /></label>
      <label className="flex items-center gap-1 text-xs">Ukuran <input aria-label="Ukuran kuas" className="w-14" type="number" min={1} max={256} value={painter.size} onChange={(e) => painter.setSize(Math.max(1, Math.min(256, Number(e.target.value) || 1)))} /></label>
      <label className="flex items-center gap-1 text-xs">Opacity <input aria-label="Opacity kuas" className="w-16" type="range" min={0.05} max={1} step={0.05} value={painter.opacity} onChange={(e) => painter.setOpacity(Number(e.target.value))} /></label>
      <ToolButton label="Urungkan goresan" disabled={!history.undo} onClick={() => painter.traverse(false)}>↶</ToolButton>
      <ToolButton label="Ulangi goresan" disabled={!history.redo} onClick={() => painter.traverse(true)}>↷</ToolButton>
      <ToolButton label="Bersihkan cel" disabled={!canPaint} onClick={painter.clear}>Bersihkan</ToolButton>
      <ToolButton label="Tutup editor cel" onClick={edit.onClose}>Batal</ToolButton>
      <button type="button" disabled={!history.undo} onClick={() => void painter.save(edit.onSave)} className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
        {saving ? "Menyimpan…" : "Simpan cel"}
      </button>
      {!canPaint && <span role="status" className="w-full text-xs text-[var(--dim)]">{painter.canvas ? "Jeda playback dan kembali ke exposure yang diedit untuk menggambar." : "Memuat gambar cel…"}</span>}
    </fieldset>
  );
}
