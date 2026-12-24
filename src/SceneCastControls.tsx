import { useEffect, useRef, useState } from "react";
import { NumField, SectionTitle } from "./editorControls";
import type { UpdateDoc } from "./editorTypes";
import type { ProjectDoc } from "./model";
import { readProjectArchive } from "./projectArchive";
import { parseProjectDoc } from "./projectValidation";
import { importLibraryClips, planActorImport } from "./sceneCast";

export type SceneCastControlsProps = {
  doc: ProjectDoc;
  updateDoc: UpdateDoc;
  uploadAsset: (name: string, blob: Blob, mimeType: string) => Promise<{ blobKey: string; url: string }>;
  showNotice: (text: string) => void;
  isCurrent: (doc: ProjectDoc) => boolean;
  onDiscardBlob: (key: string) => void;
};

const inputStyle = "w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]";
const buttonStyle = "rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-semibold text-[var(--text)] disabled:opacity-50";
const helpStyle = "text-xs text-[var(--dim)]";

export function SceneCastControls({ doc, updateDoc, uploadAsset, showNotice, isCurrent, onDiscardBlob }: SceneCastControlsProps) {
  const mounted = useRef(false);
  const actorInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"actor" | "library" | null>(null);
  const [error, setError] = useState("");
  const [actorFile, setActorFile] = useState<File | null>(null);
  const [actorName, setActorName] = useState("");
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [layer, setLayer] = useState<"front" | "back">("front");
  const [library, setLibrary] = useState<ProjectDoc | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const submitActor = async () => {
    if (busy || !actorFile) return;
    setBusy("actor");
    setError("");
    const requireCurrent = () => {
      if (!mounted.current || !isCurrent(doc)) throw new Error("Adegan berubah. Ulangi impor karakter pada proyek aktif.");
    };
    const uploaded = new Map<string, string>();
    let applied = false;
    try {
      const archive = await readProjectArchive(actorFile);
      requireCurrent();
      const source = parseProjectDoc(archive.doc);
      const plan = planActorImport(doc, source, { name: actorName.trim() || archive.name, x, y, layer });
      const originals = new Map(archive.assets.map((entry) => [entry.oldKey, entry]));
      for (const asset of plan.importedAssets) {
        if (asset.kind !== "blob" || !asset.blobKey) continue;
        const oldKey = asset.blobKey;
        let newKey = uploaded.get(oldKey);
        if (newKey === undefined) {
          const entry = originals.get(oldKey);
          if (!entry) throw new Error(`Gambar “${asset.name}” tidak ditemukan dalam arsip.`);
          ({ blobKey: newKey } = await uploadAsset(entry.name, entry.blob, entry.mimeType));
          uploaded.set(oldKey, newKey);
          requireCurrent();
        }
        asset.blobKey = newKey;
      }
      requireCurrent();
      updateDoc((draft) => { Object.assign(draft, plan.doc); });
      applied = true;
      setActorFile(null);
      if (actorInput.current) actorInput.current.value = "";
      showNotice(`Karakter “${plan.actorName}” ditambahkan ke adegan.`);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "Karakter tidak dapat diimpor.");
    } finally {
      if (!applied) for (const key of uploaded.values()) onDiscardBlob(key);
      if (mounted.current) setBusy(null);
    }
  };

  const readLibrary = async (file: File) => {
    setBusy("library");
    setError("");
    setLibrary(null);
    setSelected(new Set());
    try {
      const archive = await readProjectArchive(file);
      const source = parseProjectDoc(archive.doc);
      if (!mounted.current) return;
      setLibrary(source);
      setSelected(new Set([source.activeClipId]));
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "Pustaka animasi tidak dapat dibaca.");
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const submitLibrary = () => {
    if (busy || !library || !isCurrent(doc)) return;
    setError("");
    try {
      const next = importLibraryClips(doc, library, selected);
      updateDoc((draft) => { draft.clips = next.clips; });
      setSelected(new Set());
      showNotice(`${selected.size} klip ditambahkan. Klip aktif tidak diubah.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Klip terpilih tidak dapat diimpor.");
    }
  };

  return (
    <div className="mt-4 space-y-4">
      <fieldset disabled={busy !== null} className="space-y-2 border-t border-[var(--border)] pt-4">
        <SectionTitle>Tambah karakter</SectionTitle>
        <p className={helpStyle}>
          Gabungkan rig dan animasi klip aktif dari cadangan proyek lain tanpa membuat proyek baru.
          FPS kedua proyek harus sama. Latar, kamera, audio, dan pengulangan mengikuti adegan ini.
        </p>
        <label className={`block ${helpStyle}`}>
          Arsip karakter (.animproj)
          <input
            ref={actorInput}
            type="file"
            accept=".animproj"
            className={inputStyle}
            onChange={(event) => {
              setActorFile(event.currentTarget.files?.[0] ?? null);
              setError("");
            }}
          />
        </label>
        <label className={`block ${helpStyle}`}>
          Nama karakter
          <input value={actorName} onChange={(event) => setActorName(event.currentTarget.value)}
            placeholder="Nama proyek asal" className={inputStyle} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <NumField label="Geser X (px)" value={x} onChange={setX} />
          <NumField label="Geser Y (px)" value={y} onChange={setY} />
        </div>
        <label className={`block ${helpStyle}`}>
          Lapisan karakter
          <select value={layer} onChange={(event) => setLayer(event.currentTarget.value === "back" ? "back" : "front")}
            className={inputStyle}>
            <option value="front">Di depan karakter lain</option>
            <option value="back">Di belakang karakter lain</option>
          </select>
        </label>
        <button type="button" className={buttonStyle} disabled={!actorFile} onClick={() => void submitActor()}>
          {busy === "actor" ? "Mengimpor karakter…" : "Impor karakter"}
        </button>
      </fieldset>
      <fieldset disabled={busy !== null} className="space-y-2 border-t border-[var(--border)] pt-4">
        <SectionTitle>Pustaka animasi</SectionTitle>
        <p className={helpStyle}>
          Gunakan Cadangkan proyek untuk membuat pustaka .animproj. Impor menambah klip baru untuk rig dengan
          nama tulang dan slot yang unik dan cocok, serta FPS yang sama. Gambar animasi dicocokkan dengan aset
          yang sudah ada; latar, kamera, dan audio tidak disalin.
        </p>
        <label className={`block ${helpStyle}`}>
          Arsip pustaka (.animproj)
          <input
            type="file"
            accept=".animproj"
            className={inputStyle}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void readLibrary(file);
            }}
          />
        </label>
        {busy === "library" && <p className={helpStyle} role="status">Membaca pustaka…</p>}
        {library && (
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {library.clips.map((clip) => (
              <label key={clip.id} className="flex items-center gap-2 text-sm text-[var(--text)]">
                <input type="checkbox" checked={selected.has(clip.id)} onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((current) => {
                    const next = new Set(current);
                    if (checked) next.add(clip.id);
                    else next.delete(clip.id);
                    return next;
                  });
                }} />
                {clip.name} <span className={helpStyle}>({clip.duration} frame)</span>
              </label>
            ))}
          </div>
        )}
        <button type="button" className={buttonStyle} disabled={!selected.size} onClick={submitLibrary}>
          Impor klip terpilih
        </button>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
