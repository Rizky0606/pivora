import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "./platform";
import { api } from "./api";
import {
  ALL_PRESET_CLIPS,
  BONE_ROLE_LABELS,
  CANVAS_PRESETS,
  PRESET_CLIPS,
  SIDE_PRESET_CLIPS,
  activeClip,
  applyPresetAfterRigCompletion,
  applyPresetClip,
  blankDoc,
  boneDepths,
  boneLocalAt,
  boneWorldPoses,
  canvasToBlob,
  cloneDoc,
  downloadBlob,
  drawScene,
  effectiveSequenceFrames,
  effectiveSpriteAssetId,
  ensurePresetClips,
  refreshSampleAssets,
  evaluate,
  makeProceduralCanvas,
  partRoleInfo,
  presetCompatibility,
  renderFrameCanvas,
  rotatePoint,
  sampleDoc,
  sideSampleDoc,
  sequenceAt,
  slotWorld,
  uid,
  wouldCycle,
  type Asset,
  type Bone,
  type Clip,
  type ImageSource,
  type Interp,
  type Keyframe,
  type ProjectDoc,
  type Slot,
} from "./model";
import { SliceStudio } from "./SliceStudio";
import {
  blobKeysInSerializedDoc,
  recordHistorySnapshot,
  retainedBlobKeys,
} from "./assetHistory";
import {
  createProjectSwitchController,
  type ProjectSwitchController,
} from "./projectSwitch";
import { makeZip } from "./zip";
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
} from "./exportLimits";

type Selection = { type: "slot" | "bone"; id: string } | null;
type Mode = "rig" | "pose";
type Tool = "geser" | "putar" | "pivot";
type LoadedProject = {
  id: string;
  projectDoc: ProjectDoc;
  urls: Record<string, string>;
  savedSerialized?: string;
  notice?: string;
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const PX_PER_FRAME = 18;
/** Fixed id of the built-in sample project, so it can always be restored. */
const SAMPLE_PROJECT_ID = "karakter-contoh-awal";
const SAMPLE_PROJECT_NAME = "Karakter Contoh — Melambai";
const SIDE_SAMPLE_PROJECT_ID = "karakter-contoh-samping";
const SIDE_SAMPLE_PROJECT_NAME = "Karakter Contoh — Tampak Samping";

// ---------------------------------------------------------------------------
// Small UI pieces
// ---------------------------------------------------------------------------

function Icon({ d, size = 15 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  eyeOff:
    "M9.9 4.24A9.5 9.5 0 0 1 12 4c6.5 0 10 8 10 8a13.16 13.16 0 0 1-1.67 2.68 M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 8 10 8a9.74 9.74 0 0 0 5.39-1.61 M2 2l20 20",
  lock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4",
  unlock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 7.5-2",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  trash: "M3 6h18 M8 6V4h8v2 M6 6l1 15h10l1-15 M10 11v6 M14 11v6",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1",
  plus: "M12 5v14 M5 12h14",
  reset: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  undo: "M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "m15 14 5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3",
};

function ToolButton({
  label,
  title,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm whitespace-nowrap transition-colors disabled:opacity-35 ${
        active
          ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
          : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--dim)]"
      }`}
    >
      {children}
    </button>
  );
}

function NumField({
  label,
  value,
  step = 1,
  min,
  max,
  onChange,
  onBegin,
  onEnd,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
  onBegin?: () => void;
  onEnd?: () => void;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-[var(--dim)]">
      <span>{label}</span>
      <input
        aria-label={label}
        type="number"
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0}
        step={step}
        min={min}
        max={max}
        onFocus={onBegin}
        onBlur={onEnd}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]"
      />
    </label>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-xs font-bold tracking-widest text-[var(--dim)] uppercase">
      {children}
    </h2>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 pb-safe shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[var(--text)]">{title}</h2>
          <ToolButton label="Tutup" onClick={onClose}>
            ✕
          </ToolButton>
        </div>
        {children}
      </div>
    </div>
  );
}

async function fileDataBase64(file: File): Promise<string> {
  const { dataBase64 } = await fileToBase64(file);
  return dataBase64;
}

function imageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Gambar ${file.name} tidak bisa dibaca.`));
    };
    img.src = url;
  });
}

interface DragState {
  kind: "slot-move" | "slot-rotate" | "bone-move" | "bone-rotate" | "pivot";
  id: string;
  startPoint: { x: number; y: number };
  startDoc: ProjectDoc;
  center: { x: number; y: number };
  startAngle: number;
  parentRotation: number;
  boneRotation: number;
}

