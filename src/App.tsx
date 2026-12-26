import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "./platform";
import { api } from "./api";
import { CANVAS_PRESETS, activeClip, blankDoc, cloneDoc, uid, type Asset, type Bone, type Clip, type ProjectDoc, type Slot } from "./model";
import { effectiveSequenceFrames, slotTransformAt } from "./animationEvaluator";
import type { ImageSource } from "./canvasRenderer";
import { ensurePresetClips, refreshSampleArtwork, refreshSampleAssets, refreshSampleGaits, sampleDoc, sideSampleDoc } from "./sampleProjects";
import { makeProceduralCanvas } from "./sampleArtwork";
import { isFantasyArtwork, makeFantasyCanvas } from "./fantasyArtwork";
import { AssetPromptDialog } from "./AssetPromptDialog";
import { SliceStudio } from "./SliceStudio";
import { decodeImageBlob } from "./imageLimits";
import { deleteBonePreservingMotion, reparentBonePreservingMotion } from "./riggingOperations";
import { parseProjectDoc } from "./projectValidation";
import { blobKeysInSerializedDoc, pruneUnusedGeneratedCels, recordHistorySnapshot, retainedBlobKeys } from "./assetHistory";
import { createProjectSwitchController, type ProjectSwitchController } from "./projectSwitch";
import { Icon, ICONS, Modal, SectionTitle, ToolButton } from "./editorControls";
import type { Mode, Selection, Tool } from "./editorTypes";
import { ensureKey, ensureSlotTransformKey, keyAtFrame, slotKeyAtFrame } from "./editorKeyframes";
import { StageEditor } from "./StageEditor";
import { TimelineEditor } from "./TimelineEditor";
import { BoneInspector, ProjectInspector, SlotInspector } from "./EditorInspectors";
import { useCelEditing } from "./useCelEditing";
import type { MeshEditSettings } from "./MeshInspector";
import { useExportManager } from "./useExportManager";
import { SceneCameraControls } from "./SceneCameraControls";
import { SceneCastControls } from "./SceneCastControls";
import { AudioTimeline } from "./audioTimeline";

