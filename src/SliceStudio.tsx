// Artwork slicing workspace (MVP-1): import one whole character image,
// cut it into body parts (rectangle, polygon/lasso, or assisted mask), give
// each part a role, patch holes / clean edges, then build the standard rig so
// preset clips apply. The source image is stored untouched; every part is
// a new PNG asset whose slice metadata keeps its original registration.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { loadAssistedSegmenter, type AssistedCut, type AssistedSegmenter } from "./assistedSegmentation";
import { readImageFileDimensions, validateImageDimensions } from "./imageLimits";
import {
  ALL_PRESET_CLIPS,
  BONE_ROLE_LABELS,
  PRESET_CLIPS,
  SIDE_PRESET_CLIPS,
  applyPresetAfterRigCompletion,
  applyPresetClip,
  buildRigFromParts,
  presetCompatibility,
} from "./animationPresets";
import {
  PART_ROLES,
  partRoleInfo,
  uid,
  type ArtworkSource,
  type Asset,
  type PartRole,
  type ProjectDoc,
  type SliceRect,
  type Slot,
} from "./model";
import { makeWholeCharacterCanvas, makeWholeSideCharacterCanvas } from "./sampleArtwork";
import { canvasToBlob } from "./canvasRenderer";
import { restBoneWorldPoses, rotatePoint } from "./animationEvaluator";

type SliceTab = "potong" | "perbaiki";
type CutTool = "kotak" | "polygon" | "geser" | "ai";
type RepairTool = "hapus" | "pulihkan" | "cat" | "ambil";
interface Pt {
  x: number;
  y: number;
}

const MESH_SLICE_MESSAGE = "Ubah bagian mesh menjadi sprite sebelum memotong ulang atau memperbaikinya.";
const SHARED_MESH_TEXTURE_MESSAGE = "Ganti gambar bagian ini sebelum mengeditnya; gambar ini juga dipakai sebagai tekstur mesh.";

function partImageAsset(doc: ProjectDoc, { attachment }: Slot): Asset | undefined {
  if (attachment.kind === "sequence") return undefined;
  return doc.assets.find((asset) => asset.id === attachment.assetId);
}

function meshTextureIds(doc: ProjectDoc): Set<string> {
  const ids = new Set<string>();
  for (const slot of doc.slots) {
    if (slot.attachment.kind !== "mesh") continue;
    ids.add(slot.attachment.assetId);
    for (const { attachmentSwaps } of doc.clips) {
      if (!attachmentSwaps || !Object.hasOwn(attachmentSwaps, slot.id)) continue;
      for (const swap of attachmentSwaps[slot.id]!) ids.add(swap.assetId);
    }
  }
  return ids;
}

function sliceEditRestriction(part: Slot, meshTextures: Set<string>): string | undefined {
  if (part.attachment.kind === "mesh") return MESH_SLICE_MESSAGE;
  if (part.attachment.kind === "sequence") return "Potong ulang dan perbaiki hanya tersedia untuk bagian sprite.";
  return meshTextures.has(part.attachment.assetId) ? SHARED_MESH_TEXTURE_MESSAGE : undefined;
}

export interface SliceStudioProps {
  doc: ProjectDoc;
  assetUrls: Record<string, string>;
  initialSourceId: string | null;
  initialPartId: string | null;
  initialTab: SliceTab;
  onClose: (play: boolean) => void;
  updateDoc: (mutate: (draft: ProjectDoc) => void, record?: boolean) => void;
  beginGesture: () => void;
  endGesture: () => void;
  uploadAsset: (
    name: string,
    blob: Blob,
    mimeType: string,
  ) => Promise<{ blobKey: string; url: string }>;
  showNotice: (text: string) => void;
  onDeletePart: (slot: Slot) => void;
  undo: () => void;
  redo: () => void;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ROLE_ORDER: PartRole[] = [
  "kepala", "badan",
  "lenganAtasKanan", "lenganBawahKanan", "tanganKanan",
  "lenganAtasKiri", "lenganBawahKiri", "tanganKiri",
  "kakiKanan", "kakiKiri", "wajah",
];
const SIDE_ROLE_ORDER: PartRole[] = [
  "kepala", "badan",
  "pahaDekat", "betisDekat", "kakiDekat",
  "pahaJauh", "betisJauh", "kakiJauh",
  "lenganAtasDekat", "lenganBawahDekat", "tanganDekat",
  "lenganAtasJauh", "lenganBawahJauh", "tanganJauh",
  "tanganKepalanDekat", "tanganKepalanJauh", "wajah",
];
const FRONT_ESSENTIAL: PartRole[] = ROLE_ORDER.slice(0, 8);
const SIDE_ESSENTIAL: PartRole[] = [
  "kepala", "badan", "lenganAtasDekat", "lenganAtasJauh",
  "pahaDekat", "betisDekat", "pahaJauh", "betisJauh",
];


function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gambar gagal dimuat dari penyimpanan."));
    img.src = url;
  });
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pointInPolygon(p: Pt, polygon: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i] as Pt;
    const b = polygon[j] as Pt;
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

interface DragState {
  kind:
    | "pan"
    | "rect-new"
    | "rect-move"
    | "rect-resize"
    | "lasso"
    | "vertex"
    | "poly-move"
    | "paint"
    | "ai-point";
  startScreen: Pt;
  startSrc: Pt;
  origRect?: SliceRect;
  corner?: number;
  vertexIndex?: number;
  origPolygon?: Pt[];
  lastSrc?: Pt;
}