export function App() {
  const queryClient = useQueryClient();
  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });

  const [activeId, setActiveId] = useState<string | null>(null);
  const [doc, setDocState] = useState<ProjectDoc | null>(null);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [showEmpty, setShowEmpty] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [savedAt, setSavedAt] = useState<string>("");
  const [selection, setSelection] = useState<Selection>(null);
  const [mode, setMode] = useState<Mode>("pose");
  const [tool, setTool] = useState<Tool>("geser");
  const [showBones, setShowBones] = useState(true);
  const [frame, setFrameState] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loopPlayback, setLoopPlayback] = useState(true);
  const [onionOn, setOnionOn] = useState(true);
  const [onionOpacity, setOnionOpacity] = useState(0.35);
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<{
    title: string;
    body: string;
    label: string;
    action: () => void;
    onCancel?: () => void;
  } | null>(null);
  const [resettingSample, setResettingSample] = useState(false);
  const [autosaveTick, setAutosaveTick] = useState(0);
  const [showNewProject, setShowNewProject] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [sliceStudio, setSliceStudio] = useState<{
    sourceId: string | null;
    partId: string | null;
    tab: "potong" | "perbaiki";
    nonce: number;
  } | null>(null);
  const [imagesVersion, setImagesVersion] = useState(0);
  const [stageSize, setStageSize] = useState({ w: 800, h: 600 });
  const [histVersion, setHistVersion] = useState(0);
  const [mobilePanel, setMobilePanel] = useState<"slot" | "inspector">("slot");
  const [desktopPanel, setDesktopPanel] = useState<"scene" | "inspector" | null>(null);
  const [timelineExpanded, setTimelineExpanded] = useState(false);

  const docRef = useRef<ProjectDoc | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const lastSavedRef = useRef<string>("");
  const initDoneRef = useRef(false);
  const pastRef = useRef<string[]>([]);
  const futureRef = useRef<string[]>([]);
  const gestureSnapshotRef = useRef<string | null>(null);
  const imagesRef = useRef<Map<string, { src: string; img: ImageSource }>>(new Map());
  const framePosRef = useRef(0);
  const frameStateRef = useRef(frame);
  const playingRef = useRef(playing);
  const dragRef = useRef<DragState | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawFrameRef = useRef<(frame: number) => void>(() => {});
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const partsInputRef = useRef<HTMLInputElement | null>(null);
  const seqInputRef = useRef<HTMLInputElement | null>(null);
  const appendSeqInputRef = useRef<HTMLInputElement | null>(null);
  const projectArchiveInputRef = useRef<HTMLInputElement | null>(null);

  const noticeTimerRef = useRef<number | undefined>(undefined);
  /** While a sample reset is being confirmed/run, autosave must not fire:
      a late autosave of the edited sample could overwrite the restored one. */
  const resettingRef = useRef(false);
  const pendingSaveRef = useRef<Promise<unknown> | null>(null);
  const projectSwitchRef = useRef<ProjectSwitchController<LoadedProject> | null>(null);

  frameStateRef.current = frame;
  playingRef.current = playing;

  const clip: Clip | null = doc ? activeClip(doc) : null;
  const selectedSlot: Slot | null =
    doc && selection?.type === "slot"
      ? (doc.slots.find((s) => s.id === selection.id) ?? null)
      : null;
  const selectedBone: Bone | null =
    doc && selection?.type === "bone"
      ? (doc.bones.find((b) => b.id === selection.id) ?? null)
      : null;

  const showNotice = (text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 5200);
  };

  const setDocBoth = (next: ProjectDoc | null) => {
    docRef.current = next;
    setDocState(next);
  };

  const setFrame = (f: number) => {
    const duration = docRef.current ? activeClip(docRef.current).duration : 1;
    const clamped = Math.max(0, Math.min(duration - 1, Math.round(f)));
    framePosRef.current = clamped;
    setFrameState(clamped);
  };

  const cleanupDiscardedHistory = (discarded: readonly string[]) => {
    const candidates = [...new Set(discarded.flatMap(blobKeysInSerializedDoc))];
    if (!candidates.length) return;
    const retained = retainedBlobKeys(
      docRef.current ? JSON.stringify(docRef.current) : null,
      pastRef.current,
      futureRef.current,
      gestureSnapshotRef.current,
    );
    void api.collectUnreferencedAssets({ blobKeys: candidates, retainedBlobKeys: retained })
      .catch(() => undefined);
  };

  /** Apply a document change; record=true pushes an undo step. */
  const applyDoc = (next: ProjectDoc, record = true) => {
    if (record && docRef.current) {
      const discarded = recordHistorySnapshot(
        pastRef.current,
        futureRef.current,
        JSON.stringify(docRef.current),
      );
      setHistVersion((v) => v + 1);
      setDocBoth(next);
      cleanupDiscardedHistory(discarded);
      return;
    }
    setDocBoth(next);
  };

  const updateDoc = (mutate: (draft: ProjectDoc) => void, record = true) => {
    if (!docRef.current) return;
    const draft = cloneDoc(docRef.current);
    mutate(draft);
    applyDoc(draft, record);
  };

  const beginGesture = () => {
    if (docRef.current && gestureSnapshotRef.current === null) {
      gestureSnapshotRef.current = JSON.stringify(docRef.current);
    }
  };

  const endGesture = () => {
    const snapshot = gestureSnapshotRef.current;
    gestureSnapshotRef.current = null;
    if (snapshot && docRef.current && snapshot !== JSON.stringify(docRef.current)) {
      const discarded = recordHistorySnapshot(pastRef.current, futureRef.current, snapshot);
      setHistVersion((v) => v + 1);
      cleanupDiscardedHistory(discarded);
    }
  };

  const undo = () => {
    const prev = pastRef.current.pop();
    if (!prev || !docRef.current) return;
    futureRef.current.push(JSON.stringify(docRef.current));
    setDocBoth(JSON.parse(prev) as ProjectDoc);
    setHistVersion((v) => v + 1);
  };

  const redo = () => {
    const next = futureRef.current.pop();
    if (!next || !docRef.current) return;
    pastRef.current.push(JSON.stringify(docRef.current));
    setDocBoth(JSON.parse(next) as ProjectDoc);
    setHistVersion((v) => v + 1);
  };

  // ----- project loading ---------------------------------------------------

  const adoptProject = (
    id: string,
    projectDoc: ProjectDoc,
    urls: Record<string, string>,
    savedSerialized?: string,
  ) => {
    const discarded = [
      ...(docRef.current ? [JSON.stringify(docRef.current)] : []),
      ...pastRef.current,
      ...futureRef.current,
      ...(gestureSnapshotRef.current ? [gestureSnapshotRef.current] : []),
    ];
    activeIdRef.current = id;
    setActiveId(id);
    lastSavedRef.current = savedSerialized ?? JSON.stringify(projectDoc);
    pastRef.current = [];
    futureRef.current = [];
    gestureSnapshotRef.current = null;
    setHistVersion((v) => v + 1);
    setAssetUrls(urls);
    setDocBoth(projectDoc);
    setSelection(null);
    framePosRef.current = 0;
    setFrameState(0);
    setSaveState("saved");
    setShowEmpty(false);
    setLoading(false);
    setPlaying(true);
    cleanupDiscardedHistory(discarded);
  };

  if (!projectSwitchRef.current) {
    projectSwitchRef.current = createProjectSwitchController<ProjectDoc, LoadedProject>({
      getCurrent: () => {
        const currentId = activeIdRef.current;
        const currentDoc = docRef.current;
        return currentId && currentDoc
          ? {
              id: currentId,
              name: currentDoc.name,
              doc: currentDoc,
              lastSavedSerialized: lastSavedRef.current,
            }
          : null;
      },
      saveProject: (args) => {
        const pending = api.saveProject({
          ...args,
          retainedBlobKeys: retainedBlobKeys(
            docRef.current ? JSON.stringify(docRef.current) : null,
            pastRef.current,
            futureRef.current,
            gestureSnapshotRef.current,
          ),
        });
        pendingSaveRef.current = pending;
        return pending;
      },
      adoptProject: (loaded) => {
        adoptProject(loaded.id, loaded.projectDoc, loaded.urls, loaded.savedSerialized);
        if (loaded.notice) showNotice(loaded.notice);
      },
      onSaveStarted: () => setSaveState("saving"),
      shouldAutosave: () => !resettingRef.current,
      onSaved: ({ id, serialized }) => {
        if (id !== activeIdRef.current) return;
        lastSavedRef.current = serialized;
        setSaveState((prev) =>
          docRef.current && JSON.stringify(docRef.current) === serialized ? "saved" : prev,
        );
        setSavedAt(new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }));
        void queryClient.invalidateQueries({ queryKey: ["projects"] });
      },
      onAutosaveError: () => {
        setSaveState("error");
        showNotice("Autosave gagal. Periksa ruang penyimpanan browser, lalu ubah sesuatu untuk mencoba lagi.");
      },
    });
  }

  const openProject = async (id: string): Promise<boolean> => {
    setLoading(true);
    const loadProject = async (): Promise<LoadedProject> => {
      const res = await api.getProject({ id });
      const projectDoc = JSON.parse(res.doc) as ProjectDoc;
      if (id === SAMPLE_PROJECT_ID) {
        const addedClips = ensurePresetClips(projectDoc);
        const refreshedAssets = refreshSampleAssets(projectDoc);
        if (addedClips || refreshedAssets) {
          return {
            id: res.id,
            projectDoc,
            urls: res.assetUrls,
            savedSerialized: res.doc,
            notice: addedClips
              ? "Clip preset baru ditambahkan ke karakter contoh: Diam, Berjalan, Berlari, Memukul, Melompat. Pilih lewat tab clip di atas timeline."
              : "Karakter contoh diperbarui: tangan sekarang berjari (terbuka/kepalan berganti per beat). Untuk berjalan/berlari seperti aslinya, buka proyek \"Karakter Contoh — Tampak Samping\" di daftar proyek.",
          };
        }
      }
      return { id: res.id, projectDoc, urls: res.assetUrls };
    };
    try {
      const switched = await projectSwitchRef.current?.switchProject(loadProject);
      if (!switched) setLoading(false);
      return Boolean(switched);
    } catch (error) {
      setLoading(false);
      setSaveState("error");
      showNotice(
        `Gagal membuka proyek: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
      );
      return false;
    }
  };

  const createAndOpen = async (projectDoc: ProjectDoc, fixedId?: string) => {
    const id = fixedId ?? uid("proyek");
    const res = await api.createProject({
      id,
      name: projectDoc.name,
      doc: JSON.stringify(projectDoc),
    });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    if (!res.created) {
      // Another first-open already created it; open the stored copy.
      await openProject(id);
      return;
    }
    try {
      await projectSwitchRef.current?.switchProject(async () => ({
        id,
        projectDoc,
        urls: {},
      }));
    } catch (error) {
      setSaveState("error");
      showNotice(
        `Proyek berhasil dibuat, tetapi gagal dibuka karena perubahan proyek aktif tidak bisa disimpan: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}. Proyek aktif tetap terbuka.`,
      );
    }
  };

  /**
   * Restore a built-in sample project exactly as first created.
   * kind "depan" = front sample, "samping" = side sample, "keduanya" =
   * both. Other projects are never overwritten; imported image blobs
   * are left in storage, just unreferenced.
   */
  const resetSampleProject = async (kind: "depan" | "samping" | "keduanya") => {
    setResettingSample(true);
    try {
      if (pendingSaveRef.current) {
        try {
          await pendingSaveRef.current;
        } catch {
          // A failed autosave is superseded by the reset below.
        }
        pendingSaveRef.current = null;
      }
      const currentId = activeIdRef.current;
      const currentDoc = docRef.current;
      const resettingActive =
        currentId === SAMPLE_PROJECT_ID || currentId === SIDE_SAMPLE_PROJECT_ID;
      if (
        currentId &&
        currentDoc &&
        !resettingActive &&
        JSON.stringify(currentDoc) !== lastSavedRef.current
      ) {
        await api.saveProject({
          id: currentId,
          name: currentDoc.name,
          doc: JSON.stringify(currentDoc),
          retainedBlobKeys: retainedBlobKeys(
            JSON.stringify(currentDoc),
            pastRef.current,
            futureRef.current,
            gestureSnapshotRef.current,
          ),
        });
      }
      const targets: { id: string; doc: ProjectDoc }[] = [];
      if (kind === "depan" || kind === "keduanya") {
        targets.push({
          id: SAMPLE_PROJECT_ID,
          doc: sampleDoc(1024, 1024, 24, SAMPLE_PROJECT_NAME),
        });
      }
      if (kind === "samping" || kind === "keduanya") {
        targets.push({
          id: SIDE_SAMPLE_PROJECT_ID,
          doc: sideSampleDoc(1024, 1024, 24, SIDE_SAMPLE_PROJECT_NAME),
        });
      }
      const list = await api.listProjects({});
      for (const target of targets) {
        const serialized = JSON.stringify(target.doc);
        if (list.projects.some((p) => p.id === target.id)) {
          await api.saveProject({
            id: target.id,
            name: target.doc.name,
            doc: serialized,
            retainedBlobKeys: retainedBlobKeys(
              docRef.current ? JSON.stringify(docRef.current) : null,
              pastRef.current,
              futureRef.current,
              gestureSnapshotRef.current,
            ),
          });
        } else {
          const created = await api.createProject({
            id: target.id,
            name: target.doc.name,
            doc: serialized,
          });
          if (!created.created) {
            await api.saveProject({
              id: target.id,
              name: target.doc.name,
              doc: serialized,
              retainedBlobKeys: retainedBlobKeys(
                docRef.current ? JSON.stringify(docRef.current) : null,
                pastRef.current,
                futureRef.current,
                gestureSnapshotRef.current,
              ),
            });
          }
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      const openTarget = targets[targets.length - 1] as { id: string; doc: ProjectDoc };
      adoptProject(openTarget.id, openTarget.doc, {});
      setMode("pose");
      showNotice(
        kind === "keduanya"
          ? "Kedua karakter contoh (depan dan tampak samping) sudah direset ke semula dan tersimpan. Contoh samping dibuka dengan clip Berjalan."
          : kind === "samping"
            ? "Karakter contoh tampak samping sudah direset ke semula — menghadap kanan, clip Berjalan aktif, keenam clip samping kembali seperti awal."
            : "Karakter contoh depan sudah direset ke semula — keenam clip preset kembali seperti awal dan tersimpan.",
      );
    } catch (error) {
      showNotice(
        `Reset karakter contoh gagal: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
      );
      setAutosaveTick((v) => v + 1);
    } finally {
      resettingRef.current = false;
      setResettingSample(false);
    }
  };

  const askResetSample = () => {
    if (resettingSample) return;
    resettingRef.current = true;
    projectSwitchRef.current?.cancelAutosave();
    const activeIdNow = activeIdRef.current;
    const kind: "depan" | "samping" | "keduanya" =
      activeIdNow === SIDE_SAMPLE_PROJECT_ID
        ? "samping"
        : activeIdNow === SAMPLE_PROJECT_ID
          ? "depan"
          : "keduanya";
    const activeName = docRef.current?.name;
    const body =
      kind === "samping"
        ? "Semua perubahanmu pada contoh tampak samping ini — bone, slot, pivot, keyframe, arah hadap, penanda beat, kanvas, dan FPS — akan diganti kembali persis seperti semula (menghadap kanan, clip Berjalan aktif) dan tidak bisa di-undo. Contoh depan dan proyek lain tidak terpengaruh."
        : kind === "depan"
          ? "Semua perubahanmu pada proyek contoh depan ini — bone, slot, pivot, keyframe, exposure wajah, penanda beat, kanvas, dan FPS — akan diganti kembali persis seperti semula, termasuk keenam clip presetnya, dan tidak bisa di-undo. Contoh samping dan proyek lain tidak terpengaruh."
          : `Kedua karakter contoh (depan dan tampak samping) akan dipulihkan persis seperti semula, termasuk semua clip presetnya (dibuat ulang kalau sudah terhapus), lalu contoh samping dibuka. Proyek aktifmu${activeName ? ` "${activeName}"` : ""} tidak diubah dan tidak dihapus, begitu juga proyek lain dan gambar impormu. Perubahan lama pada kedua contoh tidak bisa di-undo.`;
    setConfirm({
      title:
        kind === "keduanya"
          ? "Reset kedua karakter contoh ke semula?"
          : "Reset karakter contoh ke semula?",
      body: `${body} Ini berbeda dari "Reset pose frame ini" yang hanya mengembalikan pose satu frame ke rest pose.`,
      label: "Ya, reset contoh",
      action: () => {
        void resetSampleProject(kind);
      },
      onCancel: () => {
        resettingRef.current = false;
        setAutosaveTick((v) => v + 1);
      },
    });
  };

  useEffect(() => {
    if (initDoneRef.current || !projectsQuery.data) return;
    initDoneRef.current = true;
    const projects = projectsQuery.data.projects;
    const first = projects[0];
    if (first) {
      void (async () => {
        // One-time: add the side-view sample beside existing projects so
        // it appears in the project list. If the user later deletes it,
        // the flag stops us recreating it on every load (Reset contoh
        // can still bring it back).
        let sideCreated = false;
        try {
          const flag = window.localStorage.getItem("rigging-side-sample-created");
          if (!flag && !projects.some((p) => p.id === SIDE_SAMPLE_PROJECT_ID)) {
            const sideDoc = sideSampleDoc(1024, 1024, 24, SIDE_SAMPLE_PROJECT_NAME);
            const res = await api.createProject({
              id: SIDE_SAMPLE_PROJECT_ID,
              name: sideDoc.name,
              doc: JSON.stringify(sideDoc),
            });
            sideCreated = res.created;
            window.localStorage.setItem("rigging-side-sample-created", "1");
            await queryClient.invalidateQueries({ queryKey: ["projects"] });
          }
        } catch {
          // Side sample creation is best-effort; the toolbar/reset can retry.
        }
        await openProject(first.id);
        if (sideCreated) {
          showNotice(
            "Baru: proyek \"Karakter Contoh — Tampak Samping\" ditambahkan di daftar proyek — karakter profil menghadap kanan dengan lutut/siku/pergelangan, tangan berjari, dan gait Berjalan/Berlari tampak samping. Tombol Balik arah membuatnya menghadap kiri.",
          );
        }
      })();
      return;
    }
    let initialized = false;
    try {
      initialized = window.localStorage.getItem("rigging-studio-initialized") === "1";
    } catch {
      initialized = false;
    }
    if (initialized) {
      setLoading(false);
      setShowEmpty(true);
      return;
    }
    try {
      window.localStorage.setItem("rigging-studio-initialized", "1");
    } catch {
      // Storage unavailable; sample still loads for this session.
    }
    void (async () => {
      // First run: create both samples, open the side one walking so the
      // gait is visible immediately; the front sample is in the list.
      const front = sampleDoc(1024, 1024, 24, SAMPLE_PROJECT_NAME);
      await api.createProject({
        id: SAMPLE_PROJECT_ID,
        name: front.name,
        doc: JSON.stringify(front),
      });
      try {
        window.localStorage.setItem("rigging-side-sample-created", "1");
      } catch {
        // Storage unavailable; samples still load for this session.
      }
      await createAndOpen(
        sideSampleDoc(1024, 1024, 24, SIDE_SAMPLE_PROJECT_NAME),
        SIDE_SAMPLE_PROJECT_ID,
      );
    })().catch((error: unknown) => {
      setLoading(false);
      setShowEmpty(true);
      showNotice(
        `Gagal membuat karakter contoh: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsQuery.data]);

  // ----- autosave ----------------------------------------------------------

  useEffect(() => {
    if (!doc || !activeId) return;
    const serialized = JSON.stringify(doc);
    if (serialized === lastSavedRef.current) {
      setSaveState("saved");
      return;
    }
    setSaveState("dirty");
    if (resettingRef.current) return;
    projectSwitchRef.current?.scheduleAutosave();
    return () => projectSwitchRef.current?.cancelAutosave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, activeId, autosaveTick]);

  // ----- images ------------------------------------------------------------

  useEffect(() => {
    if (!doc) return;
    for (const asset of doc.assets) {
      if (asset.kind === "procedural" && asset.proceduralId) {
        const src = `proc:${asset.proceduralId}`;
        if (imagesRef.current.get(asset.id)?.src !== src) {
          imagesRef.current.set(asset.id, {
            src,
            img: makeProceduralCanvas(asset.proceduralId),
          });
          setImagesVersion((v) => v + 1);
        }
      } else if (asset.blobKey) {
        const url = assetUrls[asset.blobKey];
        if (url && imagesRef.current.get(asset.id)?.src !== url) {
          const img = new Image();
          img.onload = () => {
            imagesRef.current.set(asset.id, { src: url, img });
            setImagesVersion((v) => v + 1);
          };
          img.onerror = () => {
            showNotice(`Gambar "${asset.name}" gagal dimuat dari penyimpanan.`);
          };
          img.src = url;
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, assetUrls]);

  const images = useMemo(() => {
    const map = new Map<string, ImageSource>();
    for (const [id, entry] of imagesRef.current) map.set(id, entry.img);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imagesVersion]);

  const assetThumb = (asset: Asset): string | null => {
    if (asset.kind === "procedural" && asset.proceduralId) {
      const entry = imagesRef.current.get(asset.id);
      if (entry && entry.img instanceof HTMLCanvasElement) {
        return entry.img.toDataURL();
      }
      return makeProceduralCanvas(asset.proceduralId).toDataURL();
    }
    return asset.blobKey ? (assetUrls[asset.blobKey] ?? null) : null;
  };

  // ----- playback ----------------------------------------------------------

  useEffect(() => {
    if (!playing || !doc || !clip) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Clamp clock jumps (tab switch, device sleep) so the playhead can
      // never run backwards or leap far past the clip.
      const elapsed = Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      const current = docRef.current;
      if (!current) return;
      const currentClip = activeClip(current);
      framePosRef.current += elapsed * current.fps;
      if (framePosRef.current < 0) framePosRef.current = 0;
      if (framePosRef.current >= currentClip.duration) {
        if (loopPlayback) {
          framePosRef.current %= currentClip.duration;
        } else {
          framePosRef.current = currentClip.duration - 1;
          drawFrameRef.current(framePosRef.current);
          frameStateRef.current = currentClip.duration - 1;
          setFrameState(currentClip.duration - 1);
          setPlaying(false);
          return;
        }
      }
      drawFrameRef.current(framePosRef.current);
      const displayFrame = Math.floor(framePosRef.current);
      if (displayFrame !== frameStateRef.current) {
        frameStateRef.current = displayFrame;
        setFrameState(displayFrame);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, loopPlayback, doc?.fps, clip?.duration]);

  // ----- keyboard ----------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (typing) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight") {
        setPlaying(false);
        setFrame(framePosRef.current + 1);
      } else if (e.key === "ArrowLeft") {
        setPlaying(false);
        setFrame(framePosRef.current - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ----- stage sizing + drawing --------------------------------------------

  useEffect(() => {
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => {
      const rect = wrap.getBoundingClientRect();
      setStageSize({ w: rect.width, h: rect.height });
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [doc !== null]);

  const stageScale = doc
    ? Math.max(0.05, Math.min((stageSize.w - 20) / doc.width, (stageSize.h - 20) / doc.height))
    : 0.5;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !doc || !clip) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(doc.width * stageScale * dpr);
    canvas.height = Math.round(doc.height * stageScale * dpr);
    canvas.style.width = `${doc.width * stageScale}px`;
    canvas.style.height = `${doc.height * stageScale}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr * stageScale, 0, 0, dpr * stageScale, 0, 0);
    const renderFrame = (frameToDraw: number) => {
      ctx.clearRect(0, 0, doc.width, doc.height);
      drawScene(ctx, doc, frameToDraw, images, {
        onionSkin: onionOn && !playingRef.current,
        onionOpacity,
        background: true,
      });

      const bonePoses = boneWorldPoses(doc, clip, frameToDraw);
      const unit = 1 / stageScale;
      const mirrorX = (x: number) => (doc.flipX ? doc.width - x : x);
      const mirrorRot = (r: number) => (doc.flipX ? -r : r);

      if (selectedSlot) {
        const world = slotWorld(selectedSlot, bonePoses);
        const asset = selectedSlot.attachment.kind === "sprite"
          ? doc.assets.find((a) => a.id === effectiveSpriteAssetId(clip, selectedSlot, frameToDraw))
          : (() => {
              const frames = effectiveSequenceFrames(clip, selectedSlot) ?? [];
              const hit = sequenceAt(frames, frameToDraw, true);
              return doc.assets.find((a) => a.id === (hit?.assetId ?? frames[0]?.assetId));
            })();
        if (asset) {
          ctx.save();
          ctx.translate(mirrorX(world.x), world.y);
          ctx.rotate((mirrorRot(world.rotation) * Math.PI) / 180);
          ctx.scale(doc.flipX ? -selectedSlot.scaleX : selectedSlot.scaleX, selectedSlot.scaleY);
          ctx.strokeStyle = "#f5b83d";
          ctx.lineWidth = 1.8 * unit;
          ctx.setLineDash([7 * unit, 5 * unit]);
          ctx.strokeRect(
            -selectedSlot.pivotX * asset.width,
            -selectedSlot.pivotY * asset.height,
            asset.width,
            asset.height,
          );
          ctx.restore();
        }
        ctx.save();
        ctx.strokeStyle = "#f5b83d";
        ctx.lineWidth = 2 * unit;
        const r = 11 * unit;
        ctx.beginPath();
        ctx.arc(mirrorX(world.x), world.y, r * 0.55, 0, Math.PI * 2);
        ctx.moveTo(mirrorX(world.x) - r, world.y);
        ctx.lineTo(mirrorX(world.x) + r, world.y);
        ctx.moveTo(mirrorX(world.x), world.y - r);
        ctx.lineTo(mirrorX(world.x), world.y + r);
        ctx.stroke();
        ctx.restore();
      }

      if (showBones) {
        ctx.save();
        for (const bone of doc.bones) {
          const pose = bonePoses.get(bone.id);
          if (!pose) continue;
          const end = rotatePoint(0, bone.length, mirrorRot(pose.rotation));
          const isSelected = selection?.type === "bone" && selection.id === bone.id;
          ctx.strokeStyle = isSelected ? "#f5b83d" : "rgba(45,212,191,0.85)";
          ctx.fillStyle = isSelected ? "#f5b83d" : "#2dd4bf";
          ctx.lineWidth = (isSelected ? 3.4 : 2.4) * unit;
          ctx.beginPath();
          ctx.moveTo(mirrorX(pose.x), pose.y);
          ctx.lineTo(mirrorX(pose.x) + end.x, pose.y + end.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(mirrorX(pose.x), pose.y, (isSelected ? 7 : 5.5) * unit, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#14161a";
          ctx.lineWidth = 1.4 * unit;
          ctx.stroke();
          if (isSelected) {
            ctx.fillStyle = "#f5b83d";
            ctx.font = `600 ${13 * unit}px system-ui, sans-serif`;
            ctx.fillText(bone.name, mirrorX(pose.x) + 10 * unit, pose.y - 10 * unit);
          }
        }
        ctx.restore();
      }
    };
    drawFrameRef.current = renderFrame;
    renderFrame(frameStateRef.current);
    return () => {
      drawFrameRef.current = () => {};
    };
  }, [doc, clip, images, stageScale, showBones, selection, selectedSlot, onionOn, onionOpacity]);

  useEffect(() => {
    if (!playing) drawFrameRef.current(frame);
  }, [frame, playing]);

  // ----- keyframe helpers ----------------------------------------------------

  const ensureKey = (draft: ProjectDoc, boneId: string, atFrame: number): Keyframe => {
    const draftClip = activeClip(draft);
    const bone = draft.bones.find((b) => b.id === boneId) as Bone;
    let track = draftClip.tracks.find((t) => t.boneId === boneId);
    if (!track) {
      track = { boneId, keys: [] };
      draftClip.tracks.push(track);
    }
    let existing = track.keys.find((k) => k.frame === atFrame);
    if (!existing) {
      const local = boneLocalAt(draft, draftClip, bone, atFrame);
      existing = {
        id: uid("key"),
        frame: atFrame,
        x: local.x,
        y: local.y,
        rotation: local.rotation,
        interp: "smooth",
      };
      track.keys.push(existing);
      track.keys.sort((a, b) => a.frame - b.frame);
    }
    return existing;
  };

  const keyAtFrame = (boneId: string, atFrame: number): Keyframe | null => {
    if (!clip) return null;
    const track = clip.tracks.find((t) => t.boneId === boneId);
    return track?.keys.find((k) => k.frame === atFrame) ?? null;
  };

  // ----- canvas pointer interaction ------------------------------------------

  const pointerToDoc = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const width = docRef.current?.width ?? 1;
    const rawX = ((e.clientX - rect.left) / rect.width) * width;
    return {
      // Hit-testing/dragging happens in unflipped document space, so a
      // flipped character still drags in the direction the pointer moves
      // on screen relative to the artwork.
      x: docRef.current?.flipX ? width - rawX : rawX,
      y: ((e.clientY - rect.top) / rect.height) * (docRef.current?.height ?? 1),
    };
  };

  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!doc || !clip) return;
    const point = pointerToDoc(e);
    const bonePoses = boneWorldPoses(doc, clip, frame);
    const threshold = 22 / stageScale;
    e.currentTarget.setPointerCapture(e.pointerId);

    // Pivot handle of the selected slot.
    if (tool === "pivot" && selectedSlot && !selectedSlot.locked) {
      const world = slotWorld(selectedSlot, bonePoses);
      if (Math.hypot(point.x - world.x, point.y - world.y) <= threshold * 1.4) {
        beginGesture();
        dragRef.current = {
          kind: "pivot",
          id: selectedSlot.id,
          startPoint: point,
          startDoc: cloneDoc(doc),
          center: world,
          startAngle: 0,
          parentRotation: 0,
          boneRotation: selectedSlot.boneId
            ? (bonePoses.get(selectedSlot.boneId)?.rotation ?? 0)
            : 0,
        };
        return;
      }
    }

    // Bone joints.
    if (showBones) {
      let nearest: { bone: Bone; dist: number } | null = null;
      for (const bone of doc.bones) {
        const pose = bonePoses.get(bone.id);
        if (!pose) continue;
        const dist = Math.hypot(point.x - pose.x, point.y - pose.y);
        if (dist <= threshold && (!nearest || dist < nearest.dist)) {
          nearest = { bone, dist };
        }
      }
      if (nearest) {
        const bone = nearest.bone;
        const pose = bonePoses.get(bone.id) as { x: number; y: number; rotation: number };
        setSelection({ type: "bone", id: bone.id });
        setMobilePanel("inspector");
        setDesktopPanel("inspector");
        beginGesture();
        dragRef.current = {
          kind: tool === "putar" ? "bone-rotate" : "bone-move",
          id: bone.id,
          startPoint: point,
          startDoc: cloneDoc(doc),
          center: { x: pose.x, y: pose.y },
          startAngle: (Math.atan2(point.y - pose.y, point.x - pose.x) * 180) / Math.PI,
          parentRotation: bone.parentId
            ? (bonePoses.get(bone.parentId)?.rotation ?? 0)
            : 0,
          boneRotation: pose.rotation,
        };
        return;
      }
    }

    // Slots, topmost first.
    const items = evaluate(doc, frame);
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i] as (typeof items)[number];
      const local = rotatePoint(point.x - item.x, point.y - item.y, -item.rotation);
      const imgX = local.x / (item.slot.scaleX || 1) + item.slot.pivotX * item.asset.width;
      const imgY = local.y / (item.slot.scaleY || 1) + item.slot.pivotY * item.asset.height;
      if (imgX >= 0 && imgX <= item.asset.width && imgY >= 0 && imgY <= item.asset.height) {
        setSelection({ type: "slot", id: item.slot.id });
        setMobilePanel("inspector");
        setDesktopPanel("inspector");
        if (!item.slot.locked) {
          beginGesture();
          dragRef.current = {
            kind: tool === "putar" ? "slot-rotate" : tool === "pivot" ? "pivot" : "slot-move",
            id: item.slot.id,
            startPoint: point,
            startDoc: cloneDoc(doc),
            center: { x: item.x, y: item.y },
            startAngle:
              (Math.atan2(point.y - item.y, point.x - item.x) * 180) / Math.PI,
            parentRotation: 0,
            boneRotation: item.slot.boneId
              ? (bonePoses.get(item.slot.boneId)?.rotation ?? 0)
              : 0,
          };
        }
        return;
      }
    }
    setSelection(null);
  };

  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const point = pointerToDoc(e);
    const next = cloneDoc(drag.startDoc);
    const dx = point.x - drag.startPoint.x;
    const dy = point.y - drag.startPoint.y;
    const angleNow =
      (Math.atan2(point.y - drag.center.y, point.x - drag.center.x) * 180) / Math.PI;
    const dAngle = angleNow - drag.startAngle;

    if (drag.kind === "slot-move" || drag.kind === "slot-rotate" || drag.kind === "pivot") {
      const slot = next.slots.find((s) => s.id === drag.id);
      const startSlot = drag.startDoc.slots.find((s) => s.id === drag.id);
      if (!slot || !startSlot) return;
      if (drag.kind === "slot-move") {
        const local = rotatePoint(dx, dy, -drag.boneRotation);
        slot.x = startSlot.x + local.x;
        slot.y = startSlot.y + local.y;
      } else if (drag.kind === "slot-rotate") {
        slot.rotation = startSlot.rotation + dAngle;
      } else {
        // Move pivot to the pointer while the artwork stays in place.
        const asset =
          startSlot.attachment.kind === "sprite"
            ? drag.startDoc.assets.find(
                (a) => a.id === (startSlot.attachment as { assetId: string }).assetId,
              )
            : drag.startDoc.assets.find(
                (a) =>
                  a.id ===
                  (startSlot.attachment as { frames: { assetId: string }[] }).frames[0]
                    ?.assetId,
              );
        if (!asset) return;
        const worldRot =
          drag.boneRotation + startSlot.rotation;
        const deltaImg = rotatePoint(
          point.x - drag.center.x,
          point.y - drag.center.y,
          -worldRot,
        );
        slot.pivotX = Math.max(
          -0.5,
          Math.min(1.5, startSlot.pivotX + deltaImg.x / (startSlot.scaleX || 1) / asset.width),
        );
        slot.pivotY = Math.max(
          -0.5,
          Math.min(1.5, startSlot.pivotY + deltaImg.y / (startSlot.scaleY || 1) / asset.height),
        );
        const local = rotatePoint(
          point.x - drag.center.x,
          point.y - drag.center.y,
          -drag.boneRotation,
        );
        slot.x = startSlot.x + local.x;
        slot.y = startSlot.y + local.y;
      }
    } else {
      const bone = next.bones.find((b) => b.id === drag.id);
      const startBone = drag.startDoc.bones.find((b) => b.id === drag.id);
      if (!bone || !startBone) return;
      if (mode === "rig") {
        if (drag.kind === "bone-move") {
          const local = rotatePoint(dx, dy, -drag.parentRotation);
          bone.restX = startBone.restX + local.x;
          bone.restY = startBone.restY + local.y;
        } else {
          bone.restRotation = startBone.restRotation + dAngle;
        }
      } else {
        const startLocal = boneLocalAt(
          drag.startDoc,
          activeClip(drag.startDoc),
          startBone,
          frame,
        );
        const key = ensureKey(next, drag.id, frame);
        if (drag.kind === "bone-move") {
          const local = rotatePoint(dx, dy, -drag.parentRotation);
          key.x = startLocal.x + local.x;
          key.y = startLocal.y + local.y;
          key.rotation = startLocal.rotation;
        } else {
          key.x = startLocal.x;
          key.y = startLocal.y;
          key.rotation = startLocal.rotation + dAngle;
        }
      }
    }
    setDocBoth(next);
  };

  const onCanvasPointerUp = () => {
    if (dragRef.current) {
      dragRef.current = null;
      endGesture();
    }
  };

  // ----- import --------------------------------------------------------------

  const importFiles = async (
    fileList: FileList | null,
    kind: "parts" | "sequence" | "append-sequence",
  ) => {
    if (!fileList || fileList.length === 0 || !docRef.current) return;
    const files = Array.from(fileList).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
    const imported: Asset[] = [];
    const errors: string[] = [];
    const newUrls: Record<string, string> = {};
    let done = 0;
    for (const file of files) {
      done += 1;
      showNotice(`Mengimpor ${done}/${files.length}: ${file.name}…`);
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        errors.push(`${file.name}: format harus PNG/JPG/WebP`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        errors.push(`${file.name}: lebih dari 10 MB`);
        continue;
      }
      try {
        const dims = await imageDimensions(file);
        const dataBase64 = await fileDataBase64(file);
        const res = await api.uploadAsset({
          name: file.name,
          mimeType: file.type,
          dataBase64,
        });
        newUrls[res.blobKey] = res.url;
        imported.push({
          id: uid("aset"),
          name: file.name.replace(/\.[^.]+$/, ""),
          kind: "blob",
          blobKey: res.blobKey,
          width: dims.width,
          height: dims.height,
          mime: file.type,
        });
      } catch (error) {
        errors.push(
          `${file.name}: ${error instanceof Error ? error.message : "gagal diimpor"}`,
        );
      }
    }
    if (imported.length === 0) {
      showNotice(errors.join(" · ") || "Tidak ada gambar yang terimpor.");
      return;
    }
    setAssetUrls((prev) => ({ ...prev, ...newUrls }));
    const current = docRef.current;
    const maxZ = current.slots.reduce((m, s) => Math.max(m, s.z), 0);
    let newSelection: Selection = null;
    updateDoc((draft) => {
      draft.assets.push(...imported);
      if (kind === "parts") {
        imported.forEach((asset, i) => {
          const fit =
            Math.min(draft.width, draft.height) * 0.45;
          const scale = Math.min(1, fit / Math.max(asset.width, asset.height));
          const slot: Slot = {
            id: uid("slot"),
            name: asset.name,
            boneId: null,
            visible: true,
            locked: false,
            z: maxZ + 1 + i,
            x: draft.width / 2 + i * 36,
            y: draft.height / 2 + i * 36,
            rotation: 0,
            scaleX: scale,
            scaleY: scale,
            opacity: 1,
            pivotX: 0.5,
            pivotY: 0.5,
            attachment: { kind: "sprite", assetId: asset.id },
          };
          draft.slots.push(slot);
          newSelection = { type: "slot", id: slot.id };
        });
      } else if (kind === "sequence") {
        const first = imported[0] as Asset;
        const fitH = draft.height * 0.7;
        const scale = Math.min(1, fitH / Math.max(first.height, 1));
        const slot: Slot = {
          id: uid("slot"),
          name: `Urutan frame (${imported.length} gambar)`,
          boneId: null,
          visible: true,
          locked: false,
          z: maxZ + 1,
          x: draft.width / 2,
          y: draft.height / 2,
          rotation: 0,
          scaleX: scale,
          scaleY: scale,
          opacity: 1,
          pivotX: 0.5,
          pivotY: 0.5,
          attachment: {
            kind: "sequence",
            loop: true,
            frames: imported.map((asset) => ({
              id: uid("frm"),
              assetId: asset.id,
              duration: 2,
            })),
          },
        };
        draft.slots.push(slot);
        newSelection = { type: "slot", id: slot.id };
      } else {
        const target =
          selection?.type === "slot"
            ? draft.slots.find((s) => s.id === selection.id)
            : undefined;
        if (target && target.attachment.kind === "sequence") {
          const override = activeClip(draft).sequenceOverrides?.[target.id];
          (override ?? target.attachment.frames).push(
            ...imported.map((asset) => ({
              id: uid("frm"),
              assetId: asset.id,
              duration: 2,
            })),
          );
          newSelection = { type: "slot", id: target.id };
        }
      }
    });
    if (newSelection) setSelection(newSelection);
    setMobilePanel("inspector");
    showNotice(
      errors.length
        ? `Terimpor ${imported.length} gambar. Gagal: ${errors.join(" · ")}`
        : `Terimpor ${imported.length} gambar.`,
    );
  };

  const onFileInput = (kind: "parts" | "sequence" | "append-sequence") => (
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    void importFiles(e.target.files, kind);
    e.target.value = "";
  };

  // ----- artwork slicing (MVP-1) ---------------------------------------------

  const openSliceStudio = (
    sourceId: string | null = null,
    partId: string | null = null,
    tab: "potong" | "perbaiki" = "potong",
  ) => {
    setPlaying(false);
    setSliceStudio({ sourceId, partId, tab, nonce: Date.now() });
  };

  /** Upload one image produced inside the slicing workspace. */
  const uploadAssetBytes = async (
    name: string,
    dataBase64: string,
    mimeType: string,
  ): Promise<{ blobKey: string; url: string }> => {
    const res = await api.uploadAsset({ name, mimeType, dataBase64 });
    setAssetUrls((prev) => ({ ...prev, [res.blobKey]: res.url }));
    return res;
  };

  // ----- structure edits -----------------------------------------------------

  const addBone = () => {
    if (!doc) return;
    const parent =
      selectedBone ?? doc.bones.find((b) => b.parentId === null) ?? doc.bones[0] ?? null;
    const bone: Bone = {
      id: uid("bone"),
      name: `Bone ${doc.bones.length + 1}`,
      parentId: parent?.id ?? null,
      restX: parent ? 0 : doc.width / 2,
      restY: parent ? parent.length * 0.85 : doc.height / 2,
      restRotation: 0,
      length: Math.min(doc.width, doc.height) * 0.14,
    };
    updateDoc((draft) => {
      draft.bones.push(bone);
    });
    setSelection({ type: "bone", id: bone.id });
    setMode("rig");
    setMobilePanel("inspector");
  };

  const deleteBone = (bone: Bone) => {
    if (!doc || !clip) return;
    const bonePoses = boneWorldPoses(doc, clip, frame);
    setConfirm({
      title: `Hapus bone "${bone.name}"?`,
      body: "Bone anak akan dipindah ke induk bone ini, slot yang terpasang menjadi berdiri sendiri (posisinya dipertahankan), dan keyframe bone ini dihapus.",
      label: "Hapus bone",
      action: () => {
        updateDoc((draft) => {
          for (const child of draft.bones) {
            if (child.parentId === bone.id) child.parentId = bone.parentId;
          }
          for (const slot of draft.slots) {
            if (slot.boneId === bone.id) {
              const world = slotWorld(slot, bonePoses);
              slot.boneId = null;
              slot.x = world.x;
              slot.y = world.y;
              slot.rotation = world.rotation;
            }
          }
          for (const c of draft.clips) {
            c.tracks = c.tracks.filter((t) => t.boneId !== bone.id);
          }
          draft.bones = draft.bones.filter((b) => b.id !== bone.id);
        });
        setSelection(null);
      },
    });
  };

  const deleteSlot = (slot: Slot) => {
    setConfirm({
      title: `Hapus slot "${slot.name}"?`,
      body: "Slot dan gambar terpasangnya hilang dari proyek ini. Operasi ini bisa di-undo.",
      label: "Hapus slot",
      action: () => {
        updateDoc((draft) => {
          draft.slots = draft.slots.filter((s) => s.id !== slot.id);
          for (const c of draft.clips) {
            if (c.sequenceOverrides) delete c.sequenceOverrides[slot.id];
          }
        });
        setSelection(null);
      },
    });
  };

  const moveSlotZ = (slot: Slot, dir: 1 | -1) => {
    if (!doc) return;
    const sorted = [...doc.slots].sort((a, b) => a.z - b.z);
    const idx = sorted.findIndex((s) => s.id === slot.id);
    const neighbor = sorted[idx + dir];
    if (!neighbor) return;
    updateDoc((draft) => {
      const a = draft.slots.find((s) => s.id === slot.id);
      const b = draft.slots.find((s) => s.id === neighbor.id);
      if (a && b) {
        const tmp = a.z;
        a.z = b.z;
        b.z = tmp;
      }
    });
  };

  const resetPoseAtFrame = () => {
    updateDoc((draft) => {
      for (const bone of draft.bones) {
        const key = ensureKey(draft, bone.id, frame);
        key.x = bone.restX;
        key.y = bone.restY;
        key.rotation = bone.restRotation;
      }
    });
    showNotice(`Pose di frame ${frame} direset ke rest pose untuk semua bone.`);
  };

  // ----- export --------------------------------------------------------------

  const [exportStart, setExportStart] = useState(0);
  const [exportEnd, setExportEnd] = useState(47);
  const [exportScale, setExportScale] = useState(1);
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
      await projectSwitchRef.current?.flushCurrent();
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
          await projectSwitchRef.current?.flushCurrent();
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
    kind: "png-sequence" | "spritesheet",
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
    const run = {
      cancelled: false,
      cancel: () => {
        run.cancelled = true;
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

  // ----- render --------------------------------------------------------------

  if (loading && !doc) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)] text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <p className="text-sm text-[var(--dim)]">Memuat Pivora…</p>
      </div>
    );
  }

  if (showEmpty && !doc) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)] p-4 text-[var(--text)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <input
          ref={projectArchiveInputRef}
          type="file"
          accept=".animproj,application/zip"
          title="Maksimal 52 MiB"
          className="hidden"
          aria-label="Impor cadangan proyek animasi"
          onChange={onProjectArchiveSelected}
        />
        <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
          <h1 className="text-xl font-bold">Pivora — 2D Character Rigging Studio</h1>
          <p className="mt-1 text-sm font-medium text-[var(--accent)]">
            Cut it. Rig it. Animate it frame by frame.
          </p>
          <p className="mt-2 text-sm text-[var(--dim)]">
            Animasikan karakter dari potongan gambar yang di-rig bone, gambar
            frame per frame, atau gabungan keduanya dalam satu timeline.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              className="rounded-xl bg-[var(--accent)] px-4 py-3 font-semibold text-[var(--on-accent)]"
              onClick={() =>
                void createAndOpen(
                  sideSampleDoc(1024, 1024, 24, SIDE_SAMPLE_PROJECT_NAME),
                  SIDE_SAMPLE_PROJECT_ID,
                )
              }
            >
              Muat karakter contoh tampak samping (berjalan/berlari)
            </button>
            <button
              type="button"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold"
              onClick={() =>
                void createAndOpen(sampleDoc(1024, 1024, 24, SAMPLE_PROJECT_NAME), SAMPLE_PROJECT_ID)
              }
            >
              Muat karakter contoh menghadap depan
            </button>
            <button
              type="button"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold"
              onClick={() => setShowNewProject(true)}
            >
              Buat proyek kosong
            </button>
            <button
              type="button"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold opacity-50"
              disabled
              title="Buka proyek terlebih dahulu untuk membuat cadangan"
            >
              Cadangkan proyek (.animproj)
            </button>
            <button
              type="button"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold disabled:opacity-50"
              disabled={archiveBusy !== null}
              onClick={() => projectArchiveInputRef.current?.click()}
            >
              {archiveBusy === "import" ? "Mengimpor cadangan…" : "Impor cadangan proyek (.animproj)"}
            </button>
          </div>
        </div>
        {showNewProject && (
          <NewProjectModal
            onClose={() => setShowNewProject(false)}
            onCreate={(projectDoc) => {
              setShowNewProject(false);
              void createAndOpen(projectDoc);
            }}
          />
        )}
      </div>
    );
  }

  if (!doc || !clip) return null;

  const depths = boneDepths(doc);
  const slotsByZDesc = [...doc.slots].sort((a, b) => b.z - a.z);
  const boneTracks = doc.bones.filter(
    (b) =>
      (clip.tracks.find((t) => t.boneId === b.id)?.keys.length ?? 0) > 0 ||
      (selection?.type === "bone" && selection.id === b.id),
  );
  const sequenceSlots = doc.slots.filter((s) => s.attachment.kind === "sequence");
  const markerAtFrame = clip.markers.find((m) => m.frame === frame);
  const saveLabel =
    saveState === "saving"
      ? "Menyimpan…"
      : saveState === "dirty"
        ? "Belum tersimpan"
        : saveState === "error"
          ? "Gagal menyimpan"
          : savedAt
            ? `Tersimpan ${savedAt}`
            : "Tersimpan";

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-[var(--bg)] text-[var(--text)] lg:h-dvh lg:overflow-hidden">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <input
        ref={partsInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        aria-label="Impor potongan gambar"
        onChange={onFileInput("parts")}
      />
      <input
        ref={seqInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        aria-label="Impor urutan frame"
        onChange={onFileInput("sequence")}
      />
      <input
        ref={appendSeqInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        aria-label="Tambah gambar ke urutan frame"
        onChange={onFileInput("append-sequence")}
      />
      <input
        ref={projectArchiveInputRef}
        type="file"
        accept=".animproj,application/zip"
        className="hidden"
        aria-label="Impor cadangan proyek animasi"
        onChange={onProjectArchiveSelected}
      />

      {/* Top bar */}
      <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 pt-safe shadow-[0_4px_20px_rgb(0_0_0/0.12)]">
        <div className="min-w-0 pr-1 leading-tight">
          <h1 className="text-base font-bold whitespace-nowrap">Pivora</h1>
          <p className="text-[10px] font-medium tracking-[0.14em] text-[var(--dim)] uppercase">
            2D animation studio
          </p>
        </div>
        <select
          aria-label="Proyek aktif"
          value={activeId ?? ""}
          onChange={(e) => void openProject(e.target.value)}
          className="min-h-9 max-w-52 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-sm font-semibold"
        >
          {(projectsQuery.data?.projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          {activeId &&
            !(projectsQuery.data?.projects ?? []).some((p) => p.id === activeId) && (
              <option value={activeId}>{doc.name}</option>
            )}
        </select>
        <ToolButton label="Proyek baru" onClick={() => setShowNewProject(true)}>
          <Icon d={ICONS.plus} /> Baru
        </ToolButton>
        <details className="group relative">
          <summary className="flex min-h-9 cursor-pointer list-none items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--dim)] hover:text-[var(--text)]">
            Lainnya <span className="ml-1 text-[10px]">▾</span>
          </summary>
          <div className="absolute left-0 top-full z-50 mt-2 flex min-w-44 flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-2xl">
        <ToolButton
          label="Reset karakter contoh ke animasi semula"
          title="Pulihkan karakter contoh yang sedang dibuka (depan atau tampak samping) persis ke semula; dari proyek lain, kedua contoh dipulihkan. Proyek buatanmu tidak terpengaruh."
          onClick={askResetSample}
          disabled={resettingSample}
        >
          <Icon d={ICONS.reset} /> {resettingSample ? "Mereset…" : "Reset contoh"}
        </ToolButton>
        <ToolButton
          label="Hapus proyek ini"
          onClick={() =>
            setConfirm({
              title: `Hapus proyek "${doc.name}"?`,
              body: "Proyek beserta gambar impornya dihapus permanen dari penyimpanan lokal browser ini.",
              label: "Hapus proyek",
              action: () => {
                void (async () => {
                  if (!activeId) return;
                  try {
                    await projectSwitchRef.current?.flushCurrent();
                  } catch (error) {
                    setSaveState("error");
                    showNotice(
                      `Gagal menyimpan proyek aktif; proyek tidak dihapus: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
                    );
                    return;
                  }
                  try {
                    await api.deleteProject({
                      id: activeId,
                      retainedBlobKeys: retainedBlobKeys(
                        docRef.current ? JSON.stringify(docRef.current) : null,
                        pastRef.current,
                        futureRef.current,
                        gestureSnapshotRef.current,
                      ),
                    });
                    const res = await api.listProjects({});
                    await queryClient.invalidateQueries({ queryKey: ["projects"] });
                    const next = res.projects[0];
                    const discarded = [
                      ...(docRef.current ? [JSON.stringify(docRef.current)] : []),
                      ...pastRef.current,
                      ...futureRef.current,
                      ...(gestureSnapshotRef.current ? [gestureSnapshotRef.current] : []),
                    ];
                    activeIdRef.current = null;
                    setActiveId(null);
                    pastRef.current = [];
                    futureRef.current = [];
                    gestureSnapshotRef.current = null;
                    setDocBoth(null);
                    cleanupDiscardedHistory(discarded);
                    if (next) void openProject(next.id);
                    else {
                      setShowEmpty(true);
                      setPlaying(false);
                    }
                  } catch (error) {
                    showNotice(
                      `Gagal menghapus proyek: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
                    );
                  }
                })();
              },
            })
          }
        >
          <Icon d={ICONS.trash} />
        </ToolButton>
          </div>
        </details>
        <span className="text-xs text-[var(--dim)]" role="status">
          {saveLabel}
        </span>

        <div className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
        <ToolButton
          label="Undo"
          onClick={undo}
          disabled={pastRef.current.length === 0}
          key={`undo-${histVersion}`}
        >
          <Icon d={ICONS.undo} />
        </ToolButton>
        <ToolButton
          label="Redo"
          onClick={redo}
          disabled={futureRef.current.length === 0}
          key={`redo-${histVersion}`}
        >
          <Icon d={ICONS.redo} />
        </ToolButton>

        <div className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
        <div className="flex w-full flex-wrap items-center gap-2 border-t border-[var(--border)]/70 pt-2">
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]" role="group" aria-label="Mode editor">
          {(["rig", "pose"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              aria-label={m === "rig" ? "Mode Rig (rest pose)" : "Mode Pose/Animasi (keyframe)"}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-9 px-3 text-sm ${
                mode === m
                  ? "bg-[var(--teal)] font-bold text-[#04211c]"
                  : "bg-[var(--surface-2)] text-[var(--text)]"
              }`}
            >
              {m === "rig" ? "Rig" : "Pose"}
            </button>
          ))}
        </div>
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]" role="group" aria-label="Alat kanvas">
          {(
            [
              ["geser", "Geser"],
              ["putar", "Putar"],
              ["pivot", "Pivot"],
            ] as [Tool, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              aria-label={`Alat ${label}`}
              aria-pressed={tool === t}
              onClick={() => setTool(t)}
              className={`min-h-9 px-3 text-sm ${
                tool === t
                  ? "bg-[var(--surface-2)] font-bold text-[var(--accent)]"
                  : "bg-[var(--surface)] text-[var(--dim)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <ToolButton
          label={showBones ? "Sembunyikan bone" : "Tampilkan bone"}
          active={showBones}
          onClick={() => setShowBones((v) => !v)}
        >
          Bone
        </ToolButton>
        <button
          type="button"
          aria-label="Buka ruang potong gambar: potong gambar karakter utuh di dalam aplikasi"
          title="Impor satu gambar utuh, potong jadi bagian tubuh, buat rig, terapkan preset"
          onClick={() => openSliceStudio()}
          className="min-h-9 rounded-lg border border-[var(--teal)] bg-[var(--teal)]/15 px-3 text-sm font-bold whitespace-nowrap text-[var(--teal)]"
        >
          ✂ Potong gambar
        </button>
        <ToolButton
          label={
            doc.facing === "kanan"
              ? doc.flipX
                ? "Balik arah: sekarang menghadap kiri, klik untuk menghadap kanan"
                : "Balik arah: sekarang menghadap kanan, klik untuk menghadap kiri"
              : doc.flipX
                ? "Balik arah: stage tampak depan sedang terbalik horizontal, klik untuk kembali normal"
                : "Balik arah: balik stage tampak depan secara horizontal"
          }
          title="Balik arah horizontal (kanan <-> kiri). Rig dan keyframe tidak berubah; preview dan export ikut terbalik."
          active={Boolean(doc.flipX)}
          onClick={() => {
            const next = !doc.flipX;
            updateDoc((draft) => {
              draft.flipX = next;
            });
            showNotice(
              doc.facing === "kanan"
                ? next
                  ? "Karakter sekarang menghadap KIRI. Urutan gambar dekat/jauh tetap sama, export ikut terbalik."
                  : "Karakter kembali menghadap KANAN."
                : next
                  ? "Stage dibalik horizontal (mirror). Export ikut terbalik."
                  : "Balik arah dimatikan.",
            );
          }}
        >
          ⇄ Balik arah
          {doc.facing === "kanan"
            ? doc.flipX
              ? " · kiri"
              : " · kanan"
            : doc.flipX
              ? " · terbalik"
              : " · depan"}
        </ToolButton>

        <div className="ml-auto flex flex-wrap items-center gap-2">
        <div className="hidden items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1 lg:flex" role="group" aria-label="Panel workspace">
          {(["scene", "inspector"] as const).map((panel) => (
            <button
              key={panel}
              type="button"
              aria-pressed={desktopPanel === panel}
              onClick={() => setDesktopPanel((current) => current === panel ? null : panel)}
              className={`min-h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${desktopPanel === panel ? "bg-[var(--surface-2)] text-[var(--text)] shadow-sm" : "text-[var(--dim)] hover:text-[var(--text)]"}`}
            >
              {panel === "scene" ? "Objek" : "Inspector"}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <ToolButton
            label="Pengaturan proyek dan perpustakaan clip preset Depan dan Samping"
            title="Buka perpustakaan preset Depan/Samping untuk proyek ini, termasuk tombol Lengkapi rig bila bone-nya belum lengkap"
            onClick={() => {
              setSelection(null);
              setMobilePanel("inspector");
              setDesktopPanel("inspector");
              inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            Proyek &amp; preset
          </ToolButton>
          <ToolButton label="Bantuan cara pakai" onClick={() => setShowHelp(true)}>
            Bantuan
          </ToolButton>
          <ToolButton
            label="Ekspor cadangan proyek yang bisa diedit"
            title="Unduh proyek aktif beserta gambarnya sebagai file .animproj, bukan hasil render animasi"
            onClick={() => void exportProjectArchive()}
            disabled={archiveBusy !== null}
          >
            {archiveBusy === "export" ? "Mencadangkan…" : "Cadangkan proyek"}
          </ToolButton>
          <ToolButton
            label="Impor cadangan proyek sebagai salinan baru"
            title="Pilih file .animproj maksimal 52 MiB; diimpor sebagai proyek baru tanpa menimpa proyek yang ada"
            onClick={() => projectArchiveInputRef.current?.click()}
            disabled={archiveBusy !== null}
          >
            {archiveBusy === "import" ? "Mengimpor…" : "Impor cadangan"}
          </ToolButton>
          <button
            type="button"
            onClick={openExport}
            className="min-h-9 rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)]"
          >
            Export animasi
          </button>
        </div>
        </div>
        </div>
      </header>

      {/* Mobile panel switch */}
      <div className="flex gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 lg:hidden">
        <ToolButton
          label="Panel slot dan bone"
          active={mobilePanel === "slot"}
          onClick={() => setMobilePanel("slot")}
        >
          Slot &amp; Bone
        </ToolButton>
        <ToolButton
          label="Panel inspector"
          active={mobilePanel === "inspector"}
          onClick={() => setMobilePanel("inspector")}
        >
          Inspector
        </ToolButton>
        <span className="ml-auto self-center text-xs text-[var(--dim)]">
          {mode === "rig" ? "Mode Rig: edit rest pose" : "Mode Pose: drag bone = keyframe"}
        </span>
      </div>

      <main
        className="flex w-full min-w-0 flex-1 flex-col lg:grid lg:min-h-0 lg:grid-rows-[minmax(0,1fr)_auto]"
        style={{
          gridTemplateColumns: desktopPanel === "scene"
            ? "18rem minmax(0, 1fr)"
            : desktopPanel === "inspector"
              ? "minmax(0, 1fr) 19rem"
              : "minmax(0, 1fr)",
        }}
      >
        {/* Left panel */}
        <aside
          className={`order-3 w-full min-w-0 flex-col gap-4 overflow-y-auto border-[var(--border)] bg-[var(--surface)] p-3 lg:order-none lg:h-full lg:min-h-0 lg:w-auto lg:border-r ${
            mobilePanel === "slot" ? "flex" : "hidden"
          } ${desktopPanel === "scene" ? "lg:flex" : "lg:hidden"}`}
          style={{ gridColumn: 1, gridRow: 1 }}
          aria-label="Panel slot dan bone"
        >
          <section className="flex flex-col gap-2">
            <SectionTitle>Impor gambar</SectionTitle>
            <button
              type="button"
              onClick={() => openSliceStudio()}
              className="rounded-xl border border-[var(--teal)]/60 bg-[var(--teal)]/10 px-3 py-2.5 text-left text-sm"
            >
              <span className="font-semibold text-[var(--teal)]">
                ✂ Gambar utuh → potong di sini
              </span>
              <span className="block text-xs text-[var(--dim)]">
                Satu gambar karakter utuh dipotong jadi kepala/badan/lengan/kaki
                di dalam aplikasi, lalu dibuatkan rig otomatis.
              </span>
            </button>
            <button
              type="button"
              onClick={() => partsInputRef.current?.click()}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-left text-sm"
            >
              <span className="font-semibold">Potongan gambar</span>
              <span className="block text-xs text-[var(--dim)]">
                Banyak PNG/JPG/WebP, tiap gambar jadi slot bagian tubuh.
              </span>
            </button>
            <button
              type="button"
              onClick={() => seqInputRef.current?.click()}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-left text-sm"
            >
              <span className="font-semibold">Urutan frame per frame</span>
              <span className="block text-xs text-[var(--dim)]">
                Banyak gambar sekaligus, urut nama file, jadi satu urutan exposure.
              </span>
            </button>
          </section>

          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <SectionTitle>Slot / Layer ({doc.slots.length})</SectionTitle>
              <span className="text-[11px] text-[var(--dim)]">atas = paling depan</span>
            </div>
            {doc.slots.length === 0 && (
              <p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs text-[var(--dim)]">
                Belum ada slot. Impor potongan gambar atau urutan frame untuk mulai.
              </p>
            )}
            {slotsByZDesc.map((slot) => {
              const isSelected = selection?.type === "slot" && selection.id === slot.id;
              const boneName = slot.boneId
                ? doc.bones.find((b) => b.id === slot.boneId)?.name
                : null;
              return (
                <div
                  key={slot.id}
                  className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--surface-2)]"
                      : "border-transparent bg-[var(--surface-2)]/60"
                  }`}
                >
                  <button
                    type="button"
                    aria-label={`Pilih slot ${slot.name}`}
                    onClick={() => {
                      setSelection({ type: "slot", id: slot.id });
                      setMobilePanel("inspector");
                      setDesktopPanel("inspector");
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-sm font-medium">{slot.name}</span>
                    <span className="block truncate text-[11px] text-[var(--dim)]">
                      {slot.attachment.kind === "sequence"
                        ? `Frame per frame · ${effectiveSequenceFrames(clip, slot)?.length ?? slot.attachment.frames.length} gambar`
                        : slot.sourceId
                          ? "Hasil potongan gambar utuh"
                          : "Potongan gambar"}
                      {boneName ? ` · bone ${boneName}` : " · berdiri sendiri"}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Naikkan urutan gambar ${slot.name}`}
                    title="Lebih ke depan"
                    onClick={() => moveSlotZ(slot, 1)}
                    className="flex min-h-9 min-w-8 items-center justify-center rounded-md text-[var(--dim)] hover:text-[var(--text)]"
                  >
                    <Icon d={ICONS.up} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Turunkan urutan gambar ${slot.name}`}
                    title="Lebih ke belakang"
                    onClick={() => moveSlotZ(slot, -1)}
                    className="flex min-h-9 min-w-8 items-center justify-center rounded-md text-[var(--dim)] hover:text-[var(--text)]"
                  >
                    <Icon d={ICONS.down} />
                  </button>
                  <button
                    type="button"
                    aria-label={`${slot.visible ? "Sembunyikan" : "Tampilkan"} slot ${slot.name}`}
                    onClick={() =>
                      updateDoc((draft) => {
                        const s = draft.slots.find((x) => x.id === slot.id);
                        if (s) s.visible = !s.visible;
                      })
                    }
                    className={`flex min-h-9 min-w-8 items-center justify-center rounded-md ${slot.visible ? "text-[var(--teal)]" : "text-[var(--dim)]"}`}
                  >
                    <Icon d={slot.visible ? ICONS.eye : ICONS.eyeOff} />
                  </button>
                  <button
                    type="button"
                    aria-label={`${slot.locked ? "Buka kunci" : "Kunci"} slot ${slot.name}`}
                    onClick={() =>
                      updateDoc((draft) => {
                        const s = draft.slots.find((x) => x.id === slot.id);
                        if (s) s.locked = !s.locked;
                      })
                    }
                    className={`flex min-h-9 min-w-8 items-center justify-center rounded-md ${slot.locked ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}
                  >
                    <Icon d={slot.locked ? ICONS.lock : ICONS.unlock} />
                  </button>
                </div>
              );
            })}
          </section>

          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <SectionTitle>Bone ({doc.bones.length})</SectionTitle>
              <ToolButton label="Tambah bone" onClick={addBone}>
                <Icon d={ICONS.plus} /> Bone
              </ToolButton>
            </div>
            {doc.bones.map((bone) => {
              const isSelected = selection?.type === "bone" && selection.id === bone.id;
              const keyCount =
                clip.tracks.find((t) => t.boneId === bone.id)?.keys.length ?? 0;
              return (
                <button
                  key={bone.id}
                  type="button"
                  aria-label={`Pilih bone ${bone.name}`}
                  onClick={() => {
                    setSelection({ type: "bone", id: bone.id });
                    setMobilePanel("inspector");
                    setDesktopPanel("inspector");
                  }}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left ${
                    isSelected
                      ? "border-[var(--teal)] bg-[var(--surface-2)]"
                      : "border-transparent bg-[var(--surface-2)]/60"
                  }`}
                  style={{ marginLeft: `${(depths.get(bone.id) ?? 0) * 14}px` }}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--teal)]" />
                  <span className="min-w-0 flex-1 truncate text-sm">{bone.name}</span>
                  {keyCount > 0 && (
                    <span className="text-[11px] text-[var(--accent)]">{keyCount} key</span>
                  )}
                </button>
              );
            })}
            <p className="text-[11px] leading-relaxed text-[var(--dim)]">
              Mode Rig mengubah rest pose. Mode Pose: drag bone di kanvas untuk
              membuat keyframe di frame aktif.
            </p>
          </section>
        </aside>

        {/* Stage */}
        <section
          className="relative order-1 flex min-h-[46dvh] w-full min-w-0 flex-col bg-[var(--stage)] lg:order-none lg:min-h-0 lg:w-auto"
          style={{ gridColumn: desktopPanel === "scene" ? 2 : 1, gridRow: 1 }}
          aria-label="Kanvas stage"
        >
          <div
            ref={stageWrapRef}
            className="flex flex-1 items-center justify-center overflow-hidden p-2"
          >
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`Stage animasi ${doc.width} kali ${doc.height}, frame ${frame} dari ${clip.duration}`}
              className={`${doc.background ? "" : "checkerboard"} touch-none rounded-sm shadow-[0_0_0_1px_var(--border)]`}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              onPointerCancel={onCanvasPointerUp}
            />
          </div>
          <div className="pointer-events-none absolute top-2 left-3 rounded-md bg-black/45 px-2 py-1 font-mono text-[11px] text-white/85">
            {doc.width}×{doc.height} · {doc.fps} FPS ·{" "}
            {doc.background ? "background solid" : "transparan"}
            {doc.facing === "kanan"
              ? ` · tampak samping menghadap ${doc.flipX ? "kiri" : "kanan"}`
              : doc.facing === "depan"
                ? " · menghadap depan"
                : ""}
          </div>
          {doc.slots.length === 0 && (
            <div className="absolute inset-x-3 bottom-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-3 text-sm lg:left-auto lg:max-w-sm">
              <p className="font-semibold">Mulai dari gambar</p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
                Punya satu gambar karakter utuh? Potong jadi bagian tubuh
                langsung di aplikasi, buat rig otomatis, lalu terapkan preset.
                Atau impor potongan/frame yang sudah siap.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <ToolButton label="Potong gambar karakter utuh di dalam aplikasi" onClick={() => openSliceStudio()}>
                  ✂ Potong gambar utuh
                </ToolButton>
                <ToolButton label="Impor potongan gambar" onClick={() => partsInputRef.current?.click()}>
                  Potongan gambar
                </ToolButton>
                <ToolButton label="Impor urutan frame" onClick={() => seqInputRef.current?.click()}>
                  Urutan frame
                </ToolButton>
              </div>
            </div>
          )}
        </section>

        {/* Inspector */}
        <aside
          ref={inspectorRef}
          className={`order-3 w-full min-w-0 flex-col gap-4 overflow-y-auto border-[var(--border)] bg-[var(--surface)] p-3 lg:order-none lg:h-full lg:min-h-0 lg:w-auto lg:border-l ${
            mobilePanel === "inspector" ? "flex" : "hidden"
          } ${desktopPanel === "inspector" ? "lg:flex" : "lg:hidden"}`}
          style={{ gridColumn: 2, gridRow: 1 }}
          aria-label="Inspector"
        >
          {selectedSlot && (
            <SlotInspector
              doc={doc}
              slot={selectedSlot}
              frame={frame}
              thumb={assetThumb}
              beginGesture={beginGesture}
              endGesture={endGesture}
              updateDoc={updateDoc}
              onDelete={() => deleteSlot(selectedSlot)}
              onAppendFrames={() => appendSeqInputRef.current?.click()}
              onSelectBone={(id) => setSelection({ type: "bone", id })}
              onOpenSlice={(tab) =>
                openSliceStudio(selectedSlot.sourceId ?? null, selectedSlot.id, tab)
              }
              showNotice={showNotice}
            />
          )}
          {selectedBone && (
            <BoneInspector
              doc={doc}
              clip={clip}
              bone={selectedBone}
              frame={frame}
              mode={mode}
              setMode={setMode}
              beginGesture={beginGesture}
              endGesture={endGesture}
              updateDoc={updateDoc}
              ensureKey={ensureKey}
              keyAtFrame={keyAtFrame(selectedBone.id, frame)}
              onDelete={() => deleteBone(selectedBone)}
              onResetPose={resetPoseAtFrame}
              onSelectSlot={(id) => setSelection({ type: "slot", id })}
            />
          )}
          {!selectedSlot && !selectedBone && (
            <ProjectInspector
              key={activeId ?? doc.name}
              doc={doc}
              clip={clip}
              frame={frame}
              setFrame={setFrame}
              onPlayClip={() => {
                framePosRef.current = 0;
                setFrameState(0);
                setPlaying(true);
              }}
              beginGesture={beginGesture}
              endGesture={endGesture}
              updateDoc={updateDoc}
              showNotice={showNotice}
            />
          )}
          <p className="border-t border-[var(--border)] pt-3 text-[11px] leading-relaxed text-[var(--dim)]">
            Potong gambar utuh di dalam aplikasi (tombol ✂ Potong gambar)
            — crop kotak, polygon mask, patch/rapikan tepi, rig otomatis
            depan dan samping, pergantian gambar terjadwal (tangan
            terbuka/kepalan), Balik arah kanan-kiri. Berikutnya: IK, mesh,
            scene multi-karakter + kamera + audio, arsip .animproj,
            GIF/WebM. Ini studio 2D, bukan 3D.
          </p>
        </aside>

        {/* Timeline */}
        <section
          className="order-2 w-full min-w-0 border-t border-[var(--border)] bg-[var(--surface)] shadow-[0_-8px_24px_rgb(0_0_0/0.1)] lg:max-h-[38dvh] lg:w-auto lg:overflow-y-auto"
          style={{ gridColumn: "1 / -1", gridRow: 2 }}
          aria-label="Timeline"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-[0.16em] text-[var(--dim)] uppercase">Timeline animasi</p>
              <p className="text-xs text-[var(--dim)]">Keyframe, exposure, dan beat</p>
            </div>
            <label className="flex min-w-48 flex-1 items-center gap-2 text-xs font-medium text-[var(--dim)] sm:flex-none">
              Clip aktif
              <select
                aria-label="Pilih clip animasi"
                value={clip.id}
                onChange={(e) => {
                  const id = e.target.value;
                  updateDoc((draft) => {
                    draft.activeClipId = id;
                  }, false);
                  framePosRef.current = 0;
                  setFrameState(0);
                  setPlaying(true);
                }}
                className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold text-[var(--text)] sm:w-64"
              >
                {doc.clips.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.duration} frame · {c.loop ? "loop" : "sekali jalan"}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={playing ? "Jeda" : "Putar"}
                onClick={() => setPlaying((p) => !p)}
                className="min-h-9 rounded-lg bg-[var(--accent)] px-4 text-sm font-bold text-[var(--on-accent)]"
              >
                {playing ? "❚❚ Jeda" : "▶ Putar"}
              </button>
              <span className="min-w-24 font-mono text-xs text-[var(--dim)]" aria-label={`Frame ${frame} dari ${clip.duration}`}>
                {String(frame).padStart(2, "0")} / {clip.duration - 1} · {(frame / doc.fps).toFixed(2)} dtk · {doc.fps} FPS
              </span>
            </div>
            <button
              type="button"
              aria-expanded={timelineExpanded}
              aria-label={timelineExpanded ? "Ciutkan timeline" : "Buka timeline"}
              onClick={() => setTimelineExpanded((expanded) => !expanded)}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--dim)] hover:text-[var(--text)]"
            >
              {timelineExpanded ? "Ciutkan ↑" : "Buka timeline ↓"}
            </button>
          </div>
          {timelineExpanded && <>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)]/70 px-3 py-2">
            <ToolButton label="Ke frame awal (stop)" onClick={() => { setPlaying(false); setFrame(0); }}>
              Awal
            </ToolButton>
            <ToolButton label="Frame sebelumnya" onClick={() => { setPlaying(false); setFrame(frame - 1); }}>
              ← Frame
            </ToolButton>
            <ToolButton label="Frame berikutnya" onClick={() => { setPlaying(false); setFrame(frame + 1); }}>
              Frame →
            </ToolButton>
            <ToolButton
              label="Loop playback"
              active={loopPlayback}
              onClick={() => setLoopPlayback((v) => !v)}
            >
              Loop
            </ToolButton>
            <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              Durasi clip
              <input
                aria-label="Durasi clip dalam frame"
                type="number"
                min={1}
                max={960}
                value={clip.duration}
                onFocus={beginGesture}
                onBlur={endGesture}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(960, Number(e.target.value) || 1));
                  updateDoc((draft) => {
                    activeClip(draft).duration = v;
                  }, false);
                }}
                className="w-20 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]"
              />
              frame
            </label>
            <div className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
            <ToolButton label="Onion skin" active={onionOn} onClick={() => setOnionOn((v) => !v)}>
              Onion skin
            </ToolButton>
            <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              Opacity
              <input
                aria-label="Opacity onion skin"
                type="range"
                min={0.05}
                max={0.8}
                step={0.05}
                value={onionOpacity}
                disabled={!onionOn}
                onChange={(e) => setOnionOpacity(Number(e.target.value))}
                className="w-24 accent-[var(--accent)]"
              />
            </label>
            <div className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" />
            <ToolButton
              label="Tambah penanda beat di frame aktif"
              onClick={() => {
                if (markerAtFrame) {
                  showNotice(`Sudah ada penanda di frame ${frame}.`);
                  return;
                }
                updateDoc((draft) => {
                  activeClip(draft).markers.push({
                    id: uid("mark"),
                    frame,
                    label: `Beat ${frame}`,
                  });
                  activeClip(draft).markers.sort((a, b) => a.frame - b.frame);
                });
              }}
            >
              + Penanda beat
            </ToolButton>
            <ToolButton
              label="Hapus penanda beat di frame aktif"
              disabled={!markerAtFrame}
              onClick={() =>
                updateDoc((draft) => {
                  const c = activeClip(draft);
                  c.markers = c.markers.filter((m) => m.frame !== frame);
                })
              }
            >
              Hapus penanda
            </ToolButton>
            {selectedBone && (
              <>
                <ToolButton
                  label={`Tambah keyframe ${selectedBone.name} di frame ${frame}`}
                  onClick={() => {
                    updateDoc((draft) => {
                      ensureKey(draft, selectedBone.id, frame);
                    });
                    setMode("pose");
                  }}
                >
                  ◆ Keyframe
                </ToolButton>
                <ToolButton
                  label={`Hapus keyframe ${selectedBone.name} di frame ${frame}`}
                  disabled={!keyAtFrame(selectedBone.id, frame)}
                  onClick={() =>
                    updateDoc((draft) => {
                      const track = activeClip(draft).tracks.find(
                        (t) => t.boneId === selectedBone.id,
                      );
                      if (track) track.keys = track.keys.filter((k) => k.frame !== frame);
                    })
                  }
                >
                  Hapus key
                </ToolButton>
              </>
            )}
          </div>
          <div className="max-w-full overflow-x-auto pb-2">
            <div
              className="relative min-w-max px-3"
              style={{ width: `${128 + clip.duration * PX_PER_FRAME + 24}px` }}
            >
              {/* Playhead */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-[var(--accent)]"
                style={{ left: `${12 + 128 + frame * PX_PER_FRAME + PX_PER_FRAME / 2}px` }}
                aria-hidden="true"
              />
              {/* Ruler */}
              <div className="flex">
                <div className="sticky left-0 z-20 w-32 shrink-0 bg-[var(--surface)] pr-2 text-right text-[11px] text-[var(--dim)]">
                  frame →
                </div>
                <div
                  role="slider"
                  aria-label="Scrub playhead"
                  aria-valuemin={0}
                  aria-valuemax={clip.duration - 1}
                  aria-valuenow={frame}
                  tabIndex={0}
                  className="relative h-7 shrink-0 cursor-pointer touch-none rounded bg-[var(--surface-2)]"
                  style={{ width: `${clip.duration * PX_PER_FRAME}px` }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setPlaying(false);
                    const rect = e.currentTarget.getBoundingClientRect();
                    setFrame(Math.floor((e.clientX - rect.left) / PX_PER_FRAME));
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons !== 1) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setFrame(Math.floor((e.clientX - rect.left) / PX_PER_FRAME));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") setFrame(frame + 1);
                    if (e.key === "ArrowLeft") setFrame(frame - 1);
                  }}
                >
                  {Array.from({ length: clip.duration }, (_, i) => (
                    <span
                      key={i}
                      className="absolute top-0 bottom-0 border-l border-[var(--border)]/60"
                      style={{ left: `${i * PX_PER_FRAME}px` }}
                    >
                      {i % 6 === 0 && (
                        <span className="absolute top-1 left-1 font-mono text-[10px] text-[var(--dim)]">
                          {i}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              {/* Markers row */}
              <TimelineRow label="Penanda beat">
                <div
                  className="relative h-6"
                  style={{ width: `${clip.duration * PX_PER_FRAME}px` }}
                >
                  {clip.markers.map((marker) => (
                    <button
                      key={marker.id}
                      type="button"
                      aria-label={`Penanda ${marker.label} di frame ${marker.frame}`}
                      title={`${marker.label} · frame ${marker.frame}`}
                      onClick={() => { setPlaying(false); setFrame(marker.frame); }}
                      className="absolute top-0.5 h-5 -translate-x-1/2 rounded bg-[var(--coral)] px-1 text-[10px] font-bold text-[#2a0a10]"
                      style={{ left: `${marker.frame * PX_PER_FRAME + PX_PER_FRAME / 2}px` }}
                    >
                      ⚑{marker.frame}
                    </button>
                  ))}
                </div>
              </TimelineRow>

              {/* Bone keyframe tracks */}
              {boneTracks.map((bone) => {
                const track = clip.tracks.find((t) => t.boneId === bone.id);
                return (
                  <TimelineRow key={bone.id} label={bone.name} accent>
                    <div
                      className="relative h-6 rounded bg-[var(--surface-2)]/70"
                      style={{ width: `${clip.duration * PX_PER_FRAME}px` }}
                    >
                      {(track?.keys ?? []).map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          aria-label={`Keyframe ${bone.name} frame ${k.frame}`}
                          title={`${bone.name} · frame ${k.frame} · rotasi ${Math.round(k.rotation)}° · ${k.interp}`}
                          onClick={() => {
                            setPlaying(false);
                            setFrame(k.frame);
                            setSelection({ type: "bone", id: bone.id });
                            setMobilePanel("inspector");
                            setDesktopPanel("inspector");
                            setMode("pose");
                          }}
                          className={`absolute top-1/2 h-3.5 min-h-0 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border ${
                            k.frame === frame
                              ? "border-white bg-[var(--accent)]"
                              : "border-[#7a5a10] bg-[var(--accent)]/80"
                          }`}
                          style={{ left: `${k.frame * PX_PER_FRAME + PX_PER_FRAME / 2}px` }}
                        />
                      ))}
                    </div>
                  </TimelineRow>
                );
              })}

              {/* Frame-sequence exposure tracks */}
              {sequenceSlots.map((slot) => {
                if (slot.attachment.kind !== "sequence") return null;
                const frames = effectiveSequenceFrames(clip, slot) ?? slot.attachment.frames;
                const total = frames.reduce((s, f) => s + Math.max(1, f.duration), 0);
                const blocks: {
                  start: number;
                  duration: number;
                  index: number;
                  repeat: boolean;
                }[] = [];
                let cycleStart = 0;
                let cycle = 0;
                while (cycleStart < clip.duration && total > 0) {
                  let cursor = cycleStart;
                  frames.forEach((f, index) => {
                    if (cursor < clip.duration) {
                      blocks.push({
                        start: cursor,
                        duration: Math.min(Math.max(1, f.duration), clip.duration - cursor),
                        index,
                        repeat: cycle > 0,
                      });
                    }
                    cursor += Math.max(1, f.duration);
                  });
                  if (!slot.attachment.loop) break;
                  cycleStart += total;
                  cycle += 1;
                }
                return (
                  <TimelineRow key={slot.id} label={slot.name}>
                    <div
                      className="relative h-6"
                      style={{ width: `${clip.duration * PX_PER_FRAME}px` }}
                    >
                      {blocks.map((block, i) => (
                        <button
                          key={`${block.start}-${i}`}
                          type="button"
                          aria-label={`Exposure ${slot.name} gambar ${block.index + 1} mulai frame ${block.start}`}
                          title={`${slot.name} · gambar ${block.index + 1} · frame ${block.start} · ${block.duration} frame`}
                          onClick={() => {
                            setPlaying(false);
                            setFrame(block.start);
                            setSelection({ type: "slot", id: slot.id });
                            setMobilePanel("inspector");
                            setDesktopPanel("inspector");
                          }}
                          className={`absolute top-0.5 h-5 overflow-hidden rounded border text-[10px] font-semibold ${
                            block.repeat
                              ? "border-[var(--teal)]/40 bg-[var(--teal)]/15 text-[var(--teal)]/80"
                              : "border-[var(--teal)] bg-[var(--teal)]/30 text-[#c9fff6]"
                          }`}
                          style={{
                            left: `${block.start * PX_PER_FRAME + 1}px`,
                            width: `${block.duration * PX_PER_FRAME - 2}px`,
                          }}
                        >
                          {block.index + 1}
                        </button>
                      ))}
                    </div>
                  </TimelineRow>
                );
              })}
              {boneTracks.length === 0 && sequenceSlots.length === 0 && (
                <p className="py-2 pl-36 text-xs text-[var(--dim)]">
                  Belum ada track. Pilih bone lalu tambah keyframe, atau impor
                  urutan frame per frame.
                </p>
              )}
            </div>
          </div>
          </>}
        </section>
      </main>

      {sliceStudio && (
        <SliceStudio
          key={sliceStudio.nonce}
          doc={doc}
          assetUrls={assetUrls}
          initialSourceId={sliceStudio.sourceId}
          initialPartId={sliceStudio.partId}
          initialTab={sliceStudio.tab}
          onClose={(play) => {
            setSliceStudio(null);
            if (play) setPlaying(true);
          }}
          updateDoc={updateDoc}
          beginGesture={beginGesture}
          endGesture={endGesture}
          uploadAsset={uploadAssetBytes}
          showNotice={showNotice}
          onDeletePart={deleteSlot}
          undo={undo}
          redo={redo}
        />
      )}

      {notice && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-lg rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 pb-safe text-sm shadow-2xl"
        >
          {notice}
        </div>
      )}

      {confirm && (
        <Modal
          title={confirm.title}
          onClose={() => {
            confirm.onCancel?.();
            setConfirm(null);
          }}
        >
          <p className="text-sm leading-relaxed text-[var(--dim)]">{confirm.body}</p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              className="flex-1 rounded-xl bg-[var(--coral)] px-4 py-2.5 font-bold text-[#2a0a10]"
              onClick={() => {
                confirm.action();
                setConfirm(null);
              }}
            >
              {confirm.label}
            </button>
            <button
              type="button"
              className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2.5 font-semibold"
              onClick={() => {
                confirm.onCancel?.();
                setConfirm(null);
              }}
            >
              Batal
            </button>
          </div>
        </Modal>
      )}

      {showNewProject && (
        <NewProjectModal
          onClose={() => setShowNewProject(false)}
          onCreate={(projectDoc) => {
            setShowNewProject(false);
            void createAndOpen(projectDoc).catch((error: unknown) =>
              showNotice(
                `Gagal membuat proyek: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
              ),
            );
          }}
        />
      )}

      {showHelp && (
        <Modal title="Cara pakai Pivora" onClose={() => setShowHelp(false)}>
          <div className="flex flex-col gap-3 text-sm leading-relaxed text-[var(--dim)]">
            <p>
              <strong className="text-[var(--text)]">Dua jalur, satu timeline.</strong>{" "}
              Potongan gambar dipasang ke bone dan digerakkan keyframe; urutan
              frame per frame dimainkan sebagai exposure. Keduanya bisa
              dicampur dalam satu clip — seperti wajah contoh yang menempel di
              bone kepala.
            </p>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <p className="mb-2">Saat diputar, pose tulang di preview dihitung di antara frame proyek agar geraknya lebih halus; exposure gambar dan hasil export tetap mengikuti FPS proyek. Keyframe baru dan preset baru memakai Smooth, sedangkan pilihan interpolasi yang sudah tersimpan tetap dipertahankan.</p>
              <strong className="text-[var(--text)]">Panduan keyframe agar gerak lebih natural</strong>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                <li>Mulai dengan pose kunci yang jelas: kontak, turun, passing, naik untuk berjalan; antisipasi, aksi, lalu recovery untuk gerak sekali jalan.</li>
                <li>Atur timing dulu: beri waktu singkat pada kontak/aksi dan lebih banyak waktu pada gerak ayun atau recovery. Jarak frame yang berbeda membentuk akselerasi dan deselerasi.</li>
                <li>Pakai interpolasi <strong className="text-[var(--text)]">Smooth</strong> untuk lintasan berulang dan pose yang harus mengalir. Pakai <strong className="text-[var(--text)]">Ease in-out</strong> bila karakter memang berhenti di pose itu, <strong className="text-[var(--text)]">Linear</strong> untuk laju konstan, dan <strong className="text-[var(--text)]">Step</strong> untuk pergantian mendadak.</li>
                <li>Tambahkan overlap: pinggul memimpin, dada dan kepala menyusul; tangan/kaki bergerak berlawanan saat berjalan. Jaga telapak kaki tetap di tempat saat fase kontak agar tidak meluncur.</li>
                <li>Uji loop di batas awal/akhir. Pastikan pose menyambung, pivot berada di sendi, bagian gambar sedikit tumpang tindih, dan siluet tetap terbaca saat bergerak.</li>
              </ol>
            </div>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Impor potongan gambar (bagian tubuh) dan/atau urutan frame.</li>
              <li>Pilih slot, atur pivot dengan alat Pivot (drag titik kuning) atau angka persen di inspector.</li>
              <li>Buat bone, atur hierarki induknya, lalu pasang slot ke bone lewat inspector slot.</li>
              <li>Mode Rig mengubah rest pose. Mode Pose: drag bone di kanvas untuk membuat keyframe di frame aktif; alat Putar untuk rotasi.</li>
              <li>Atur exposure tiap gambar urutan: on 1s (1 frame), on 2s (2 frame), atau hold. Onion skin membantu melihat frame sebelum/sesudah.</li>
              <li>Tambah penanda beat untuk sinkronisasi suara nanti.</li>
              <li>Export PNG sequence transparan atau spritesheet + JSON. Preview gerak tulang di antara frame saat diputar; exposure gambar dan frame hasil export tetap mengikuti FPS proyek.</li>
            </ol>
            <p>
              Proyek tersimpan otomatis di browser ini (IndexedDB,
              local-first) dan bertahan setelah refresh. Pintasan: Spasi putar/jeda, ←/→ ganti frame,
              Ctrl+Z undo, Ctrl+Shift+Z redo.
            </p>
            <p>
              <strong className="text-[var(--text)]">Menghadap kanan/kiri (tampak samping).</strong>{" "}
              Proyek "Karakter Contoh — Tampak Samping" adalah karakter
              profil menghadap kanan dengan sendi lengkap: bahu-siku-
              pergelangan tangan dan pinggul-lutut-pergelangan kaki, sisi
              dekat di depan dan sisi jauh lebih gelap di belakang. Tombol{" "}
              <strong className="text-[var(--text)]">⇄ Balik arah</strong> di
              toolbar membuatnya menghadap kiri (dan kembali) tanpa
              mengubah rig/keyframe; preview dan export sama-sama terbalik.
              Ini tetap animasi 2D cut-out — bukan 3D. Karakter 3D sungguhan
              butuh aplikasi/model 3D terpisah; di Pivora pose samping
              digambar sebagai aset profil 2D.
            </p>
            <p>
              <strong className="text-[var(--text)]">Berjalan & berlari.</strong>{" "}
              Di contoh samping, Berjalan memakai fase kontak → turun →
              passing → naik untuk kedua sisi: tumit menyentuh dulu, kaki
              menapak bergerak mundur relatif badan, lutut menekuk saat
              melayang, lengan berayun berlawanan kaki sisi yang sama.
              Berlari punya fase melayang (kedua kaki lepas tanah), badan
              condong ke depan, lutut terangkat, tumit menendang belakang,
              dan lengan menekuk memompa. Keduanya cycle di tempat (badan
              tidak berpindah; untuk video, gerakkan background-nya).
              Kualitasnya dibatasi rig FK tanpa IK, jadi kontak kaki
              dijaga lewat keyframe, bukan dihitung otomatis.
            </p>
            <p>
              <strong className="text-[var(--text)]">Tangan berjari.</strong>{" "}
              Tangan contoh sekarang punya telapak, empat jari, dan ibu
              jari, dengan dua varian: terbuka dan kepalan. Pergantiannya
              terjadwal per beat di dalam clip (kepalan saat memukul dan
              berlari, terbuka saat melambai/berjalan) dan bisa kamu edit
              di inspector slot tangan, bagian "Pergantian gambar
              terjadwal".
            </p>
            <p>
              <strong className="text-[var(--text)]">Clip preset Depan &amp; Samping.</strong>{" "}
              Kedua karakter contoh punya enam clip siap pakai — Diam,
              Melambai, Berjalan, Berlari, Memukul, Melompat — pilih lewat
              tab clip di atas timeline; export mengikuti clip aktif.
              Perpustakaan preset juga bisa dibuka dari proyek mana pun
              lewat tombol <strong className="text-[var(--text)]">Proyek &amp; preset</strong>:
              preset Depan memakai Lengan/Kaki kanan-kiri, preset Samping
              memakai Paha/Betis/Kaki dan Lengan dekat-jauh. Bila rig
              belum punya bone itu (mis. preset Samping diterapkan ke
              contoh depan yang kakinya satu bone), panel menyebut bone
              persis yang kurang dan menawarkan tombol{" "}
              <strong className="text-[var(--text)]">Lengkapi rig samping &amp; terapkan</strong>:
              kaki lama dipetakan menjadi paha, betis/kaki dan
              pergelangan ditambah, lalu preset langsung jalan tanpa
              menghapus aset, slot, atau clip lama. Gambar depan tetap
              tampak depan — untuk profil sungguhan pakai contoh samping
              atau potong karakter profil dengan peran dekat/jauh.
            </p>
            <p>
              <strong className="text-[var(--text)]">Sudah mengubah karakter contoh dan ingin seperti semula?</strong>{" "}
              Klik tombol <strong className="text-[var(--text)]">Reset contoh</strong> di
              toolbar atas, lalu konfirmasi. Contoh yang sedang dibuka
              (depan atau samping) dipulihkan persis seperti awal; dari
              proyek lain, kedua contoh dipulihkan. Proyek buatanmu sendiri
              tidak terpengaruh. Berbeda dari{" "}
              <strong className="text-[var(--text)]">Reset pose frame ini</strong> di
              inspector bone, yang hanya mengembalikan pose satu frame ke
              rest pose.
            </p>
            <p>
              <strong className="text-[var(--text)]">Potong gambar di dalam aplikasi (MVP-1).</strong>{" "}
              Klik tombol <strong className="text-[var(--text)]">✂ Potong gambar</strong> di
              toolbar: impor satu gambar karakter utuh, potong per bagian
              dengan crop kotak atau seleksi polygon/lasso (hasilnya mask
              transparan mengikuti bentuk), beri peran Kepala/Badan/Lengan/
              Kaki/Wajah — atau peran samping Paha/Betis/Kaki-sepatu dan
              Lengan/Tangan dekat-jauh untuk karakter profil — lalu klik
              "Buat rig dari bagian": hierarki bone standar (termasuk lutut
              dan pergelangan) dibuat dari posisi bagian dan clip preset
              langsung bisa diterapkan. Ada karakter utuh contoh depan dan
              samping untuk latihan memotong. Bagian hasil potongan muncul persis di posisi
              asalnya, jadi bersama-sama mereka menyusun kembali gambar utuh.
              Gambar sumber asli tidak pernah diubah. Lubang bekas potongan
              pada bagian di bawahnya ditutup manual lewat tab "Perbaiki /
              patch": ambil warna dari gambar, cat area lubangnya, rapikan
              tepi dengan penghapus — ini pengecatan manual, bukan
              rekonstruksi otomatis. Ada juga karakter utuh contoh untuk
              latihan memotong tanpa impor file.
            </p>
            <p>
              Belum tersedia: segmentasi AI/auto-rigging, penghapus background
              otomatis, mesh, IK, scene multi-karakter/kamera/audio, dan
              GIF/WebM. Untuk video utuh, export PNG transparan lalu komposit
              dengan background, suara, dan subtitle di tahap berikutnya.
            </p>
          </div>
        </Modal>
      )}

      {showExport && (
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
            <div className="grid grid-cols-3 gap-2">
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
            </div>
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
            <p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
              GIF/WebM belum tersedia. Rekaman real-time sengaja tidak
              dipakai karena hasilnya bisa beda dari preview; encoder
              per-frame deterministik menyusul. Untuk sekarang pakai PNG
              sequence transparan.
            </p>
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
      )}
    </div>
  );
}

function TimelineRow({
  label,
  accent,
  children,
}: {
  label: string;
  accent?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="mt-1 flex items-center">
      <div
        className={`sticky left-0 z-20 w-32 shrink-0 truncate bg-[var(--surface)] pr-2 text-right text-[11px] ${
          accent ? "text-[var(--accent)]" : "text-[var(--teal)]"
        }`}
        title={label}
      >
        {label}
      </div>
      {children}
    </div>
  );
}

type UpdateDoc = (mutate: (draft: ProjectDoc) => void, record?: boolean) => void;

function SlotInspector({
  doc,
  slot,
  frame,
  thumb,
  beginGesture,
  endGesture,
  updateDoc,
  onDelete,
  onAppendFrames,
  onSelectBone,
  onOpenSlice,
  showNotice,
}: {
  doc: ProjectDoc;
  slot: Slot;
  frame: number;
  thumb: (asset: Asset) => string | null;
  beginGesture: () => void;
  endGesture: () => void;
  updateDoc: UpdateDoc;
  onDelete: () => void;
  onAppendFrames: () => void;
  onSelectBone: (id: string) => void;
  onOpenSlice: (tab: "potong" | "perbaiki") => void;
  showNotice: (text: string) => void;
}) {
  const clip = activeClip(doc);
  const patch = (values: Partial<Slot>, record = false) =>
    updateDoc((draft) => {
      const s = draft.slots.find((x) => x.id === slot.id);
      if (s) Object.assign(s, values);
    }, record);

  const currentAsset =
    slot.attachment.kind === "sprite"
      ? doc.assets.find((a) => a.id === effectiveSpriteAssetId(clip, slot, frame))
      : (() => {
          const frames = effectiveSequenceFrames(clip, slot) ?? [];
          const hit = sequenceAt(frames, frame, true);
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
    const world = slotWorld(slot, bonePoses);
    const boneRotation = slot.boneId ? (bonePoses.get(slot.boneId)?.rotation ?? 0) : 0;
    const deltaImg = {
      x: (pivotX - slot.pivotX) * currentAsset.width * slot.scaleX,
      y: (pivotY - slot.pivotY) * currentAsset.height * slot.scaleY,
    };
    const deltaWorld = rotatePoint(deltaImg.x, deltaImg.y, world.rotation);
    const deltaLocal = rotatePoint(deltaWorld.x, deltaWorld.y, -boneRotation);
    patch(
      { pivotX, pivotY, x: slot.x + deltaLocal.x, y: slot.y + deltaLocal.y },
      false,
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <SectionTitle>
        Inspector slot — {slot.attachment.kind === "sequence" ? "frame per frame" : "potongan gambar"}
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

      <div className="grid grid-cols-3 gap-2">
        <NumField label="Posisi X" value={slot.x} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patch({ x: v })} />
        <NumField label="Posisi Y" value={slot.y} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patch({ y: v })} />
        <NumField label="Rotasi (°)" value={slot.rotation} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patch({ rotation: v })} />
        <NumField label="Skala X" value={slot.scaleX} step={0.05} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patch({ scaleX: v })} />
        <NumField label="Skala Y" value={slot.scaleY} step={0.05} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patch({ scaleY: v })} />
        <NumField label="Opacity %" value={slot.opacity * 100} min={0} max={100} onBegin={beginGesture} onEnd={endGesture} onChange={(v) => patch({ opacity: Math.max(0, Math.min(1, v / 100)) })} />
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

      {slot.attachment.kind === "sprite" && (
        <div className="rounded-xl bg-[var(--surface-2)] p-3 text-xs text-[var(--dim)]">
          <p>
            Gambar: <span className="text-[var(--text)]">{currentAsset?.name ?? "—"}</span>
            {currentAsset ? ` · ${currentAsset.width}×${currentAsset.height}px` : ""}
          </p>
          <button
            type="button"
            className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--text)]"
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
          </button>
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
        />
      )}
    </div>
  );
}