type LoadedProject = {
  id: string;
  projectDoc: ProjectDoc;
  urls: Record<string, string>;
  savedSerialized?: string;
  notice?: string;
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Fixed id of the built-in sample project, so it can always be restored. */
const SAMPLE_PROJECT_ID = "karakter-contoh-awal";
const SAMPLE_PROJECT_NAME = "Karakter Contoh — Melambai";
const SIDE_SAMPLE_PROJECT_ID = "karakter-contoh-samping";
const SIDE_SAMPLE_PROJECT_NAME = "Karakter Contoh — Tampak Samping";

async function imageDimensions(file: File): Promise<{ width: number; height: number }> {
  const image = await decodeImageBlob(file, `Gambar ${file.name} tidak bisa dibaca.`);
  return { width: image.naturalWidth, height: image.naturalHeight };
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
  const [storageOpen, setStorageOpen] = useState(false);
  const [storageEstimate, setStorageEstimate] = useState<StorageEstimate | null>(null);
  const [savedAt, setSavedAt] = useState<string>("");
  const [selection, setSelection] = useState<Selection>(null);
  const [mode, setMode] = useState<Mode>("pose");
  const [tool, setTool] = useState<Tool>("geser");
  const [meshSettings, setMeshSettings] = useState<MeshEditSettings>({
    vertex: 0, paint: false, paintBoneId: "", paintWeight: 1, paintRadius: 24,
  });
  const [showBones, setShowBones] = useState(true);
  const [frame, setFrameState] = useState(0);
  const [playbackEpoch, setPlaybackEpoch] = useState(0);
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
  const [showAssetPrompt, setShowAssetPrompt] = useState(false);
  const [sliceStudio, setSliceStudio] = useState<{
    sourceId: string | null;
    partId: string | null;
    tab: "potong" | "perbaiki";
    nonce: number;
  } | null>(null);
  const [imagesVersion, setImagesVersion] = useState(0);
  const [histVersion, setHistVersion] = useState(0);
  const [mobilePanel, setMobilePanel] = useState<"slot" | "inspector">("slot");
  const [desktopPanel, setDesktopPanel] = useState<"scene" | "inspector" | null>(null);
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [showSceneControls, setShowSceneControls] = useState(false);
  const [previewCamera, setPreviewCamera] = useState(true);

  const docRef = useRef<ProjectDoc | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const lastSavedRef = useRef<string>("");
  const initDoneRef = useRef(false);
  const pastRef = useRef<string[]>([]);
  const futureRef = useRef<string[]>([]);
  const gestureSnapshotRef = useRef<string | null>(null);
  const imagesRef = useRef<Map<string, { src: string; img: ImageSource }>>(new Map());
  const imageLoadSourcesRef = useRef<Map<string, string>>(new Map());
  const framePosRef = useRef(0);
  const frameStateRef = useRef(frame);
  const playingRef = useRef(playing);
  const spaceHeldRef = useRef(false);
  const spacePanTriggeredRef = useRef(false);
  const drawFrameRef = useRef<(frame: number) => void>(() => {});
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
    frameStateRef.current = clamped;
    setFrameState(clamped);
    setPlaybackEpoch((value) => value + 1);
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
      pruneUnusedGeneratedCels(next);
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
    imagesRef.current.clear();
    imageLoadSourcesRef.current.clear();
    setImagesVersion((v) => v + 1);
    setHistVersion((v) => v + 1);
    setAssetUrls(urls);
    setDocBoth(projectDoc);
    setSelection(null);
    setShowSceneControls(false);
    setPreviewCamera(true);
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
      const projectDoc = parseProjectDoc(JSON.parse(res.doc) as unknown);
      let refreshed = false;
      if (id === SAMPLE_PROJECT_ID) {
        refreshed = ensurePresetClips(projectDoc);
        refreshed = refreshSampleAssets(projectDoc) || refreshed;
      } else if (id === SIDE_SAMPLE_PROJECT_ID) {
        refreshed = refreshSampleGaits(projectDoc);
      }
      const artworkRefreshed = (id === SAMPLE_PROJECT_ID || id === SIDE_SAMPLE_PROJECT_ID) && refreshSampleArtwork(projectDoc);
      return {
        id: res.id,
        projectDoc,
        urls: res.assetUrls,
        savedSerialized: res.doc,
        notice: artworkRefreshed
          ? "Karakter contoh kini memakai aset fantasi. Gambar impor dan keyframe Anda tidak ditimpa."
          : refreshed ? "Preset karakter contoh diperbarui tanpa menimpa klip yang sudah diedit." : undefined,
      };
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

  useEffect(() => {
    if (!storageOpen || !activeId || saveState !== "saved") return;
    let current = true;
    const update = (estimate: StorageEstimate | null) => {
      if (current) setStorageEstimate(estimate);
    };
    if (navigator.storage?.estimate) {
      void navigator.storage.estimate().then(update, () => update(null));
    }
    return () => { current = false; };
  }, [storageOpen, activeId, saveState]);

  // ----- images ------------------------------------------------------------

  useEffect(() => {
    if (!doc) {
      if (imagesRef.current.size > 0 || imageLoadSourcesRef.current.size > 0) {
        imagesRef.current.clear();
        imageLoadSourcesRef.current.clear();
        setImagesVersion((v) => v + 1);
      }
      return;
    }
    const activeAssetIds = new Set(doc.assets.map((asset) => asset.id));
    let pruned = false;
    for (const assetId of imageLoadSourcesRef.current.keys()) {
      if (!activeAssetIds.has(assetId)) imageLoadSourcesRef.current.delete(assetId);
    }
    for (const assetId of imagesRef.current.keys()) {
      if (!activeAssetIds.has(assetId)) {
        imagesRef.current.delete(assetId);
        pruned = true;
      }
    }
    if (pruned) setImagesVersion((v) => v + 1);
    for (const asset of doc.assets) {
      const src = asset.kind === "procedural" && asset.proceduralId
        ? `proc:${asset.proceduralId}`
        : asset.blobKey ? assetUrls[asset.blobKey] : undefined;
      if (!src) {
        imageLoadSourcesRef.current.delete(asset.id);
        if (imagesRef.current.delete(asset.id)) pruned = true;
        continue;
      }
      if (imageLoadSourcesRef.current.get(asset.id) === src) continue;
      imageLoadSourcesRef.current.set(asset.id, src);
      if (imagesRef.current.delete(asset.id)) pruned = true;
      if (asset.kind === "procedural" && asset.proceduralId) {
        if (isFantasyArtwork(asset.proceduralId)) {
          void makeFantasyCanvas(asset.proceduralId).then((img) => {
            if (imageLoadSourcesRef.current.get(asset.id) !== src) return;
            imagesRef.current.set(asset.id, { src, img });
            setImagesVersion((v) => v + 1);
          }).catch(() => {
            if (imageLoadSourcesRef.current.get(asset.id) !== src) return;
            imageLoadSourcesRef.current.delete(asset.id);
            showNotice(`Aset fantasi "${asset.name}" gagal dimuat.`);
          });
        } else {
          imagesRef.current.set(asset.id, { src, img: makeProceduralCanvas(asset.proceduralId) });
          pruned = true;
        }
        continue;
      }
      const url = src;
      const img = new Image();
      img.onload = () => {
        if (imageLoadSourcesRef.current.get(asset.id) !== url) return;
        imagesRef.current.set(asset.id, { src: url, img });
        setImagesVersion((v) => v + 1);
      };
      img.onerror = () => {
        if (imageLoadSourcesRef.current.get(asset.id) === url) {
          imageLoadSourcesRef.current.delete(asset.id);
          showNotice(`Gambar "${asset.name}" gagal dimuat dari penyimpanan.`);
        }
      };
      img.src = url;
    }
    if (pruned) setImagesVersion((v) => v + 1);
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
      return isFantasyArtwork(asset.proceduralId) ? null : makeProceduralCanvas(asset.proceduralId).toDataURL();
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
          if (currentClip.audio && !currentClip.audio.muted) setPlaybackEpoch((value) => value + 1);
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
      const interactive = target?.closest("button, a, [role='button']");
      if (typing || e.defaultPrevented) return;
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
      if (interactive && e.code === "Space") return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) {
          spaceHeldRef.current = true;
          spacePanTriggeredRef.current = false;
        }
        return;
      } else if (e.key === "ArrowRight") {
        setPlaying(false);
        setFrame(framePosRef.current + 1);
      } else if (e.key === "ArrowLeft") {
        setPlaying(false);
        setFrame(framePosRef.current - 1);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !spaceHeldRef.current) return;
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const interactive = target?.closest("button, a, [role='button']");
      e.preventDefault();
      spaceHeldRef.current = false;
      if (!spacePanTriggeredRef.current && !typing && !interactive) {
        setPlaying((current) => !current);
      }
      spacePanTriggeredRef.current = false;
    };
    const onWindowBlur = () => {
      spaceHeldRef.current = false;
      spacePanTriggeredRef.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        const res = await api.uploadAsset({
          name: file.name,
          mimeType: file.type,
          blob: file,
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
    blob: Blob,
    mimeType: string,
  ): Promise<{ blobKey: string; url: string }> => {
    const res = await api.uploadAsset({ name, mimeType, blob });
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

  const reparentBone = (boneId: string, newParentId: string | null) => {
    const current = docRef.current;
    if (!current) return;
    try {
      applyDoc(reparentBonePreservingMotion(current, boneId, newParentId));
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Gagal mengubah hierarki bone.");
    }
  };

  const deleteBone = (bone: Bone) => {
    if (!doc) return;
    setConfirm({
      title: `Hapus bone "${bone.name}"?`,
      body: "Bone anak dan geraknya di semua frame/clip akan dipertahankan. Jika ada slot langsung, slot tetap mengikuti animasi lewat bone anchor baru. Operasi ini bisa di-undo.",
      label: "Hapus bone",
      action: () => {
        const current = docRef.current;
        if (!current) return;
        try {
          const result = deleteBonePreservingMotion(current, bone.id);
          applyDoc(result.doc);
          setSelection(null);
          if (result.replacementBoneId) {
            showNotice("Slot tetap terpasang dan bergerak melalui bone anchor baru.");
          }
        } catch (error) {
          showNotice(error instanceof Error ? error.message : "Gagal menghapus bone.");
        }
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
            if (c.slotTracks) c.slotTracks = c.slotTracks.filter((track) => track.slotId !== slot.id);
            if (c.meshTracks) c.meshTracks = c.meshTracks.filter((track) => track.slotId !== slot.id);
            if (c.attachmentSwaps) delete c.attachmentSwaps[slot.id];
          }
        });
        setSelection(null);
      },
    });
  };

  const activateIK = () => {
    setTool("ik");
    setMode("pose");
    setShowBones(true);
    setPlaying(false);
  };

  const removeIKConstraint = (lowerBoneId: string) => {
    if (!clip) return;
    const clipId = clip.id;
    setConfirm({
      title: "Hapus constraint IK?",
      body: "Semua key target IK untuk rantai ini di clip aktif akan dihapus. Keyframe FK tetap ada. Operasi ini bisa di-undo.",
      label: "Hapus constraint IK",
      action: () => updateDoc((draft) => {
        const target = draft.clips.find((item) => item.id === clipId);
        if (!target?.ikTracks) return;
        const remaining = target.ikTracks.filter((track) => track.lowerBoneId !== lowerBoneId);
        if (remaining.length) target.ikTracks = remaining;
        else delete target.ikTracks;
      }),
    });
  };

  const revertMesh = (slot: Slot) => {
    setConfirm({
      title: `Kembalikan "${slot.name}" ke sprite?`,
      body: "Vertex, bobot, dan semua keyframe deformasi slot ini akan dihapus. Gambar, posisi, dan animasi transform tetap ada. Operasi ini bisa di-undo.",
      label: "Kembalikan ke sprite",
      action: () => updateDoc((draft) => {
        const target = draft.slots.find((item) => item.id === slot.id);
        if (!target || target.locked || target.attachment.kind !== "mesh") return;
        target.attachment = { kind: "sprite", assetId: target.attachment.assetId };
        for (const c of draft.clips) {
          if (c.meshTracks) c.meshTracks = c.meshTracks.filter((track) => track.slotId !== slot.id);
        }
      }),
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

  const inspectSelection = (selection: NonNullable<Selection>) => {
    setSelection(selection);
    setMobilePanel("inspector");
    setDesktopPanel("inspector");
  };

  const openSceneControls = () => {
    setPlaying(false);
    setSelection(null);
    setShowSceneControls(true);
    setMobilePanel("inspector");
    setDesktopPanel("inspector");
    inspectorRef.current?.scrollTo({ top: 0 });
  };
  const isCurrentDocument = (snapshot: ProjectDoc) => docRef.current === snapshot;
  const discardUpload = (blobKey: string) => {
    setAssetUrls((urls) => {
      const next = { ...urls };
      delete next[blobKey];
      return next;
    });
    cleanupDiscardedHistory([JSON.stringify({ assets: [{ blobKey }] })]);
  };

  const { celEditor, setCelEditor, createCelTrack, addBlankCel, duplicateCel, openCelEditor, saveCel } = useCelEditing({
    docRef, activeIdRef, frameStateRef, setSelection, inspectSelection,
    showMobileInspector: () => setMobilePanel("inspector"),
    setPlaying, setFrame, updateDoc, showNotice, cleanupDiscardedHistory, uploadAssetBytes,
  });
  useEffect(() => { setCelEditor(null); }, [activeId, setCelEditor]);
  const celAsset = celEditor && doc?.assets.find((asset) => asset.id === celEditor.assetId);
  const { openExport, exportDialog, archiveBusy, exportProjectArchive, onProjectArchiveSelected } = useExportManager({
    doc, clip, images, activeId, activeIdRef, openProject, showNotice,
    flushProject: () => projectSwitchRef.current?.flushCurrent(),
  });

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

  const slotsByZDesc = [...doc.slots].sort((a, b) => b.z - a.z);
  const bonesById = new Map(doc.bones.map((bone) => [bone.id, bone]));
  const childBones = new Map<string, Bone[]>();
  for (const bone of doc.bones) {
    if (!bone.parentId) continue;
    const children = childBones.get(bone.parentId) ?? [];
    children.push(bone);
    childBones.set(bone.parentId, children);
  }
  const slotsByBone = new Map<string, Slot[]>();
  const standaloneSlots: Slot[] = [];
  for (const slot of doc.slots) {
    if (slot.boneId && bonesById.has(slot.boneId)) {
      const slots = slotsByBone.get(slot.boneId) ?? [];
      slots.push(slot);
      slotsByBone.set(slot.boneId, slots);
    } else {
      standaloneSlots.push(slot);
    }
  }
  const visitedBones = new Set<string>();
  const renderAssemblyBone = (bone: Bone, ancestors: ReadonlySet<string> = new Set()): ReactNode => {
    if (ancestors.has(bone.id) || visitedBones.has(bone.id)) return null;
    visitedBones.add(bone.id);
    const branch = new Set(ancestors);
    branch.add(bone.id);
    const isSelected = selection?.type === "bone" && selection.id === bone.id;
    const keyCount = clip.tracks.find((track) => track.boneId === bone.id)?.keys.length ?? 0;
    return (
      <li key={bone.id} className="min-w-0">
        <button
          type="button"
          aria-label={`Pilih bone ${bone.name}`}
          aria-current={isSelected ? "true" : undefined}
          onClick={() => {
            setSelection({ type: "bone", id: bone.id });
            setMobilePanel("inspector");
            setDesktopPanel("inspector");
          }}
          className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left ${
            isSelected ? "border-[var(--teal)] bg-[var(--surface-2)]" : "border-transparent bg-[var(--surface-2)]/60"
          }`}
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--teal)]" />
          <span className="min-w-0 flex-1 truncate text-sm">{bone.name}</span>
          {keyCount > 0 && <span className="text-[11px] text-[var(--accent)]">{keyCount} key</span>}
        </button>
        {(slotsByBone.get(bone.id)?.length ?? 0) > 0 && (
          <ul aria-label={`Slot pada bone ${bone.name}`} className="ml-3 mt-1 flex flex-col gap-1 border-l border-[var(--border)] pl-2">
            {slotsByBone.get(bone.id)?.map((slot) => {
              const selected = selection?.type === "slot" && selection.id === slot.id;
              return (
                <li key={slot.id}>
                  <button
                    type="button"
                    aria-label={`Pilih slot dari pohon ${slot.name}`}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => {
                      setSelection({ type: "slot", id: slot.id });
                      setMobilePanel("inspector");
                      setDesktopPanel("inspector");
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left ${
                      selected ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-transparent bg-[var(--surface-2)]/60"
                    }`}
                  >
                    <span className="text-[var(--dim)]" aria-hidden="true">↳</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{slot.name}</span>
                    <span className="text-[10px] text-[var(--dim)]">slot</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {(childBones.get(bone.id)?.length ?? 0) > 0 && (
          <ul aria-label={`Bone anak dari ${bone.name}`} className="ml-3 mt-1 flex flex-col gap-1 border-l border-[var(--border)] pl-2">
            {childBones.get(bone.id)?.map((child) => renderAssemblyBone(child, branch))}
          </ul>
        )}
      </li>
    );
  };
  const assemblyRoots = doc.bones.filter((bone) => !bone.parentId || !bonesById.has(bone.parentId));
  const assemblyTree = [
    ...assemblyRoots.map((bone) => renderAssemblyBone(bone)),
    ...doc.bones.filter((bone) => !visitedBones.has(bone.id)).map((bone) => renderAssemblyBone(bone)),
  ];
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
        <details className="group relative" onToggle={(event) => setStorageOpen(event.currentTarget.open)}>
          <summary className="flex min-h-9 cursor-pointer list-none items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--dim)] hover:text-[var(--text)]">
            Lainnya <span className="ml-1 text-[10px]">▾</span>
          </summary>
          <div className="absolute left-0 top-full z-50 mt-2 flex min-w-44 flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-2xl">
        <p className="text-xs text-[var(--dim)]">
          Penyimpanan lokal browser: {storageEstimate?.usage !== undefined && storageEstimate.quota
            ? `${(storageEstimate.usage / 2 ** 20).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MiB dari ${(storageEstimate.quota / 2 ** 20).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MiB (perkiraan, semua proyek)`
            : "perkiraan kapasitas tidak tersedia"}
        </p>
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
              onClick={() => {
                setMode(m);
                if (m === "rig" && tool === "ik") setTool("geser");
              }}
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
              ["ik", "IK"],
              ["mesh", "Mesh"],
            ] as [Tool, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              aria-label={`Alat ${label}`}
              aria-pressed={tool === t}
              title={t === "ik"
                ? "Pilih bone bawah. Seret handle emas untuk IK pose, atau tambahkan constraint dari inspector untuk menganimasikan target dan pole."
                : t === "mesh" ? "Pilih slot mesh. Seret vertex di Mode Rig untuk membentuk mesh, atau di Mode Pose untuk memberi keyframe deformasi." : undefined}
              onClick={() => {
                if (t === "ik") activateIK();
                else {
                  setTool(t);
                  if (t === "mesh") setPlaying(false);
                }
              }}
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
          <ToolButton label="Pengaturan scene" onClick={openSceneControls}>Scene</ToolButton>
          <ToolButton
            label="Pengaturan proyek dan perpustakaan clip preset Depan dan Samping"
            title="Buka perpustakaan preset Depan/Samping untuk proyek ini, termasuk tombol Lengkapi rig bila bone-nya belum lengkap"
            onClick={() => {
              setSelection(null);
              setShowSceneControls(false);
              setMobilePanel("inspector");
              setDesktopPanel("inspector");
              inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            Proyek &amp; preset
          </ToolButton>
          <ToolButton label="Prompt aset" onClick={() => setShowAssetPrompt(true)}>Prompt aset</ToolButton>
          <ToolButton label="Bantuan cara pakai" onClick={() => setShowHelp(true)}>
            Bantuan
          </ToolButton>
          <ToolButton
            label="Ekspor cadangan proyek yang bisa diedit"
            title="Unduh proyek aktif beserta gambar dan WAV sebagai file .animproj, bukan hasil render animasi"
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

          <section role="region" aria-label="Urutan layer global" className="flex flex-col gap-1.5">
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

          <section role="region" aria-label="Pohon perakitan" className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <SectionTitle>Pohon perakitan ({doc.bones.length} bone, {doc.slots.length} slot)</SectionTitle>
              <ToolButton label="Tambah bone" onClick={addBone}>
                <Icon d={ICONS.plus} /> Bone
              </ToolButton>
            </div>
            <p className="text-[11px] text-[var(--dim)]">Slot terpasang ditampilkan di bawah bone-nya; susunan depan-belakang diatur terpisah pada Slot / Layer.</p>
            <ul aria-label="Hierarki bone dan slot" className="flex flex-col gap-1">
              {assemblyTree}
            </ul>
            <div className="border-t border-[var(--border)] pt-2">
              <p className="mb-1 text-[11px] font-semibold text-[var(--dim)]">Berdiri sendiri ({standaloneSlots.length})</p>
              {standaloneSlots.length > 0 ? (
                <ul aria-label="Slot berdiri sendiri" className="flex flex-col gap-1">
                  {standaloneSlots.map((slot) => {
                    const selected = selection?.type === "slot" && selection.id === slot.id;
                    return (
                      <li key={slot.id}>
                        <button
                          type="button"
                          aria-label={`Pilih slot dari pohon ${slot.name}`}
                          aria-current={selected ? "true" : undefined}
                          onClick={() => {
                            setSelection({ type: "slot", id: slot.id });
                            setMobilePanel("inspector");
                            setDesktopPanel("inspector");
                          }}
                          className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left ${
                            selected ? "border-[var(--accent)] bg-[var(--surface-2)]" : "border-transparent bg-[var(--surface-2)]/60"
                          }`}
                        >
                          <span className="text-[var(--dim)]" aria-hidden="true">↳</span>
                          <span className="min-w-0 flex-1 truncate text-sm">{slot.name}</span>
                          <span className="text-[10px] text-[var(--dim)]">slot</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-[var(--dim)]">Tidak ada slot berdiri sendiri.</p>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--dim)]">
              Mode Rig mengubah rest pose. Mode Pose: drag bone di kanvas untuk
              membuat keyframe di frame aktif. Alat IK: pilih bone bawah, lalu seret
              handle emas di ujung rantai dua bone untuk mengatur pose frame ini.
            </p>
          </section>
        </aside>

        {/* Stage */}
        <StageEditor
          activeId={activeId} doc={doc} clip={clip} images={images}
          selection={selection} selectedBone={selectedBone} selectedSlot={selectedSlot}
          mode={mode} tool={tool} showBones={showBones} frame={frame} playing={playing}
          onionOn={onionOn} onionOpacity={onionOpacity} desktopPanel={desktopPanel}
          docRef={docRef} frameStateRef={frameStateRef} playingRef={playingRef}
          spaceHeldRef={spaceHeldRef} spacePanTriggeredRef={spacePanTriggeredRef} drawFrameRef={drawFrameRef}
          setPlaying={setPlaying} clearSelection={() => setSelection(null)} inspectSelection={inspectSelection}
          setDocBoth={setDocBoth} beginGesture={beginGesture} endGesture={endGesture}
          onOpenSliceStudio={() => openSliceStudio()}
          onImportParts={() => partsInputRef.current?.click()}
          onImportSequence={() => seqInputRef.current?.click()}
          meshSettings={meshSettings}
          selectMeshVertex={(vertex) => setMeshSettings((settings) => ({ ...settings, vertex }))}
          previewCamera={previewCamera}
          celEdit={celEditor && celAsset ? {
            clipId: celEditor.clipId, slotId: celEditor.slotId, frameId: celEditor.frameId,
            asset: celAsset, image: images.get(celAsset.id) ?? null,
            onClose: () => setCelEditor(null), onSave: saveCel,
          } : null}
        />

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
              clip={clip}
              slot={selectedSlot}
              frame={frame}
              mode={mode}
              setMode={setMode}
              transform={slotTransformAt(clip, selectedSlot, frame)}
              keyAtFrame={slotKeyAtFrame(clip, selectedSlot.id, frame)}
              ensureTransformKey={ensureSlotTransformKey}
              thumb={assetThumb}
              beginGesture={beginGesture}
              endGesture={endGesture}
              updateDoc={updateDoc}
              onDelete={() => deleteSlot(selectedSlot)}
              onAppendFrames={() => appendSeqInputRef.current?.click()}
              onEditCel={() => {
                if (celEditor) {
                  showNotice("Simpan atau batalkan cel yang sedang diedit sebelum membuka cel lain.");
                  return;
                }
                openCelEditor(selectedSlot.id);
              }}
              onAddCel={() => void addBlankCel(selectedSlot.id)}
              onDuplicateCel={(exposureId) => duplicateCel(selectedSlot.id, exposureId)}
              meshSettings={meshSettings}
              setMeshSettings={setMeshSettings}
              setFrame={setFrame}
              onEditMesh={() => {
                setTool("mesh");
                setPlaying(false);
              }}
              onRevertMesh={() => revertMesh(selectedSlot)}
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
              keyAtFrame={keyAtFrame(clip, selectedBone.id, frame)}
              setFrame={(target) => { setPlaying(false); setFrame(target); }}
              onActivateIK={activateIK}
              onRemoveIKConstraint={removeIKConstraint}
              onDelete={() => deleteBone(selectedBone)}
              onReparent={(parentId) => reparentBone(selectedBone.id, parentId)}
              onResetPose={resetPoseAtFrame}
              onSelectSlot={(id) => setSelection({ type: "slot", id })}
            />
          )}
          {!selectedSlot && !selectedBone && showSceneControls && (
            <>
              <SectionTitle>Scene</SectionTitle>
              <SceneCameraControls key={activeId} doc={doc} clip={clip} frame={frame}
                previewCamera={previewCamera} setPreviewCamera={setPreviewCamera}
                updateDoc={updateDoc} beginGesture={beginGesture} endGesture={endGesture}
                setFrame={setFrame} uploadAsset={uploadAssetBytes} isCurrent={isCurrentDocument}
                onDiscardBlob={discardUpload} showNotice={showNotice} />
              <SceneCastControls key={`${activeId}-cast`} doc={doc} updateDoc={updateDoc}
                uploadAsset={uploadAssetBytes} showNotice={showNotice}
                isCurrent={isCurrentDocument} onDiscardBlob={discardUpload} />
            </>
          )}
          {!selectedSlot && !selectedBone && !showSceneControls && (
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
            Buka Scene untuk mengatur karakter, latar, dan kamera.
            Buka timeline untuk memasang WAV dan membuat swap mulut.
            Potong gambar mendukung kotak, polygon, dan masker AI.
            Cadangkan proyek ke .animproj lewat toolbar.
          </p>
        </aside>

        {/* Timeline */}
        <TimelineEditor
          activeId={activeId} doc={doc} clip={clip} selection={selection} selectedBone={selectedBone}
          frame={frame} playing={playing} loopPlayback={loopPlayback}
          onionOn={onionOn} onionOpacity={onionOpacity} timelineExpanded={timelineExpanded}
          setPlaying={setPlaying} setLoopPlayback={setLoopPlayback} setOnionOn={setOnionOn}
          setOnionOpacity={setOnionOpacity} setTimelineExpanded={setTimelineExpanded}
          setSelection={setSelection} inspectSelection={inspectSelection} setMode={setMode} setFrame={setFrame}
          activateIK={activateIK}
          showNotice={showNotice} setDocBoth={setDocBoth} updateDoc={updateDoc}
          beginGesture={beginGesture} endGesture={endGesture} createCelTrack={createCelTrack}
          openCameraAt={(target) => { openSceneControls(); setFrame(target); }}
          audioPanel={<AudioTimeline key={`${activeId}-${clip.id}`} doc={doc} clip={clip} frame={frame}
            playing={playing} playbackEpoch={playbackEpoch} expanded={timelineExpanded} assetUrls={assetUrls} updateDoc={updateDoc}
            onAssetUrl={(key, url) => setAssetUrls((urls) => ({ ...urls, [key]: url }))}
            showNotice={showNotice} />}
        />
      </main>

      {sliceStudio && (
        <SliceStudio
          key={sliceStudio.nonce}
          doc={doc}
          assetUrls={assetUrls}
          initialSourceId={sliceStudio.sourceId}
          initialPartId={sliceStudio.partId}
          initialTab={sliceStudio.tab}
          onOpenAssetPrompt={() => setShowAssetPrompt(true)}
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
          className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-lg rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 pb-safe text-sm shadow-2xl"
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
              <li>Di timeline, tarik keyframe untuk menggeser waktunya. Ctrl/Cmd-klik memilih beberapa key; Shift-klik memilih rentang key pada track yang sama. Key tidak melewati batas clip atau menimpa key diam.</li>
              <li>Impor potongan gambar dan/atau urutan frame. Untuk menggambar di stage, buat <strong>Track cel baru</strong>, pilih exposure, lalu tekan <strong>Gambar cel frame aktif</strong>. Gunakan kuas/penghapus, urungkan per goresan bila perlu, lalu tekan <strong>Simpan cel</strong>.</li>
              <li>Pilih slot, atur pivot dengan alat Pivot (drag titik kuning) atau angka persen di inspector.</li>
              <li>Buat bone, atur hierarki induknya, lalu pasang slot ke bone lewat inspector slot.</li>
              <li>Mode Rig mengubah rest pose. Mode Pose membuat keyframe saat bone digeser atau diputar. Jika rantai belum punya constraint IK, seret handle IK untuk menulis keyframe pose ke kedua bone.</li>
              <li>Untuk IK yang ikut dievaluasi saat playback, pilih bone bawah dan tambah constraint di panel <strong>IK lanjutan</strong>. Seret target emas atau pole toska; <strong>Kunci kaki</strong> menahan posisi target sampai key berikutnya. Target di luar jangkauan atau batas sendi mungkin tidak tercapai.</li>
              <li>Untuk melenturkan potongan gambar, ubah sprite jadi mesh dari inspector slot. Geser vertex dan lukis bobot tulang di Mode Rig; di Mode Pose, geser vertex untuk membuat key deformasi di clip aktif. Preview dan ekspor memakai deformasi yang sama.</li>
              <li>Atur exposure tiap gambar urutan: on 1s (1 frame), on 2s (2 frame), atau hold. Onion skin membantu melihat frame sebelum/sesudah.</li>
              <li>Tambah penanda beat untuk sinkronisasi suara nanti.</li>
              <li>Export PNG sequence, spritesheet + JSON, GIF, atau WebM tanpa suara. Semua dirender per frame dari timeline; GIF membulatkan durasi ke sentidetik.</li>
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
              <strong className="text-[var(--text)]">Potong gambar di dalam aplikasi.</strong>{" "}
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
              <strong className="text-[var(--text)]">Scene &amp; audio.</strong>{" "}
              Impor karakter atau klip dari .animproj dengan FPS yang sama.
              Atur latar dan key kamera di Scene; pasang WAV pada timeline.
              WebM menyertakan audio yang tidak dibisukan. Potong AI membuat
              masker dari titik pilihan, bukan rig otomatis.
            </p>
          </div>
        </Modal>
      )}

      {showAssetPrompt && <AssetPromptDialog onClose={() => setShowAssetPrompt(false)} />}
      {exportDialog}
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