export function SliceStudio(props: SliceStudioProps) {
  const { doc, assetUrls } = props;
  const sources = useMemo(() => doc.artworkSources ?? [], [doc.artworkSources]);
  const parts = useMemo(
    () => doc.slots.filter((s) => s.sourceId),
    [doc.slots],
  );
  const meshTextures = useMemo(() => meshTextureIds(doc), [doc]);

  const [tab, setTab] = useState<SliceTab>(props.initialTab);
  const [sourceId, setSourceId] = useState<string | null>(
    props.initialSourceId ?? sources[sources.length - 1]?.id ?? null,
  );
  const [cutTool, setCutTool] = useState<CutTool>("polygon");
  const [role, setRole] = useState<PartRole>("kepala");
  const [partName, setPartName] = useState("Kepala");
  const [rect, setRect] = useState<SliceRect | null>(null);
  const [polygon, setPolygon] = useState<Pt[]>([]);
  const [polygonClosed, setPolygonClosed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pt>({ x: 0, y: 0 });
  const [showParts, setShowParts] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [rigMessage, setRigMessage] = useState("");
  const initialCharacterView: "depan" | "samping" =
    doc.facing === "kanan" ||
    doc.slots.some(
      (s) => s.partRole && partRoleInfo(s.partRole).group === "samping",
    )
      ? "samping"
      : "depan";
  const [characterView, setCharacterView] = useState<"depan" | "samping">(
    initialCharacterView,
  );
  const [presetId, setPresetId] = useState(
    initialCharacterView === "samping"
      ? (SIDE_PRESET_CLIPS[2]?.id ?? PRESET_CLIPS[2]?.id ?? "")
      : (PRESET_CLIPS[2]?.id ?? SIDE_PRESET_CLIPS[2]?.id ?? ""),
  );
  const [recutPartId, setRecutPartId] = useState<string | null>(null);
  const [repairPartId, setRepairPartId] = useState<string | null>(
    props.initialTab === "perbaiki" ? props.initialPartId : null,
  );
  const [repairTool, setRepairTool] = useState<RepairTool>("hapus");
  const [brushSize, setBrushSize] = useState(36);
  const [brushColor, setBrushColor] = useState("#0e7c86");
  const [cursorSrc, setCursorSrc] = useState<Pt | null>(null);
  const [pointX, setPointX] = useState(400);
  const [pointY, setPointY] = useState(200);
  const [aiModel, setAiModel] = useState<"idle" | "loading" | "ready">("idle");
  const [aiModelError, setAiModelError] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiCoordinates, setAiCoordinates] = useState({ x: "", y: "" });
  const [aiPreview, setAiPreview] = useState<{
    sourceId: string;
    sourceKey: string;
    cut: AssistedCut;
  } | null>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 560 });
  const [drawTick, setDrawTick] = useState(0);
  const [sourceImg, setSourceImg] = useState<{
    key: string;
    img: HTMLImageElement;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const pointersRef = useRef<Map<number, Pt>>(new Map());
  const pinchRef = useRef<{ dist: number; mid: Pt } | null>(null);
  const workingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workingKeyRef = useRef("");
  const paintingRef = useRef(false);
  const commitChainRef = useRef<Promise<void>>(Promise.resolve());
  const initDoneRef = useRef(false);
  const aiSegmenterRef = useRef<AssistedSegmenter | null>(null);
  const aiLoadRef = useRef<Promise<AssistedSegmenter> | null>(null);

  const source: ArtworkSource | null =
    sources.find((s) => s.id === sourceId) ?? sources[sources.length - 1] ?? null;
  const sourceAsset: Asset | null = source
    ? (doc.assets.find((a) => a.id === source.assetId) ?? null)
    : null;
  const partsOfSource = source ? parts.filter((p) => p.sourceId === source.id) : [];
  const repairPart: Slot | null =
    parts.find((p) => p.id === repairPartId) ?? partsOfSource[0] ?? parts[0] ?? null;
  const repairAsset = repairPart ? partImageAsset(doc, repairPart) : undefined;
  const repairRestriction = repairPart ? sliceEditRestriction(repairPart, meshTextures) : undefined;
  const recutPart = recutPartId ? parts.find((part) => part.id === recutPartId) : undefined;
  const recutRestriction = recutPart
    ? sliceEditRestriction(recutPart, meshTextures)
    : recutPartId ? "Bagian yang ingin dipotong ulang sudah tidak tersedia." : undefined;

  const srcW = sourceAsset?.width ?? 1;
  const srcH = sourceAsset?.height ?? 1;
  const fitScale = Math.max(
    0.02,
    Math.min((canvasSize.w - 36) / srcW, (canvasSize.h - 36) / srcH),
  );
  const viewScale = fitScale * zoom;
  const srcToScreen = (p: Pt): Pt => ({
    x: canvasSize.w / 2 + pan.x + (p.x - srcW / 2) * viewScale,
    y: canvasSize.h / 2 + pan.y + (p.y - srcH / 2) * viewScale,
  });
  const screenToSrc = (p: Pt): Pt => ({
    x: (p.x - canvasSize.w / 2 - pan.x) / viewScale + srcW / 2,
    y: (p.y - canvasSize.h / 2 - pan.y) / viewScale + srcH / 2,
  });
  const clampSrc = (p: Pt): Pt => ({
    x: clamp(p.x, 0, srcW),
    y: clamp(p.y, 0, srcH),
  });

  // ----- initial part (recut / repair) -------------------------------------

  const startRecut = (part: Slot) => {
    const restriction = sliceEditRestriction(part, meshTextures);
    if (restriction) {
      setError(restriction);
      return;
    }
    const asset = partImageAsset(doc, part);
    setTab("potong");
    if (part.sourceId) setSourceId(part.sourceId);
    setRecutPartId(part.id);
    setRole(part.partRole ?? "lainnya");
    setPartName(part.name);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    const slice = asset?.slice;
    const savedPolygon = slice?.kind === "polygon" ? slice.polygon : undefined;
    setCutTool(slice?.kind === "kotak" ? "kotak" : "polygon");
    setRect(slice?.kind === "kotak" ? { ...slice.rect } : null);
    setPolygon(savedPolygon?.map((p) => ({ ...p })) ?? []);
    setPolygonClosed(!!savedPolygon);
    props.showNotice(
      `Potong ulang "${part.name}": sesuaikan seleksinya, lalu klik "Ganti bagian ini". Gambar sumbernya sama dan tidak berubah.`,
    );
  };

  useEffect(() => {
    if (initDoneRef.current) return;
    initDoneRef.current = true;
    if (props.initialTab === "potong" && props.initialPartId) {
      const part = doc.slots.find((s) => s.id === props.initialPartId);
      if (part) startRecut(part);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ----- canvas sizing + source image --------------------------------------

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      setCanvasSize({ w: Math.max(200, r.width), h: Math.max(200, r.height) });
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  const sourceKey = sourceAsset?.blobKey ?? "";
  useEffect(() => {
    if (!sourceAsset?.blobKey) return;
    const url = assetUrls[sourceAsset.blobKey];
    if (!url || sourceImg?.key === sourceKey) return;
    let cancelled = false;
    loadImage(url)
      .then((img) => {
        if (!cancelled) setSourceImg({ key: sourceKey, img });
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Gambar sumber gagal dimuat.");
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, assetUrls]);

  // ----- assisted segmentation (opt-in, local) -------------------------------

  const currentAiCut =
    aiPreview && aiPreview.sourceId === source?.id && aiPreview.sourceKey === sourceKey
      ? aiPreview.cut
      : null;
  const aiPoint = { x: Number(aiCoordinates.x), y: Number(aiCoordinates.y) };
  const validAiPoint =
    aiCoordinates.x !== "" && aiCoordinates.y !== "" &&
    Number.isInteger(aiPoint.x) && Number.isInteger(aiPoint.y) &&
    aiPoint.x >= 0 && aiPoint.x < srcW && aiPoint.y >= 0 && aiPoint.y < srcH;

  useEffect(() => () => {
    aiLoadRef.current = null;
    aiSegmenterRef.current?.close();
    aiSegmenterRef.current = null;
  }, []);

  useEffect(() => {
    setAiCoordinates({ x: "", y: "" });
    setAiPreview(null);
    setAiError("");
  }, [source?.id, sourceKey]);

  const loadAiModel = async () => {
    if (aiLoadRef.current || aiSegmenterRef.current) return;
    setAiModelError("");
    setAiModel("loading");
    const loading = loadAssistedSegmenter();
    aiLoadRef.current = loading;
    try {
      const segmenter = await loading;
      if (aiLoadRef.current !== loading) {
        segmenter.close();
        return;
      }
      aiSegmenterRef.current = segmenter;
      setAiModel("ready");
    } catch {
      if (aiLoadRef.current !== loading) return;
      setAiModel("idle");
      setAiModelError("Model AI gagal dimuat. Periksa koneksi internet dan dukungan WebAssembly browser, atau gunakan Kotak atau Polygon.");
    } finally {
      if (aiLoadRef.current === loading) aiLoadRef.current = null;
    }
  };

  const previewAiCut = () => {
    const segmenter = aiSegmenterRef.current;
    if (!source || !segmenter || !validAiPoint || !sourceImg || sourceImg.key !== sourceKey || recutPartId) return;
    setAiError("");
    setAiPreview(null);
    try {
      const cut = segmenter.cutAt(sourceImg.img, aiPoint);
      if (cut) {
        setAiPreview({ sourceId: source.id, sourceKey, cut });
      } else {
        setAiError("Tidak ada bagian terlihat di titik itu. Pilih titik lain di dalam objek, atau gunakan Kotak atau Polygon.");
      }
    } catch {
      setAiError("Pratinjau AI gagal dibuat di browser ini. Coba titik lain, atau gunakan Kotak atau Polygon.");
    }
  };

  // ----- repair working canvas ----------------------------------------------

  const repairKey = repairAsset
    ? `${repairAsset.id}:${repairAsset.blobKey ?? ""}:${repairAsset.width}x${repairAsset.height}`
    : "";
  const canRepair = !repairRestriction && !!repairAsset?.slice && workingKeyRef.current === repairKey;
  useEffect(() => {
    if (!repairAsset?.blobKey || paintingRef.current) return;
    if (workingKeyRef.current === repairKey) return;
    const url = assetUrls[repairAsset.blobKey];
    if (!url) return;
    let cancelled = false;
    loadImage(url)
      .then((img) => {
        if (cancelled || paintingRef.current) return;
        const canvas = document.createElement("canvas");
        canvas.width = repairAsset.width;
        canvas.height = repairAsset.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        workingCanvasRef.current = canvas;
        workingKeyRef.current = repairKey;
        setDrawTick((v) => v + 1);
      })
      .catch(() => {
        if (!cancelled) setError("Gambar bagian gagal dimuat untuk diperbaiki.");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repairKey, assetUrls]);

  // ----- drawing --------------------------------------------------------------

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvasSize.w * dpr);
    canvas.height = Math.round(canvasSize.h * dpr);
    canvas.style.width = `${canvasSize.w}px`;
    canvas.style.height = `${canvasSize.h}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Checkerboard (transparency).
    ctx.fillStyle = "#23262d";
    ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);
    ctx.fillStyle = "#2b2f37";
    const cell = 18;
    for (let y = 0; y < canvasSize.h / cell; y += 1) {
      for (let x = 0; x < canvasSize.w / cell; x += 1) {
        if ((x + y) % 2 === 0) ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }

    if (!source || !sourceAsset) return;
    const origin = srcToScreen({ x: 0, y: 0 });
    const imgW = srcW * viewScale;
    const imgH = srcH * viewScale;
    const img = sourceImg?.key === sourceKey ? sourceImg.img : null;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#17191d";
    ctx.fillRect(origin.x, origin.y, imgW, imgH);
    ctx.restore();

    if (img) {
      ctx.save();
      if (tab === "perbaiki") ctx.globalAlpha = 0.32;
      ctx.drawImage(img, origin.x, origin.y, imgW, imgH);
      ctx.restore();
    } else {
      ctx.fillStyle = "#9aa3ad";
      ctx.font = "14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Memuat gambar sumber…", canvasSize.w / 2, canvasSize.h / 2);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(origin.x, origin.y, imgW, imgH);

    // Existing parts outlines.
    if (showParts && tab === "potong") {
      ctx.font = "600 11px system-ui, sans-serif";
      for (const part of partsOfSource) {
        const slice = partImageAsset(doc, part)?.slice;
        if (!slice) continue;
        ctx.save();
        ctx.strokeStyle = "rgba(45,212,191,0.75)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        if (slice.kind === "polygon" && slice.polygon && slice.polygon.length > 2) {
          ctx.beginPath();
          slice.polygon.forEach((p, i) => {
            const s = srcToScreen(p);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.closePath();
          ctx.stroke();
        } else {
          const a = srcToScreen({ x: slice.rect.x, y: slice.rect.y });
          ctx.strokeRect(a.x, a.y, slice.rect.width * viewScale, slice.rect.height * viewScale);
        }
        ctx.setLineDash([]);
        const labelAt = srcToScreen({ x: slice.rect.x, y: slice.rect.y });
        ctx.fillStyle = "rgba(4,33,28,0.85)";
        const textW = ctx.measureText(part.name).width + 8;
        ctx.fillRect(labelAt.x, labelAt.y - 16, textW, 15);
        ctx.fillStyle = "#2dd4bf";
        ctx.textAlign = "left";
        ctx.fillText(part.name, labelAt.x + 4, labelAt.y - 5);
        ctx.restore();
      }
    }

    if (tab === "potong") {
      // Dim outside the selection.
      const dimOutside = (path: () => void) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(origin.x, origin.y, imgW, imgH);
        path();
        ctx.fillStyle = "rgba(10,10,14,0.55)";
        ctx.fill("evenodd");
        ctx.restore();
      };
      if (cutTool === "kotak" && rect) {
        const a = srcToScreen({ x: rect.x, y: rect.y });
        const w = rect.width * viewScale;
        const h = rect.height * viewScale;
        dimOutside(() => ctx.rect(a.x, a.y, w, h));
        ctx.strokeStyle = "#f5b83d";
        ctx.lineWidth = 2;
        ctx.strokeRect(a.x, a.y, w, h);
        ctx.fillStyle = "#f5b83d";
        for (const [cx = 0, cy = 0] of [
          [a.x, a.y], [a.x + w, a.y], [a.x, a.y + h], [a.x + w, a.y + h],
        ]) {
          ctx.beginPath();
          ctx.arc(cx, cy, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#14161a";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.strokeStyle = "#f5b83d";
          ctx.lineWidth = 2;
        }
      }
      if (cutTool === "ai") {
        if (currentAiCut) {
          const { rect: bounds, canvas: preview } = currentAiCut;
          const { x, y } = srcToScreen(bounds);
          const w = bounds.width * viewScale;
          const h = bounds.height * viewScale;
          ctx.fillStyle = "rgba(10,10,14,0.82)";
          ctx.fillRect(origin.x, origin.y, imgW, imgH);
          ctx.drawImage(preview, x, y, w, h);
          ctx.strokeStyle = "#2dd4bf";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x, y, w, h);
        }
        if (validAiPoint) {
          const point = srcToScreen({ x: aiPoint.x + 0.5, y: aiPoint.y + 0.5 });
          ctx.beginPath();
          ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = "#2dd4bf";
          ctx.fill();
          ctx.strokeStyle = "#14161a";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      if (cutTool === "polygon" && polygon.length > 0) {
        const pts = polygon.map(srcToScreen);
        if (polygonClosed && pts.length > 2) {
          dimOutside(() => {
            pts.forEach((p, i) => {
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            });
            ctx.closePath();
          });
        }
        ctx.beginPath();
        pts.forEach((p, i) => {
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        if (polygonClosed) ctx.closePath();
        else if (cursorSrc) {
          const c = srcToScreen(cursorSrc);
          ctx.lineTo(c.x, c.y);
        }
        ctx.strokeStyle = "#f5b83d";
        ctx.lineWidth = 2;
        ctx.stroke();
        pts.forEach((p, i) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, i === 0 && !polygonClosed ? 8 : 5, 0, Math.PI * 2);
          ctx.fillStyle = i === 0 ? "#2dd4bf" : "#f5b83d";
          ctx.fill();
          ctx.strokeStyle = "#14161a";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        });
      }
    }

    if (tab === "perbaiki" && repairPart && repairAsset?.slice) {
      const slice = repairAsset.slice;
      const working = workingCanvasRef.current;
      const at = srcToScreen({
        x: slice.rect.x - slice.canvasOffsetX,
        y: slice.rect.y - slice.canvasOffsetY,
      });
      if (working && workingKeyRef.current === repairKey) {
        ctx.drawImage(
          working,
          at.x,
          at.y,
          repairAsset.width * viewScale,
          repairAsset.height * viewScale,
        );
      }
      const a = srcToScreen({ x: slice.rect.x, y: slice.rect.y });
      ctx.save();
      ctx.strokeStyle = "rgba(245,184,61,0.9)";
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.6;
      ctx.strokeRect(a.x, a.y, slice.rect.width * viewScale, slice.rect.height * viewScale);
      ctx.restore();
      if (cursorSrc && canRepair) {
        const c = srcToScreen(cursorSrc);
        ctx.beginPath();
        ctx.arc(c.x, c.y, (brushSize / 2) * viewScale, 0, Math.PI * 2);
        ctx.strokeStyle = repairTool === "cat" ? brushColor : "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canvasSize, source, sourceAsset, sourceImg, sourceKey, tab, cutTool,
    rect, polygon, polygonClosed, cursorSrc, showParts, partsOfSource,
    currentAiCut, validAiPoint, aiPoint.x, aiPoint.y,
    repairPart, repairAsset, repairKey, canRepair, brushSize, brushColor, repairTool, drawTick,
    zoom, pan, doc.assets,
  ]);

  // ----- source import ---------------------------------------------------------

  const adoptSource = (
    name: string,
    blobKey: string,
    width: number,
    height: number,
    mime: string,
  ) => {
    const asset: Asset = {
      id: uid("aset-sumber"),
      name,
      kind: "blob",
      blobKey,
      width,
      height,
      mime,
    };
    const scale = Math.min(
      (doc.width * 0.82) / width,
      (doc.height * 0.88) / height,
      3,
    );
    const entry: ArtworkSource = {
      id: uid("sumber"),
      assetId: asset.id,
      name,
      x: (doc.width - width * scale) / 2,
      y: (doc.height - height * scale) / 2,
      scale,
    };
    props.updateDoc((draft) => {
      draft.assets.push(asset);
      draft.artworkSources = [...(draft.artworkSources ?? []), entry];
    });
    setSourceId(entry.id);
    setTab("potong");
    setRect(null);
    setPolygon([]);
    setPolygonClosed(false);
    setRecutPartId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    props.showNotice(
      `Gambar utuh "${name}" (${width}×${height}) siap dipotong. Gambar aslinya tersimpan dan tidak akan diubah oleh pemotongan.`,
    );
  };

  const importSourceFile = async (file: File) => {
    setError("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Format gambar sumber harus PNG, JPG, atau WebP.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Gambar sumber lebih dari 10 MB. Kecilkan dulu, lalu impor lagi.");
      return;
    }
    setBusy(`Mengimpor ${file.name}…`);
    try {
      await readImageFileDimensions(file);
      const url = URL.createObjectURL(file);
      const img = await loadImage(url).finally(() => URL.revokeObjectURL(url));
      validateImageDimensions({ width: img.naturalWidth, height: img.naturalHeight });
      const res = await props.uploadAsset(file.name, file, file.type);
      adoptSource(
        file.name.replace(/\.[^.]+$/, ""),
        res.blobKey,
        img.naturalWidth,
        img.naturalHeight,
        file.type,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impor gambar sumber gagal.");
    } finally {
      setBusy("");
    }
  };

  const importSampleWhole = async (kind: "depan" | "samping" = "depan") => {
    setError("");
    setBusy("Menyiapkan karakter utuh contoh…");
    try {
      const canvas =
        kind === "samping" ? makeWholeSideCharacterCanvas() : makeWholeCharacterCanvas();
      validateImageDimensions({ width: canvas.width, height: canvas.height });
      const blob = await canvasToBlob(canvas);
      const res = await props.uploadAsset(
        kind === "samping" ? "karakter-samping-utuh-contoh.png" : "karakter-utuh-contoh.png",
        blob,
        "image/png",
      );
      adoptSource(
        kind === "samping"
          ? "Karakter samping utuh (contoh untuk dipotong)"
          : "Karakter utuh (contoh untuk dipotong)",
        res.blobKey,
        canvas.width,
        canvas.height,
        "image/png",
      );
      setCharacterView(kind);
      setPresetId(
        kind === "samping"
          ? (SIDE_PRESET_CLIPS[2]?.id ?? "")
          : (PRESET_CLIPS[2]?.id ?? ""),
      );
      setRole("kepala");
      setPartName("Kepala");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyiapkan contoh.");
    } finally {
      setBusy("");
    }
  };

  const onSourceFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void importSourceFile(file);
  };

  // ----- create / replace a part ------------------------------------------------

  const selectionBBox = (): SliceRect | null => {
    if (cutTool === "ai") return currentAiCut?.rect ?? null;
    if (cutTool === "geser") return null;
    if (cutTool === "kotak") {
      if (!rect || rect.width < 4 || rect.height < 4) return null;
      return {
        x: Math.floor(rect.x),
        y: Math.floor(rect.y),
        width: Math.max(1, Math.round(rect.width)),
        height: Math.max(1, Math.round(rect.height)),
      };
    }
    if (polygon.length < 3) return null;
    const xs = polygon.map((p) => p.x);
    const ys = polygon.map((p) => p.y);
    const x = Math.max(0, Math.floor(Math.min(...xs)));
    const y = Math.max(0, Math.floor(Math.min(...ys)));
    const right = Math.min(srcW, Math.ceil(Math.max(...xs)));
    const bottom = Math.min(srcH, Math.ceil(Math.max(...ys)));
    if (right - x < 4 || bottom - y < 4) return null;
    return { x, y, width: right - x, height: bottom - y };
  };

  const cutCanvas = (bbox: SliceRect): HTMLCanvasElement | null => {
    const img = sourceImg?.key === sourceKey ? sourceImg.img : null;
    if (!img) return null;
    const canvas = document.createElement("canvas");
    canvas.width = bbox.width;
    canvas.height = bbox.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (cutTool === "polygon" && polygon.length >= 3) {
      ctx.beginPath();
      polygon.forEach((p, i) => {
        const x = p.x - bbox.x;
        const y = p.y - bbox.y;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.clip();
    }
    ctx.drawImage(img, bbox.x, bbox.y, bbox.width, bbox.height, 0, 0, bbox.width, bbox.height);
    return canvas;
  };

  const createPart = async () => {
    setError("");
    if (recutRestriction) {
      setError(recutRestriction);
      return;
    }
    if (cutTool === "ai" && recutPartId) {
      setError("Potong AI hanya untuk bagian baru. Gunakan Kotak atau Polygon untuk memotong ulang.");
      return;
    }
    if (!source || !sourceAsset) {
      setError("Impor gambar utuh dulu.");
      return;
    }
    const bbox = selectionBBox();
    if (!bbox) {
      setError(
        cutTool === "ai"
          ? "Buat pratinjau masker AI sebelum menambahkan bagian."
          : cutTool === "kotak"
            ? "Seret di gambar untuk membuat kotak potongan yang cukup besar."
            : "Buat polygon minimal 3 titik mengelilingi bagian tubuh, lalu tutup seleksinya.",
      );
      return;
    }
    const canvas = cutTool === "ai" ? currentAiCut?.canvas : cutCanvas(bbox);
    if (!canvas) {
      setError("Gambar sumber belum termuat. Tunggu sebentar, lalu coba lagi.");
      return;
    }
    const name = partName.trim() || partRoleInfo(role).label;
    const duplicateRole =
      role !== "lainnya" &&
      partsOfSource.some((p) => p.partRole === role && p.id !== recutPartId);
    setBusy(`Memotong "${name}"…`);
    try {
      validateImageDimensions({ width: canvas.width, height: canvas.height });
      const blob = await canvasToBlob(canvas);
      const res = await props.uploadAsset(`${name}.png`, blob, "image/png");
      const simplifiedPolygon =
        cutTool === "polygon"
          ? polygon.filter(
              (p, i) =>
                i === 0 ||
                Math.hypot(p.x - (polygon[i - 1] as Pt).x, p.y - (polygon[i - 1] as Pt).y) >= 2,
            )
          : undefined;
      const sliceMeta = {
        sourceId: source.id,
        kind: cutTool === "ai" ? ("mask" as const) : cutTool === "polygon" ? ("polygon" as const) : ("kotak" as const),
        rect: bbox,
        polygon: simplifiedPolygon,
        canvasOffsetX: 0,
        canvasOffsetY: 0,
      };
      const info = partRoleInfo(role);
      const pivotSrc = {
        x: bbox.x + info.pivot.x * bbox.width,
        y: bbox.y + info.pivot.y * bbox.height,
      };
      const placement = source;

      if (recutPartId) {
        const targetId = recutPartId;
        props.updateDoc((draft) => {
          const slot = draft.slots.find((s) => s.id === targetId);
          if (!slot || sliceEditRestriction(slot, meshTextureIds(draft))) return;
          const asset = partImageAsset(draft, slot);
          if (!asset) return;
          // Keep the joint where it was when the role is unchanged.
          let pivotX = info.pivot.x;
          let pivotY = info.pivot.y;
          let jointSrc = pivotSrc;
          if (slot.partRole === role && asset.slice) {
            jointSrc = {
              x: asset.slice.rect.x - asset.slice.canvasOffsetX + slot.pivotX * asset.width,
              y: asset.slice.rect.y - asset.slice.canvasOffsetY + slot.pivotY * asset.height,
            };
            pivotX = clamp((jointSrc.x - bbox.x) / bbox.width, -0.5, 1.5);
            pivotY = clamp((jointSrc.y - bbox.y) / bbox.height, -0.5, 1.5);
          }
          asset.blobKey = res.blobKey;
          asset.width = bbox.width;
          asset.height = bbox.height;
          asset.mime = "image/png";
          asset.name = name;
          asset.slice = sliceMeta;
          slot.name = name;
          slot.partRole = role;
          slot.sourceId = source.id;
          slot.pivotX = pivotX;
          slot.pivotY = pivotY;
          slot.scaleX = placement.scale;
          slot.scaleY = placement.scale;
          const desired = {
            x: placement.x + jointSrc.x * placement.scale,
            y: placement.y + jointSrc.y * placement.scale,
          };
          if (slot.boneId) {
            const pose = restBoneWorldPoses(draft).get(slot.boneId);
            if (pose) {
              const local = rotatePoint(
                desired.x - pose.x,
                desired.y - pose.y,
                -pose.rotation,
              );
              slot.x = local.x;
              slot.y = local.y;
              slot.rotation = -pose.rotation;
            }
          } else {
            slot.x = desired.x;
            slot.y = desired.y;
            slot.rotation = 0;
          }
        });
        setRecutPartId(null);
        props.showNotice(`Bagian "${name}" sudah dipotong ulang dari sumber yang sama.`);
      } else {
        const asset: Asset = {
          id: uid("aset-bagian"),
          name,
          kind: "blob",
          blobKey: res.blobKey,
          width: bbox.width,
          height: bbox.height,
          mime: "image/png",
          slice: sliceMeta,
        };
        props.updateDoc((draft) => {
          draft.assets.push(asset);
          const siblings = draft.slots.filter((s) => s.sourceId === source.id);
          const base =
            siblings.length > 0
              ? Math.min(...siblings.map((s) => s.z)) -
                Math.min(
                  ...siblings.map((s) => partRoleInfo(s.partRole ?? "lainnya").zRank),
                )
              : draft.slots.reduce((m, s) => Math.max(m, s.z), 0) + 1;
          const slot: Slot = {
            id: uid("slot-bagian"),
            name,
            boneId: null,
            visible: true,
            locked: false,
            z: base + info.zRank,
            x: placement.x + pivotSrc.x * placement.scale,
            y: placement.y + pivotSrc.y * placement.scale,
            rotation: 0,
            scaleX: placement.scale,
            scaleY: placement.scale,
            opacity: 1,
            pivotX: info.pivot.x,
            pivotY: info.pivot.y,
            attachment: { kind: "sprite", assetId: asset.id },
            partRole: role,
            sourceId: source.id,
          };
          draft.slots.push(slot);
        });
        props.showNotice(
          duplicateRole
            ? `Bagian "${name}" dibuat, tapi peran ${info.label} sudah ada — rig otomatis akan melaporkan duplikat ini sebagai konflik.`
            : `Bagian "${name}" (${info.label}) dibuat dan terdaftar persis di posisi asalnya. Lanjut potong bagian berikutnya.`,
        );
      }
      if (cutTool === "ai") {
        setAiPreview((preview) => preview?.cut === currentAiCut ? null : preview);
      } else {
        setRect(null);
        setPolygon([]);
        setPolygonClosed(false);
      }
      // Suggest the next role that has not been cut yet.
      const doneRoles = new Set(
        partsOfSource.map((p) => p.partRole).filter(Boolean) as PartRole[],
      );
      doneRoles.add(role);
      const order =
        characterView === "samping" ||
        partRoleInfo(role).group === "samping" ||
        [...doneRoles].some((r) => partRoleInfo(r).group === "samping")
          ? SIDE_ROLE_ORDER
          : ROLE_ORDER;
      const nextRole = order.find((r) => !doneRoles.has(r));
      if (nextRole) {
        setRole(nextRole);
        setPartName(partRoleInfo(nextRole).label);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat bagian.");
    } finally {
      setBusy("");
    }
  };

  // ----- repair painting ---------------------------------------------------------

  const paintStamp = (srcPoint: Pt) => {
    const working = workingCanvasRef.current;
    const img = sourceImg?.key === sourceKey ? sourceImg.img : null;
    if (!working || !repairAsset?.slice || !canRepair) return;
    const ctx = working.getContext("2d");
    if (!ctx) return;
    const slice = repairAsset.slice;
    const cx = srcPoint.x - slice.rect.x + slice.canvasOffsetX;
    const cy = srcPoint.y - slice.rect.y + slice.canvasOffsetY;
    const r = brushSize / 2;
    ctx.save();
    if (repairTool === "hapus") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (repairTool === "cat") {
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = brushColor;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (repairTool === "pulihkan" && img) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, slice.canvasOffsetX - slice.rect.x, slice.canvasOffsetY - slice.rect.y);
    }
    ctx.restore();
  };

  const paintSegment = (from: Pt, to: Pt) => {
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const step = Math.max(2, brushSize / 5);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let i = 0; i <= steps; i += 1) {
      paintStamp({
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
      });
    }
    setDrawTick((v) => v + 1);
  };

  /** Persist the working canvas as the part's new image (one undo step). */
  const commitWorkingCanvas = (
    part: Slot,
    asset: Asset,
    canvas: HTMLCanvasElement,
    adjust?: (draft: ProjectDoc, slot: Slot, asset: Asset) => void,
    doneMessage?: string,
  ) => {
    if (!canRepair) return;
    const snapshot = document.createElement("canvas");
    snapshot.width = canvas.width;
    snapshot.height = canvas.height;
    snapshot.getContext("2d")?.drawImage(canvas, 0, 0);
    const partId = part.id;
    const assetId = asset.id;
    commitChainRef.current = commitChainRef.current.then(async () => {
      setBusy("Menyimpan perbaikan bagian…");
      try {
        validateImageDimensions({ width: snapshot.width, height: snapshot.height });
        const blob = await canvasToBlob(snapshot);
        const res = await props.uploadAsset(
          `${part.name}-perbaiki.png`,
          blob,
          "image/png",
        );
        props.updateDoc((draft) => {
          const slot = draft.slots.find((s) => s.id === partId);
          if (!slot || sliceEditRestriction(slot, meshTextureIds(draft))) return;
          const target = partImageAsset(draft, slot);
          if (!target || target.id !== assetId) return;
          target.blobKey = res.blobKey;
          target.width = snapshot.width;
          target.height = snapshot.height;
          target.mime = "image/png";
          adjust?.(draft, slot, target);
        });
        workingKeyRef.current = `${assetId}:${res.blobKey}:${snapshot.width}x${snapshot.height}`;
        if (doneMessage) props.showNotice(doneMessage);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Gagal menyimpan perbaikan.");
      } finally {
        setBusy("");
      }
    });
  };

  const expandRepairCanvas = () => {
    const working = workingCanvasRef.current;
    if (!working || !repairPart || !repairAsset?.slice || !canRepair) return;
    const margin = Math.round(Math.max(working.width, working.height) * 0.35);
    const canvas = document.createElement("canvas");
    canvas.width = working.width + margin * 2;
    canvas.height = working.height + margin * 2;
    canvas.getContext("2d")?.drawImage(working, margin, margin);
    const oldW = repairAsset.width;
    const oldH = repairAsset.height;
    workingCanvasRef.current = canvas;
    setDrawTick((v) => v + 1);
    commitWorkingCanvas(
      repairPart,
      repairAsset,
      canvas,
      (_draft, slot, asset) => {
        if (asset.slice) {
          asset.slice.canvasOffsetX += margin;
          asset.slice.canvasOffsetY += margin;
        }
        slot.pivotX = (slot.pivotX * oldW + margin) / canvas.width;
        slot.pivotY = (slot.pivotY * oldH + margin) / canvas.height;
      },
      `Kanvas bagian "${repairPart.name}" diperluas — sekarang area patch di luar potongan awal bisa dicat. Posisi bagian tidak bergeser.`,
    );
  };

  const resetRepairFromSource = () => {
    if (!repairPart || !repairAsset?.slice || !canRepair || repairAsset.slice.kind === "mask") return;
    const slice = repairAsset.slice;
    const canvas = (() => {
      const img = sourceImg?.key === sourceKey ? sourceImg.img : null;
      if (!img) return null;
      const c = document.createElement("canvas");
      c.width = slice.rect.width;
      c.height = slice.rect.height;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      if (slice.kind === "polygon" && slice.polygon) {
        ctx.beginPath();
        slice.polygon.forEach((p, i) => {
          const x = p.x - slice.rect.x;
          const y = p.y - slice.rect.y;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(
        img,
        slice.rect.x, slice.rect.y, slice.rect.width, slice.rect.height,
        0, 0, slice.rect.width, slice.rect.height,
      );
      return c;
    })();
    if (!canvas) {
      setError("Gambar sumber belum termuat.");
      return;
    }
    const oldAsset = repairAsset;
    workingCanvasRef.current = canvas;
    setDrawTick((v) => v + 1);
    commitWorkingCanvas(
      repairPart,
      repairAsset,
      canvas,
      (_draft, slot, asset) => {
        // Pivot back into rect fractions; stage position stays put.
        const pivotInRectX =
          slot.pivotX * oldAsset.width - (oldAsset.slice?.canvasOffsetX ?? 0);
        const pivotInRectY =
          slot.pivotY * oldAsset.height - (oldAsset.slice?.canvasOffsetY ?? 0);
        slot.pivotX = pivotInRectX / canvas.width;
        slot.pivotY = pivotInRectY / canvas.height;
        if (asset.slice) {
          asset.slice.canvasOffsetX = 0;
          asset.slice.canvasOffsetY = 0;
        }
      },
      `Gambar bagian "${repairPart.name}" dikembalikan persis seperti potongan awal dari sumber.`,
    );
  };

  const sampleColorAt = (srcPoint: Pt) => {
    const img = sourceImg?.key === sourceKey ? sourceImg.img : null;
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    try {
      const px = clamp(Math.floor(srcPoint.x), 0, srcW - 1);
      const py = clamp(Math.floor(srcPoint.y), 0, srcH - 1);
      const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(px, py, 1, 1).data;
      if (a < 16) {
        props.showNotice("Titik itu transparan di gambar sumber — ambil warna dari area yang ada gambarnya.");
        return;
      }
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      setBrushColor(hex);
      setRepairTool("cat");
      props.showNotice(`Warna ${hex} diambil dari gambar. Sekarang cat area lubang patch-nya.`);
    } catch {
      setError("Warna tidak bisa dibaca dari gambar ini. Pilih warna manual dari pemilih warna.");
    }
  };

  // ----- rig + preset --------------------------------------------------------------

  const buildRig = () => {
    setError("");
    let message = "";
    props.updateDoc((draft) => {
      message = buildRigFromParts(draft).message;
    });
    setRigMessage(message);
    props.showNotice("Pembuatan rig selesai — baca hasilnya di panel Rig & preset.");
  };

  const selectedPreset =
    ALL_PRESET_CLIPS.find((c) => c.id === presetId) ?? SIDE_PRESET_CLIPS[2];
  const presetCompat = selectedPreset
    ? presetCompatibility(doc, selectedPreset)
    : null;
  const missingPresetBones = presetCompat
    ? [...new Set([...presetCompat.missingEssential, ...presetCompat.missingTracks])]
    : [];

  const applyPreset = () => {
    if (!selectedPreset) return;
    let message = "";
    let applied = false;
    props.updateDoc((draft) => {
      const result = applyPresetClip(draft, selectedPreset);
      message = result.message;
      applied = result.clip !== null;
    });
    setRigMessage(
      applied
        ? `${message} Klik "Lihat animasi di stage" untuk memutarnya, atau Export dari toolbar stage.`
        : message,
    );
  };

  const completeRigAndApplyPreset = () => {
    if (!selectedPreset) return;
    let message = "";
    let applied = false;
    props.updateDoc((draft) => {
      const result = applyPresetAfterRigCompletion(draft, selectedPreset);
      message = result.message;
      applied = result.clip !== null;
    });
    setRigMessage(
      applied
        ? `${message} Klik "Lihat animasi di stage" untuk memutarnya.`
        : message,
    );
    props.showNotice(
      applied
        ? `Rig ${selectedPreset.view} dilengkapi dan preset ${selectedPreset.name} diterapkan.`
        : message,
    );
  };

  const chooseCharacterView = (view: "depan" | "samping") => {
    setCharacterView(view);
    setPresetId(
      view === "samping"
        ? (SIDE_PRESET_CLIPS[2]?.id ?? "")
        : (PRESET_CLIPS[2]?.id ?? ""),
    );
    const done = new Set(
      partsOfSource.map((p) => p.partRole).filter(Boolean) as PartRole[],
    );
    const order = view === "samping" ? SIDE_ROLE_ORDER : ROLE_ORDER;
    const nextRole = order.find((r) => !done.has(r));
    if (nextRole) {
      setRole(nextRole);
      setPartName(partRoleInfo(nextRole).label);
    }
  };

  // ----- pointer interaction ---------------------------------------------------------

  const eventScreen = (e: ReactPointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const zoomAt = (screen: Pt, factor: number) => {
    const src = screenToSrc(screen);
    const nextZoom = clamp(zoom * factor, 0.25, 10);
    const nextScale = fitScale * nextZoom;
    setZoom(nextZoom);
    setPan({
      x: screen.x - canvasSize.w / 2 - (src.x - srcW / 2) * nextScale,
      y: screen.y - canvasSize.h / 2 - (src.y - srcH / 2) * nextScale,
    });
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const screen = eventScreen(e);
    pointersRef.current.set(e.pointerId, screen);
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()] as [Pt, Pt];
      pinchRef.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      dragRef.current = null;
      return;
    }
    const src = clampSrc(screenToSrc(screen));
    setCursorSrc(src);

    if ((cutTool === "geser" && tab === "potong") || e.button === 1 || e.altKey) {
      dragRef.current = { kind: "pan", startScreen: screen, startSrc: src };
      return;
    }

    if (tab === "perbaiki") {
      if (!canRepair) {
        setError(repairRestriction ?? "Pilih bagian hasil potongan dengan gambar yang sudah termuat.");
        return;
      }
      if (repairTool === "ambil") {
        sampleColorAt(src);
        return;
      }
      paintingRef.current = true;
      paintSegment(src, src);
      dragRef.current = { kind: "paint", startScreen: screen, startSrc: src, lastSrc: src };
      return;
    }

    if (cutTool === "ai") {
      if (!recutPartId && e.button === 0) {
        dragRef.current = { kind: "ai-point", startScreen: screen, startSrc: src };
      }
      return;
    }

    if (cutTool === "kotak") {
      if (rect) {
        const corners: Pt[] = [
          { x: rect.x, y: rect.y },
          { x: rect.x + rect.width, y: rect.y },
          { x: rect.x, y: rect.y + rect.height },
          { x: rect.x + rect.width, y: rect.y + rect.height },
        ];
        const cornerIdx = corners.findIndex((c) => {
          const s = srcToScreen(c);
          return Math.hypot(s.x - screen.x, s.y - screen.y) <= 18;
        });
        if (cornerIdx >= 0) {
          dragRef.current = {
            kind: "rect-resize", startScreen: screen, startSrc: src,
            origRect: { ...rect }, corner: cornerIdx,
          };
          return;
        }
        if (
          src.x >= rect.x && src.x <= rect.x + rect.width &&
          src.y >= rect.y && src.y <= rect.y + rect.height
        ) {
          dragRef.current = {
            kind: "rect-move", startScreen: screen, startSrc: src,
            origRect: { ...rect },
          };
          return;
        }
      }
      setRect({ x: src.x, y: src.y, width: 0, height: 0 });
      dragRef.current = { kind: "rect-new", startScreen: screen, startSrc: src };
      return;
    }

    // Polygon tool.
    if (polygonClosed) {
      const vertexIdx = polygon.findIndex((p) => {
        const s = srcToScreen(p);
        return Math.hypot(s.x - screen.x, s.y - screen.y) <= 18;
      });
      if (vertexIdx >= 0) {
        dragRef.current = {
          kind: "vertex", startScreen: screen, startSrc: src, vertexIndex: vertexIdx,
        };
        return;
      }
      if (pointInPolygon(src, polygon)) {
        dragRef.current = {
          kind: "poly-move", startScreen: screen, startSrc: src,
          origPolygon: polygon.map((p) => ({ ...p })),
        };
        return;
      }
      setPolygon([src]);
      setPolygonClosed(false);
      dragRef.current = { kind: "lasso", startScreen: screen, startSrc: src };
      return;
    }
    if (polygon.length >= 3) {
      const first = srcToScreen(polygon[0] as Pt);
      if (Math.hypot(first.x - screen.x, first.y - screen.y) <= 18) {
        setPolygonClosed(true);
        return;
      }
    }
    setPolygon((prev) => [...prev, src]);
    dragRef.current = { kind: "lasso", startScreen: screen, startSrc: src };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const screen = eventScreen(e);
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, screen);
    }
    if (pinchRef.current && pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()] as [Pt, Pt];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (pinchRef.current.dist > 0) {
        zoomAt(mid, dist / pinchRef.current.dist);
      }
      setPan((p) => ({
        x: p.x + (mid.x - pinchRef.current!.mid.x),
        y: p.y + (mid.y - pinchRef.current!.mid.y),
      }));
      pinchRef.current = { dist, mid };
      return;
    }
    const src = clampSrc(screenToSrc(screen));
    setCursorSrc(src);
    const drag = dragRef.current;
    if (!drag) return;
    const dx = src.x - drag.startSrc.x;
    const dy = src.y - drag.startSrc.y;

    switch (drag.kind) {
      case "pan":
        setPan((p) => ({
          x: p.x + (screen.x - drag.startScreen.x),
          y: p.y + (screen.y - drag.startScreen.y),
        }));
        drag.startScreen = screen;
        break;
      case "rect-new":
        setRect({
          x: Math.min(drag.startSrc.x, src.x),
          y: Math.min(drag.startSrc.y, src.y),
          width: Math.abs(src.x - drag.startSrc.x),
          height: Math.abs(src.y - drag.startSrc.y),
        });
        break;
      case "rect-move": {
        const o = drag.origRect as SliceRect;
        setRect({
          ...o,
          x: clamp(o.x + dx, 0, Math.max(0, srcW - o.width)),
          y: clamp(o.y + dy, 0, Math.max(0, srcH - o.height)),
        });
        break;
      }
      case "rect-resize": {
        const o = drag.origRect as SliceRect;
        const corners: Pt[] = [
          { x: o.x, y: o.y },
          { x: o.x + o.width, y: o.y },
          { x: o.x, y: o.y + o.height },
          { x: o.x + o.width, y: o.y + o.height },
        ];
        const fixed = corners[3 - (drag.corner ?? 0)] as Pt;
        setRect({
          x: Math.min(fixed.x, src.x),
          y: Math.min(fixed.y, src.y),
          width: Math.max(4, Math.abs(src.x - fixed.x)),
          height: Math.max(4, Math.abs(src.y - fixed.y)),
        });
        break;
      }
      case "lasso":
        setPolygon((prev) => {
          const last = prev[prev.length - 1];
          if (!last) return prev;
          if (Math.hypot(src.x - last.x, src.y - last.y) < 10 / viewScale) return prev;
          return [...prev, src];
        });
        break;
      case "vertex":
        setPolygon((prev) =>
          prev.map((p, i) => (i === drag.vertexIndex ? src : p)),
        );
        break;
      case "poly-move": {
        const orig = drag.origPolygon ?? [];
        const xs = orig.map((p) => p.x);
        const ys = orig.map((p) => p.y);
        const cdx = clamp(dx, -Math.min(...xs), srcW - Math.max(...xs));
        const cdy = clamp(dy, -Math.min(...ys), srcH - Math.max(...ys));
        setPolygon(orig.map((p) => ({ x: p.x + cdx, y: p.y + cdy })));
        break;
      }
      case "paint":
        paintSegment(drag.lastSrc ?? src, src);
        drag.lastSrc = src;
        break;
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.kind === "ai-point" && e.type === "pointerup") {
      const screen = eventScreen(e);
      if (Math.hypot(screen.x - drag.startScreen.x, screen.y - drag.startScreen.y) > 8) return;
      const src = screenToSrc(screen);
      if (src.x >= 0 && src.x < srcW && src.y >= 0 && src.y < srcH) {
        setAiCoordinates({ x: String(Math.floor(src.x)), y: String(Math.floor(src.y)) });
        setAiPreview(null);
        setAiError("");
      }
    }
    if (drag?.kind === "paint") {
      paintingRef.current = false;
      const working = workingCanvasRef.current;
      if (working && repairPart && repairAsset) {
        commitWorkingCanvas(repairPart, repairAsset, working);
      }
    }
  };

  // ----- render -----------------------------------------------------------------

  const doneRoles = new Set(partsOfSource.map((p) => p.partRole).filter(Boolean));
  const sideMode =
    characterView === "samping" ||
    [...doneRoles].some((r) => r && partRoleInfo(r).group === "samping");
  const essentialRoles = sideMode ? SIDE_ESSENTIAL : FRONT_ESSENTIAL;
  const essentialDone = essentialRoles.filter((r) => doneRoles.has(r)).length;
  const bbox = selectionBBox();
  const boneNameOf = (part: Slot) =>
    part.boneId ? doc.bones.find((b) => b.id === part.boneId)?.name : null;

  const segBtn = (active: boolean) =>
    `min-h-9 flex-1 rounded-lg px-2 text-sm whitespace-nowrap ${
      active
        ? "bg-[var(--accent)] font-bold text-[var(--on-accent)]"
        : "bg-[var(--surface-2)] text-[var(--text)]"
    }`;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[var(--bg)] text-[var(--text)]"
      role="dialog"
      aria-modal="true"
      aria-label="Ruang potong gambar"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        aria-label="Impor gambar karakter utuh untuk dipotong"
        onChange={onSourceFile}
      />
      <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-2 pt-safe">
        <h2 className="text-base font-bold">Potong gambar</h2>
        <span className="hidden text-xs text-[var(--dim)] md:inline">
          1 Impor gambar utuh → 2 Potong per bagian + beri peran → 3 Buat rig →
          4 Terapkan preset → 5 Export
        </span>
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            aria-label="Undo"
            onClick={props.undo}
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
          >
            ↩ Undo
          </button>
          <button
            type="button"
            aria-label="Redo"
            onClick={props.redo}
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
          >
            ↪ Redo
          </button>
          <button
            type="button"
            onClick={() => props.onClose(false)}
            className="min-h-9 rounded-lg bg-[var(--teal)] px-4 text-sm font-bold text-[#04211c]"
          >
            Kembali ke stage
          </button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[minmax(0,1fr)]">
        {/* Canvas */}
        <section
          ref={wrapRef}
          className="relative min-h-[34dvh] flex-1 overflow-hidden bg-[var(--stage)] lg:h-full lg:min-h-0"
          aria-label="Kanvas potong gambar"
        >
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={
              source
                ? `Gambar sumber ${source.name}, ${srcW} kali ${srcH} piksel`
                : "Kanvas potong kosong"
            }
            className="absolute inset-0 touch-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={(e) => {
              zoomAt(eventScreen(e as unknown as ReactPointerEvent<HTMLCanvasElement>), e.deltaY < 0 ? 1.12 : 0.89);
            }}
            onDoubleClick={() => {
              if (tab === "potong" && cutTool === "polygon" && polygon.length >= 3) {
                setPolygonClosed(true);
              }
            }}
          />
          <div className="absolute top-2 left-2 flex gap-1.5" role="group" aria-label="Mode ruang potong">
            <button
              type="button"
              aria-label="Mode potong bagian"
              aria-pressed={tab === "potong"}
              onClick={() => setTab("potong")}
              className={`min-h-9 rounded-lg px-3 text-sm shadow ${tab === "potong" ? "bg-[var(--accent)] font-bold text-[var(--on-accent)]" : "bg-[var(--surface)] text-[var(--text)]"}`}
            >
              ✂ Potong
            </button>
            <button
              type="button"
              aria-label="Mode perbaiki bagian: patch dan rapikan tepi"
              aria-pressed={tab === "perbaiki"}
              onClick={() => setTab("perbaiki")}
              className={`min-h-9 rounded-lg px-3 text-sm shadow ${tab === "perbaiki" ? "bg-[var(--accent)] font-bold text-[var(--on-accent)]" : "bg-[var(--surface)] text-[var(--text)]"}`}
            >
              🖌 Perbaiki / patch
            </button>
          </div>
          <div className="absolute top-2 right-2 flex gap-1.5">
            <button
              type="button"
              aria-label="Perkecil tampilan"
              onClick={() => zoomAt({ x: canvasSize.w / 2, y: canvasSize.h / 2 }, 0.8)}
              className="min-h-9 min-w-9 rounded-lg bg-[var(--surface)] text-base shadow"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Tampilan pas layar"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="min-h-9 rounded-lg bg-[var(--surface)] px-2.5 text-sm shadow"
            >
              Pas {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Perbesar tampilan"
              onClick={() => zoomAt({ x: canvasSize.w / 2, y: canvasSize.h / 2 }, 1.25)}
              className="min-h-9 min-w-9 rounded-lg bg-[var(--surface)] text-base shadow"
            >
              +
            </button>
          </div>
          {!source && (
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)]/97 p-5 text-center shadow-2xl">
                <p className="text-lg font-bold">Mulai dari satu gambar utuh</p>
                <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
                  Impor gambar karakter utuh (PNG/JPG/WebP), lalu potong jadi
                  kepala, badan, lengan, dan kaki langsung di sini — tidak
                  perlu aplikasi lain. Gambar aslinya tersimpan dan tidak
                  diubah; hasil potongan jadi bagian terpisah yang posisinya
                  terdaftar persis seperti aslinya.
                </p>
                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-xl bg-[var(--accent)] px-4 py-3 font-bold text-[var(--on-accent)]"
                  >
                    Impor gambar karakter utuh
                  </button>
                  <button
                    type="button"
                    onClick={() => void importSampleWhole()}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold"
                  >
                    Coba pakai karakter utuh contoh (depan)
                  </button>
                  <button
                    type="button"
                    onClick={() => void importSampleWhole("samping")}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-semibold"
                  >
                    Coba pakai karakter samping utuh contoh (profil)
                  </button>
                </div>
              </div>
            </div>
          )}
          {source && (
            <p className="pointer-events-none absolute bottom-2 left-2 max-w-[92%] rounded-md bg-black/55 px-2 py-1 text-[11px] leading-snug text-white/90">
              {tab === "perbaiki"
                ? "Seret untuk mengecat/menghapus pada bagian terpilih. Cubit dua jari atau roda mouse untuk zoom."
                : cutTool === "ai"
                  ? "Klik atau ketuk di dalam bagian yang ingin dipotong, lalu buat pratinjau masker AI."
                  : cutTool === "kotak"
                    ? "Seret membuat kotak; seret sudut untuk mengubah ukuran, seret tengah untuk memindah."
                    : cutTool === "polygon"
                      ? polygonClosed
                        ? "Polygon tertutup. Seret titik untuk menyesuaikan, seret tengah untuk memindah, atau klik di luar untuk seleksi baru."
                        : "Klik titik mengelilingi bagian tubuh, atau seret sebagai lasso. Klik titik pertama (hijau) / klik dua kali untuk menutup."
                      : "Seret untuk menggeser tampilan. Cubit dua jari atau roda mouse untuk zoom."}
            </p>
          )}
        </section>

        {/* Side panel */}
        <aside
          className="flex max-h-[56dvh] min-h-0 w-full flex-col gap-4 overflow-y-auto border-t border-[var(--border)] bg-[var(--surface)] p-3 pb-safe lg:h-full lg:max-h-full lg:border-t-0 lg:border-l"
          aria-label="Panel potong gambar"
        >
          <ol className="rounded-xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--dim)]">
            <li><strong className="text-[var(--text)]">1.</strong> Impor satu gambar karakter utuh.</li>
            <li><strong className="text-[var(--text)]">2.</strong> Potong tiap bagian (Kotak, Polygon, atau Potong AI) dan beri peran.</li>
            <li><strong className="text-[var(--text)]">3.</strong> Klik "Buat rig dari bagian".</li>
            <li><strong className="text-[var(--text)]">4.</strong> Terapkan clip preset, putar di stage.</li>
            <li><strong className="text-[var(--text)]">5.</strong> Export PNG sequence dari toolbar stage.</li>
          </ol>

          {busy && (
            <p role="status" className="text-sm text-[var(--accent)]">{busy}</p>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-[var(--coral)]/15 p-3 text-sm text-[var(--coral)]">
              {error}
            </p>
          )}

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-widest text-[var(--dim)] uppercase">
              Gambar sumber
            </h3>
            {sources.length > 0 && (
              <select
                aria-label="Gambar sumber aktif"
                value={source?.id ?? ""}
                onChange={(e) => {
                  setSourceId(e.target.value);
                  setRect(null);
                  setPolygon([]);
                  setPolygonClosed(false);
                  setRecutPartId(null);
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-sm"
              >
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            {sourceAsset && (
              <p className="text-xs text-[var(--dim)]">
                {sourceAsset.width}×{sourceAsset.height}px · {partsOfSource.length} bagian
                sudah dipotong · gambar asli tidak diubah oleh pemotongan
                (non-destruktif), jadi potong ulang selalu dari sumber yang sama.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-9 flex-1 rounded-lg bg-[var(--accent)] px-3 text-sm font-bold text-[var(--on-accent)]"
              >
                Impor gambar utuh
              </button>
              <button
                type="button"
                onClick={() => void importSampleWhole()}
                className="min-h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-semibold"
              >
                Karakter contoh utuh (depan)
              </button>
              <button
                type="button"
                onClick={() => void importSampleWhole("samping")}
                className="min-h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-semibold"
              >
                Karakter samping utuh (profil)
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--dim)]">
              Karakter profil menghadap kanan dipotong dengan peran samping
              (Paha/Betis/Kaki-sepatu dan Lengan/Tangan dekat-jauh); rig-nya
              punya lutut dan pergelangan, preset Berjalan/Berlari samping
              langsung bisa diterapkan, dan Balik arah di stage membuatnya
              menghadap kiri.
            </p>
            <div>
              <p className="mb-1.5 text-xs font-semibold">Karakter ini tampak:</p>
              <div
                className="flex gap-1.5"
                role="group"
                aria-label="Arah karakter yang dipotong"
              >
                <button
                  type="button"
                  aria-label="Karakter tampak depan"
                  aria-pressed={characterView === "depan"}
                  onClick={() => chooseCharacterView("depan")}
                  className={segBtn(characterView === "depan")}
                >
                  Depan
                </button>
                <button
                  type="button"
                  aria-label="Karakter tampak samping profil menghadap kanan"
                  aria-pressed={characterView === "samping"}
                  onClick={() => chooseCharacterView("samping")}
                  className={segBtn(characterView === "samping")}
                >
                  Samping (profil kanan)
                </button>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--dim)]">
                {characterView === "samping"
                  ? "Mode Samping: saran peran berikutnya adalah Paha/Betis/Kaki-sepatu dan Lengan/Tangan dekat-jauh, dan preset Berjalan (samping) dipilih otomatis."
                  : "Mode Depan: saran peran berikutnya adalah Lengan/Tangan/Kaki kanan-kiri, dan preset Berjalan (depan) dipilih otomatis. Preset Samping tetap bisa diterapkan lewat tombol Lengkapi rig samping."}
              </p>
            </div>
          </section>

          {tab === "potong" && source && (
            <section className="flex flex-col gap-3">
              <h3 className="text-xs font-bold tracking-widest text-[var(--dim)] uppercase">
                Potong bagian ({essentialDone}/{essentialRoles.length} peran inti
                {sideMode ? " samping" : ""})
              </h3>
              {recutPartId && (
                <div className="rounded-lg border border-[var(--teal)] bg-[var(--teal)]/10 p-2.5 text-xs">
                  {recutRestriction ?? "Mode potong ulang: hasil potongan akan menggantikan bagian yang dipilih, bone dan posisinya dipertahankan."}
                  <button
                    type="button"
                    onClick={() => setRecutPartId(null)}
                    className="ml-2 font-bold text-[var(--teal)] underline"
                  >
                    Batalkan potong ulang
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Alat potong">
                <button type="button" aria-label="Alat crop kotak" aria-pressed={cutTool === "kotak"} onClick={() => setCutTool("kotak")} className={segBtn(cutTool === "kotak")}>
                  ▭ Kotak
                </button>
                <button type="button" aria-label="Alat seleksi polygon lasso" aria-pressed={cutTool === "polygon"} onClick={() => setCutTool("polygon")} className={segBtn(cutTool === "polygon")}>
                  ⬠ Polygon
                </button>
                <button type="button" aria-label="Alat geser tampilan" aria-pressed={cutTool === "geser"} onClick={() => setCutTool("geser")} className={segBtn(cutTool === "geser")}>
                  ✋ Geser
                </button>
                <button
                  type="button"
                  aria-pressed={cutTool === "ai"}
                  disabled={!!recutPartId}
                  title={recutPartId ? "Potong AI hanya untuk bagian baru." : undefined}
                  onClick={() => setCutTool("ai")}
                  className={`${segBtn(cutTool === "ai")} disabled:opacity-40`}
                >
                  Potong AI
                </button>
              </div>
              {cutTool === "ai" && (
                <fieldset className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5">
                  <legend className="px-1 text-xs font-bold">Segmentasi dengan titik</legend>
                  <p className="text-xs text-[var(--dim)]">
                    Unduhan opsional: model MagicTouch (~31 MB) dari Google dan runtime MediaPipe dari jsDelivr.
                    Gambar diproses di browser ini dan tidak diunggah.
                  </p>
                  {aiModel !== "ready" && (
                    <button
                      type="button"
                      disabled={aiModel === "loading"}
                      onClick={() => void loadAiModel()}
                      className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-semibold disabled:opacity-40"
                    >
                      {aiModelError ? "Coba unduh model AI lagi" : "Unduh model AI"}
                    </button>
                  )}
                  {aiModel === "loading" && <p role="status" className="text-xs">Mengunduh dan menyiapkan model AI…</p>}
                  {aiModel === "ready" && <p role="status" className="text-xs">Model AI siap digunakan di browser.</p>}
                  {aiModelError && <p role="alert" className="text-xs text-[var(--coral)]">{aiModelError}</p>}
                  <p className="text-xs text-[var(--dim)]">
                    Klik di dalam objek atau isi koordinat piksel gambar sumber, lalu periksa hasilnya sebelum membuat bagian baru.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["x", "y"] as const).map((axis) => (
                      <label key={axis} className="flex flex-col gap-1 text-xs text-[var(--dim)]">
                        Titik AI {axis.toUpperCase()}
                        <input
                          type="number"
                          min={0}
                          max={(axis === "x" ? srcW : srcH) - 1}
                          step={1}
                          value={aiCoordinates[axis]}
                          onChange={(e) => {
                            setAiCoordinates({ ...aiCoordinates, [axis]: e.target.value });
                            setAiPreview(null);
                            setAiError("");
                          }}
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)]"
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={aiModel !== "ready" || !validAiPoint || sourceImg?.key !== sourceKey || !!busy}
                    onClick={previewAiCut}
                    className="min-h-9 rounded-lg border border-[var(--teal)] px-3 text-sm font-semibold text-[var(--teal)] disabled:opacity-40"
                  >
                    Pratinjau masker AI
                  </button>
                  {aiError && <p role="alert" className="text-xs text-[var(--coral)]">{aiError}</p>}
                </fieldset>
              )}
              <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                <input
                  type="checkbox"
                  aria-label="Tampilkan garis bagian yang sudah dipotong"
                  checked={showParts}
                  onChange={(e) => setShowParts(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Tampilkan bagian yang sudah dipotong
              </label>

              <div>
                <p className="mb-1.5 text-xs text-[var(--dim)]">Peran bagian ini</p>
                {(
                  characterView === "samping"
                    ? ([
                        ["umum", "Umum"],
                        ["samping", "Peran Samping — profil kanan (dekat/jauh)"],
                        ["depan", "Peran Depan — kanan/kiri"],
                      ] as const)
                    : ([
                        ["umum", "Umum"],
                        ["depan", "Peran Depan — kanan/kiri"],
                        ["samping", "Peran Samping — profil kanan (dekat/jauh)"],
                      ] as const)
                ).map(([group, groupLabel]) => (
                  <div key={group} className="mb-2">
                    <p className="mb-1 text-[11px] font-semibold text-[var(--dim)]">
                      {groupLabel}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {PART_ROLES.filter((info) => info.group === group).map((info) => {
                    const done = doneRoles.has(info.id);
                    return (
                      <button
                        key={info.id}
                        type="button"
                        aria-label={`Peran ${info.label}${done ? " (sudah dipotong)" : ""}`}
                        aria-pressed={role === info.id}
                        onClick={() => {
                          setRole(info.id);
                          if (info.group === "samping" || info.group === "depan") {
                            setCharacterView(info.group);
                          }
                          if (
                            partName.trim() === "" ||
                            PART_ROLES.some((r) => r.label === partName.trim())
                          ) {
                            setPartName(info.label);
                          }
                        }}
                        className={`min-h-9 rounded-lg border px-2.5 text-xs ${
                          role === info.id
                            ? "border-[var(--accent)] bg-[var(--accent)] font-bold text-[var(--on-accent)]"
                            : done
                              ? "border-[var(--teal)]/60 bg-[var(--surface-2)] text-[var(--teal)]"
                              : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]"
                        }`}
                      >
                          {done ? "✓ " : ""}{info.label}
                        </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <p className="mt-1.5 text-[11px] text-[var(--dim)]">
                  {partRoleInfo(role).hint} Pivot awal otomatis, tetap bisa
                  diubah nanti di stage dengan alat Pivot.
                </p>
              </div>

              <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
                <span>Nama bagian</span>
                <input
                  maxLength={200}
                  aria-label="Nama bagian hasil potongan"
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm text-[var(--text)]"
                />
              </label>

              <p className="text-xs text-[var(--dim)]" role="status">
                {cutTool === "ai"
                  ? bbox
                    ? `Pratinjau masker AI ${bbox.width}×${bbox.height}px siap. Konfirmasi untuk membuat PNG transparan sebagai bagian baru.`
                    : `Pilih titik di dalam gambar (X: 0–${srcW - 1}, Y: 0–${srcH - 1}).`
                  : cutTool === "kotak"
                    ? rect && rect.width >= 4
                      ? `Kotak ${Math.round(rect.width)}×${Math.round(rect.height)}px di (${Math.round(rect.x)}, ${Math.round(rect.y)}).`
                      : "Belum ada kotak. Seret di gambar."
                    : cutTool === "geser"
                      ? "Pilih Kotak, Polygon, atau Potong AI untuk memotong."
                      : polygon.length === 0
                        ? "Belum ada titik polygon. Klik mengelilingi bagian tubuh."
                        : polygonClosed
                          ? `Polygon tertutup, ${polygon.length} titik${bbox ? `, area ${bbox.width}×${bbox.height}px` : ""}. Hasilnya mask transparan mengikuti bentuk polygon.`
                          : `${polygon.length} titik. Tutup polygon untuk menyelesaikan seleksi.`}
              </p>
              {cutTool === "kotak" && (
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ["Seleksi X", rect?.x ?? 0, (v: number) =>
                        setRect({ x: clamp(v, 0, srcW), y: rect?.y ?? 0, width: rect?.width ?? 100, height: rect?.height ?? 100 })],
                      ["Seleksi Y", rect?.y ?? 0, (v: number) =>
                        setRect({ x: rect?.x ?? 0, y: clamp(v, 0, srcH), width: rect?.width ?? 100, height: rect?.height ?? 100 })],
                      ["Lebar seleksi", rect?.width ?? 0, (v: number) =>
                        setRect({ x: rect?.x ?? 0, y: rect?.y ?? 0, width: clamp(v, 0, srcW), height: rect?.height ?? 100 })],
                      ["Tinggi seleksi", rect?.height ?? 0, (v: number) =>
                        setRect({ x: rect?.x ?? 0, y: rect?.y ?? 0, width: rect?.width ?? 100, height: clamp(v, 0, srcH) })],
                    ] as [string, number, (v: number) => void][]
                  ).map(([label, value, apply]) => (
                    <label key={label} className="flex flex-col gap-1 text-[11px] text-[var(--dim)]">
                      {label}
                      <input
                        aria-label={label}
                        type="number"
                        value={Math.round(value)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) apply(v);
                        }}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1.5 text-sm text-[var(--text)]"
                      />
                    </label>
                  ))}
                  <p className="col-span-4 text-[11px] text-[var(--dim)]">
                    Koordinat piksel gambar sumber, untuk crop yang presisi
                    tanpa seret.
                  </p>
                </div>
              )}
              {cutTool === "polygon" && !polygonClosed && (
                <div className="flex items-end gap-1.5">
                  <label className="flex flex-1 flex-col gap-1 text-[11px] text-[var(--dim)]">
                    Titik X
                    <input
                      aria-label="Titik polygon X"
                      type="number"
                      value={pointX}
                      onChange={(e) => setPointX(Number(e.target.value) || 0)}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1.5 text-sm text-[var(--text)]"
                    />
                  </label>
                  <label className="flex flex-1 flex-col gap-1 text-[11px] text-[var(--dim)]">
                    Titik Y
                    <input
                      aria-label="Titik polygon Y"
                      type="number"
                      value={pointY}
                      onChange={(e) => setPointY(Number(e.target.value) || 0)}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1.5 text-sm text-[var(--text)]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPolygon((prev) => [
                        ...prev,
                        { x: clamp(pointX, 0, srcW), y: clamp(pointY, 0, srcH) },
                      ])
                    }
                    className="min-h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-sm font-semibold"
                  >
                    Tambah titik
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {cutTool === "polygon" && !polygonClosed && polygon.length >= 3 && (
                  <button
                    type="button"
                    onClick={() => setPolygonClosed(true)}
                    className="min-h-9 rounded-lg border border-[var(--teal)] px-3 text-sm font-semibold text-[var(--teal)]"
                  >
                    Tutup polygon
                  </button>
                )}
                {cutTool === "polygon" && polygon.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (polygonClosed) setPolygonClosed(false);
                      else setPolygon((prev) => prev.slice(0, -1));
                    }}
                    className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                  >
                    {polygonClosed ? "Buka polygon" : "Hapus titik terakhir"}
                  </button>
                )}
                {cutTool === "ai" && currentAiCut && (
                  <button
                    type="button"
                    onClick={() => setAiPreview(null)}
                    className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                  >
                    Batalkan pratinjau masker AI
                  </button>
                )}
                {cutTool !== "ai" && (rect || polygon.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setRect(null);
                      setPolygon([]);
                      setPolygonClosed(false);
                    }}
                    className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                  >
                    Batalkan seleksi
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={!bbox || !!busy || !!recutRestriction}
                onClick={() => void createPart()}
                className="rounded-xl bg-[var(--accent)] px-4 py-3 font-bold text-[var(--on-accent)] disabled:opacity-40"
              >
                {recutPartId
                  ? "Ganti bagian ini dengan potongan baru"
                  : cutTool === "ai"
                    ? `Konfirmasi masker AI: ${partName.trim() || partRoleInfo(role).label}`
                    : `Jadikan bagian: ${partName.trim() || partRoleInfo(role).label}`}
              </button>
            </section>
          )}

          {tab === "perbaiki" && (
            <section className="flex flex-col gap-3">
              <h3 className="text-xs font-bold tracking-widest text-[var(--dim)] uppercase">
                Patch & rapikan tepi
              </h3>
              <p className="text-xs leading-relaxed text-[var(--dim)]">
                Setelah lengan dipotong, bagian badan di bawahnya bisa berlubang
                saat lengan bergerak. Tutup lubang itu manual di sini: pilih
                bagian bawahnya (mis. Badan), ambil warna dari gambar, lalu cat
                area lubangnya. Ini pengecatan manual, bukan rekonstruksi
                otomatis — hasilnya sebaik cat yang kamu sapukan. Penghapus
                merapikan sisa background/tepi kasar; "Pulihkan" mengembalikan
                piksel asli dari sumber.
              </p>
              {parts.length === 0 ? (
                <p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs text-[var(--dim)]">
                  Belum ada bagian hasil potongan. Potong dulu di tab Potong.
                </p>
              ) : (
                <>
                  <label className="flex flex-col gap-1 text-xs text-[var(--dim)]">
                    <span>Bagian yang diperbaiki</span>
                    <select
                      aria-label="Bagian yang diperbaiki"
                      value={repairPart?.id ?? ""}
                      onChange={(e) => {
                        setRepairPartId(e.target.value);
                        const part = parts.find((p) => p.id === e.target.value);
                        if (part?.sourceId) setSourceId(part.sourceId);
                      }}
                      className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-sm text-[var(--text)]"
                    >
                      {parts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.partRole ? ` · ${partRoleInfo(p.partRole).label}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  {repairRestriction && <p className="text-xs text-[var(--dim)]">{repairRestriction}</p>}
                  <fieldset disabled={!canRepair} className="flex flex-col gap-3 disabled:opacity-50">
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Alat perbaiki">
                      <button type="button" aria-label="Alat penghapus tepi" aria-pressed={repairTool === "hapus"} onClick={() => setRepairTool("hapus")} className={segBtn(repairTool === "hapus")}>
                        ⌫ Hapus
                      </button>
                      <button type="button" aria-label="Alat pulihkan piksel dari sumber" aria-pressed={repairTool === "pulihkan"} onClick={() => setRepairTool("pulihkan")} className={segBtn(repairTool === "pulihkan")}>
                        ↺ Pulihkan
                      </button>
                      <button type="button" aria-label="Alat cat patch warna" aria-pressed={repairTool === "cat"} onClick={() => setRepairTool("cat")} className={segBtn(repairTool === "cat")}>
                        🖌 Cat patch
                      </button>
                      <button type="button" aria-label="Alat ambil warna dari gambar" aria-pressed={repairTool === "ambil"} onClick={() => setRepairTool("ambil")} className={segBtn(repairTool === "ambil")}>
                        💧 Ambil warna
                      </button>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                      Ukuran kuas
                      <input
                        aria-label="Ukuran kuas perbaiki"
                        type="range"
                        min={6}
                        max={160}
                        step={2}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                        className="flex-1 accent-[var(--accent)]"
                      />
                      <span className="font-mono">{brushSize}px</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                      Warna cat
                      <input
                        aria-label="Warna cat patch"
                        type="color"
                        value={brushColor}
                        onChange={(e) => {
                          setBrushColor(e.target.value);
                          setRepairTool("cat");
                        }}
                        className="h-10 w-14 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1"
                      />
                      <span className="font-mono">{brushColor}</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={expandRepairCanvas}
                        disabled={!!busy}
                        className="min-h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-semibold disabled:opacity-40"
                      >
                        Perluas kanvas bagian
                      </button>
                      <button
                        type="button"
                        onClick={resetRepairFromSource}
                        disabled={!!busy || repairAsset?.slice?.kind === "mask"}
                        className="min-h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-semibold disabled:opacity-40"
                      >
                        Kembalikan dari sumber
                      </button>
                    </div>
                    {repairAsset?.slice?.kind === "mask" && (
                      <p className="text-[11px] text-[var(--dim)]">
                        Masker AI tidak bisa dikembalikan dari sumber. Gunakan Undo untuk membatalkan perbaikan.
                      </p>
                    )}
                    <p className="text-[11px] leading-relaxed text-[var(--dim)]">
                      Perluas kanvas bila lubang patch berada di luar area
                      potongan awal. Setiap sapuan tersimpan otomatis dan bisa
                      di-undo (tombol Undo di atas / Ctrl+Z).
                    </p>
                  </fieldset>
                </>
              )}
            </section>
          )}

          <section className="flex flex-col gap-2 rounded-xl bg-[var(--surface-2)] p-3">
            <h3 className="text-xs font-bold tracking-widest text-[var(--dim)] uppercase">
              Rig & preset
            </h3>
            <p className="text-xs leading-relaxed text-[var(--dim)]">
              Membuat hierarki bone standar dari posisi bagian berperan dan
              memasangnya tanpa menggeser gambar. Peran Depan: Root →
              Pinggul → Dada → Kepala/Lengan/Tangan/Kaki kanan-kiri. Peran
              Samping: rantai dekat-jauh dengan siku, pergelangan tangan,
              lutut, dan pergelangan kaki — nama bone-nya persis yang
              dibutuhkan preset Samping. Bone standar yang sudah ada
              dipakai ulang, tidak diduplikat; konflik dilaporkan apa adanya.
              Bila ada peran yang belum dipotong atau rig lama belum punya
              bone-nya, tombol Lengkapi rig membuat/memecah bone yang
              kurang lalu preset langsung diterapkan.
            </p>
            <button
              type="button"
              onClick={buildRig}
              disabled={parts.length === 0}
              className="rounded-xl bg-[var(--teal)] px-4 py-3 font-bold text-[#04211c] disabled:opacity-40"
            >
              Buat rig dari bagian
            </button>
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Clip preset Depan atau Samping untuk diterapkan"
                value={presetId}
                onChange={(e) => {
                  setPresetId(e.target.value);
                  setRigMessage("");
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
              <button
                type="button"
                onClick={applyPreset}
                className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-semibold"
              >
                Terapkan preset
              </button>
            </div>
            {selectedPreset && missingPresetBones.length > 0 && (
              <div className="rounded-lg border border-[var(--accent)]/60 bg-[var(--bg)] p-2.5">
                <p className="text-xs leading-relaxed">
                  Rig ini belum punya bone{" "}
                  <strong>
                    {missingPresetBones
                      .map((role) => BONE_ROLE_LABELS[role])
                      .join(", ")}
                  </strong>{" "}
                  untuk preset {selectedPreset.view === "samping" ? "Samping" : "Depan"}.
                  Lengkapi sekarang — bagian hasil potongan yang sudah ada
                  dibuatkan rig-nya, bone lama dipetakan, yang kurang
                  dibuat, lalu preset {selectedPreset.name} langsung
                  diterapkan tanpa menghapus aset, slot, atau clip lama.
                </p>
                <button
                  type="button"
                  aria-label={`Lengkapi rig ${selectedPreset.view} dan terapkan preset ${selectedPreset.name}`}
                  onClick={completeRigAndApplyPreset}
                  className="mt-2 min-h-10 w-full rounded-lg bg-[var(--teal)] px-3 text-sm font-bold text-[#04211c]"
                >
                  Lengkapi rig {selectedPreset.view} &amp; terapkan
                </button>
              </div>
            )}
            {rigMessage && (
              <p role="status" className="rounded-lg bg-[var(--bg)] p-2.5 text-xs leading-relaxed">
                {rigMessage}
              </p>
            )}
            <button
              type="button"
              onClick={() => props.onClose(true)}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-semibold"
            >
              Lihat animasi di stage ▶
            </button>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-bold tracking-widest text-[var(--dim)] uppercase">
              Bagian hasil potongan ({parts.length})
            </h3>
            {parts.length === 0 && (
              <p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs text-[var(--dim)]">
                Belum ada. Impor gambar utuh, lalu potong kepala, badan,
                lengan, dan kaki satu per satu.
              </p>
            )}
            {parts.map((part) => {
              const asset = partImageAsset(doc, part);
              const editRestriction = sliceEditRestriction(part, meshTextures);
              const thumb = asset?.blobKey ? assetUrls[asset.blobKey] : null;
              const boneName = boneNameOf(part);
              return (
                <div
                  key={part.id}
                  className="flex gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 p-2.5"
                >
                  <div className="checkerboard flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={`Bagian ${part.name}`}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] text-[var(--dim)]">memuat…</span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <input
                      maxLength={200}
                      aria-label={`Nama bagian ${part.name}`}
                      value={part.name}
                      onFocus={props.beginGesture}
                      onBlur={props.endGesture}
                      onChange={(e) =>
                        props.updateDoc((draft) => {
                          const s = draft.slots.find((x) => x.id === part.id);
                          if (s) s.name = e.target.value;
                        }, false)
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm font-medium"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`Peran bagian ${part.name}`}
                        value={part.partRole ?? "lainnya"}
                        onChange={(e) =>
                          props.updateDoc((draft) => {
                            const s = draft.slots.find((x) => x.id === part.id);
                            if (s) s.partRole = e.target.value as PartRole;
                          })
                        }
                        className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1.5 text-xs"
                      >
                        {PART_ROLES.map((info) => (
                          <option key={info.id} value={info.id}>
                            {info.label}
                          </option>
                        ))}
                      </select>
                      <span
                        className={`rounded-md px-1.5 py-1 text-[11px] font-semibold ${
                          boneName
                            ? "bg-[var(--teal)]/15 text-[var(--teal)]"
                            : "bg-[var(--coral)]/15 text-[var(--coral)]"
                        }`}
                      >
                        {boneName ? `Bone: ${boneName}` : "Belum ada bone"}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        aria-label={`Perbaiki bagian ${part.name}`}
                        disabled={!!editRestriction}
                        title={editRestriction}
                        onClick={() => {
                          setRepairPartId(part.id);
                          if (part.sourceId) setSourceId(part.sourceId);
                          setTab("perbaiki");
                        }}
                        className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold disabled:opacity-40"
                      >
                        Perbaiki
                      </button>
                      <button
                        type="button"
                        aria-label={`Potong ulang bagian ${part.name}`}
                        disabled={!!editRestriction}
                        title={editRestriction}
                        onClick={() => startRecut(part)}
                        className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold disabled:opacity-40"
                      >
                        Potong ulang
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus bagian ${part.name}`}
                        onClick={() => props.onDeletePart(part)}
                        className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--coral)]"
                      >
                        Hapus
                      </button>
                    </div>
                    {editRestriction && <p className="text-[11px] text-[var(--dim)]">{editRestriction}</p>}
                  </div>
                </div>
              );
            })}
          </section>

          <p className="text-[11px] leading-relaxed text-[var(--dim)]">
            Di luar MVP-1: segmentasi AI / auto-rigging, penghapus background
            otomatis, mesh, dan scene/kamera/audio. IK dua tulang tersedia
            di stage dalam Mode Pose. Potongan, patch, dan
            rig tersimpan otomatis dan tetap utuh setelah refresh; export PNG
            sequence memakai evaluator yang sama dengan preview.
          </p>
        </aside>
      </main>
    </div>
  );
}