/**
 * Timed attachment swaps for a sprite slot in the active clip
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
  const chosen = assetId || doc.assets[0]?.id || "";
  return (
    <div className="mt-3 border-t border-[var(--border)] pt-3">
      <p className="font-bold text-[var(--text)]">
        Pergantian gambar terjadwal (clip "{clip.name}")
      </p>
      <p className="mt-0.5 leading-relaxed">
        Ganti gambar slot ini mulai frame tertentu — misalnya tangan
        terbuka jadi kepalan di beat hantaman. Bone, pivot, dan posisi
        tidak berubah.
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
    </div>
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
}) {
  if (slot.attachment.kind !== "sequence") return null;
  const attachment = slot.attachment;
  const hasOverride = Boolean(clip.sequenceOverrides?.[slot.id]);
  const frames = effectiveSequenceFrames(clip, slot) ?? attachment.frames;
  const hit = sequenceAt(frames, frame, attachment.loop);
  const total = frames.reduce((s, f) => s + Math.max(1, f.duration), 0);

  const mutateFrames = (
    mutate: (frames: { id: string; assetId: string; duration: number }[]) => void,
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
                onClick={() =>
                  mutateFrames((frames) => {
                    frames.splice(index + 1, 0, { ...seqFrame, id: uid("frm") });
                  })
                }
                className="rounded p-1 text-[var(--dim)]"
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

function BoneInspector({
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
  onResetPose,
  onSelectSlot,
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
  onResetPose: () => void;
  onSelectSlot: (id: string) => void;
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
          onChange={(e) => {
            const parentId = e.target.value || null;
            updateDoc((draft) => {
              const b = draft.bones.find((x) => x.id === bone.id);
              if (b) b.parentId = parentId;
            });
          }}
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
        {trackKeys.length > 0 && (
          <p className="mt-2 text-[11px] text-[var(--dim)]">
            Keyframe bone ini: {trackKeys.map((k) => k.frame).sort((a, b) => a - b).join(", ")}
          </p>
        )}
      </div>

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

function ProjectInspector({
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

function NewProjectModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (doc: ProjectDoc) => void;
}) {
  const [name, setName] = useState("Proyek Animasi Baru");
  const [template, setTemplate] = useState<"contoh" | "samping" | "kosong">("samping");
  const [preset, setPreset] = useState("1024x1024");
  const [fps, setFps] = useState(24);
  const [background, setBackground] = useState<"transparent" | "solid">("transparent");
  const [error, setError] = useState("");

  const submit = () => {
    if (!name.trim()) {
      setError("Nama proyek tidak boleh kosong.");
      return;
    }
    const found = CANVAS_PRESETS.find((p) => `${p.width}x${p.height}` === preset);
    const width = found?.width ?? 1024;
    const height = found?.height ?? 1024;
    const doc =
      template === "contoh"
        ? sampleDoc(width, height, fps, name.trim())
        : template === "samping"
          ? sideSampleDoc(width, height, fps, name.trim())
          : blankDoc(width, height, fps, name.trim());
    doc.background = background === "solid" ? "#20242c" : null;
    onCreate(doc);
  };

  return (
    <Modal title="Proyek baru" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
          <span>Nama proyek</span>
          <input
            aria-label="Nama proyek baru"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm text-[var(--text)]"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-[var(--coral)]">
            {error}
          </p>
        )}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs text-[var(--dim)]">Mulai dari</legend>
          {(
            [
              ["samping", "Karakter contoh tampak samping", "Profil menghadap kanan (Balik arah untuk kiri), sendi lengkap bahu-siku-pergelangan dan pinggul-lutut-pergelangan kaki, tangan berjari terbuka/kepalan, gait Berjalan/Berlari tampak samping, plus Diam/Melambai/Memukul/Melompat."],
              ["contoh", "Karakter contoh menghadap depan", "Badan potongan gambar ter-rig bone + wajah frame per frame + tangan berjari, dengan clip preset Diam, Melambai, Berjalan, Berlari, Memukul, dan Melompat."],
              ["kosong", "Kanvas kosong", "Satu bone root; potong gambar karakter utuh di dalam aplikasi, atau impor potongan/frame yang sudah siap."],
            ] as const
          ).map(([value, label, desc]) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${
                template === value
                  ? "border-[var(--accent)] bg-[var(--surface-2)]"
                  : "border-[var(--border)] bg-[var(--surface-2)]/50"
              }`}
            >
              <input
                type="radio"
                name="template-proyek"
                value={value}
                checked={template === value}
                onChange={() => setTemplate(value)}
                className="mt-1 h-4 w-4 accent-[var(--accent)]"
              />
              <span>
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block text-xs text-[var(--dim)]">{desc}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Kanvas</span>
            <select
              aria-label="Preset kanvas proyek baru"
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2.5 text-sm text-[var(--text)]"
            >
              {CANVAS_PRESETS.map((p) => (
                <option key={p.label} value={`${p.width}x${p.height}`}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>FPS</span>
            <select
              aria-label="FPS proyek baru"
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2.5 text-sm text-[var(--text)]"
            >
              <option value={24}>24 FPS</option>
              <option value={30}>30 FPS</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
            <span>Background</span>
            <select
              aria-label="Background proyek baru"
              value={background}
              onChange={(e) => setBackground(e.target.value as "transparent" | "solid")}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2.5 text-sm text-[var(--text)]"
            >
              <option value="transparent">Transparan</option>
              <option value="solid">Solid</option>
            </select>
          </label>
        </div>
        <button
          type="button"
          onClick={submit}
          className="rounded-xl bg-[var(--accent)] px-4 py-3 font-bold text-[var(--on-accent)]"
        >
          Buat proyek
        </button>
      </div>
    </Modal>
  );
}
