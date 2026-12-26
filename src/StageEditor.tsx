import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction, type RefObject, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { activeClip, cloneDoc, MAX_IK_COORD, uid, type Bone, type Clip, type IKPoint, type MeshPoint, type ProjectDoc, type Slot } from "./model";
import { boneLocalAt, boneWorldPoses, effectiveSequenceFrames, effectiveSpriteAssetId, evaluate, meshOffsetsAt, meshWorldBasis, restBoneWorldPoses, rotatePoint, sampleIKTarget, sequenceAt, slotWorld, slotTransformAt, type DrawItem } from "./animationEvaluator";
import { drawArtworkReference, drawScene, type ImageSource } from "./canvasRenderer";
import { analyzeSilhouette, type SilhouetteAnalysis } from "./visualQa";
import { applyTwoBoneIKPose, ensureIKTargetKey, resolveTwoBoneIKChain } from "./inverseKinematics";
import { distanceToSegment, pointerToStageDocument, stageBackingScale, zoomStageAtPoint } from "./stageViewport";
import { ensureKey, ensureSlotTransformKey } from "./editorKeyframes";
import { ToolButton } from "./editorControls";
import type { Mode, Selection, Tool } from "./editorTypes";
import { CelEditor, type StageCelEdit } from "./CelEditor";
import { useCelPainter } from "./useCelPainter";
import { meshPointDelta } from "./mesh";
import { meshContainsPoint, meshSlot, moveMeshVertex, paintMeshWeights } from "./stageMeshEditing";
import type { MeshEditSettings } from "./MeshInspector";
import { applyCameraTransform, cameraAt, cameraToWorld, DEFAULT_CAMERA } from "./sceneCamera";

function imagePoint(item: ReturnType<typeof evaluate>[number], point: { x: number; y: number }) {
  const local = rotatePoint(point.x - item.x, point.y - item.y, -item.rotation);
  const exposure = item.sequenceIndex === null ? undefined : item.sequenceFrames?.[item.sequenceIndex];
  return {
    x: local.x / (item.slot.scaleX || 1) + item.slot.pivotX * item.asset.width - (exposure?.offsetX ?? 0),
    y: local.y / (item.slot.scaleY || 1) + item.slot.pivotY * item.asset.height - (exposure?.offsetY ?? 0),
  };
}

interface DragState {
  kind: "slot-move" | "slot-rotate" | "bone-move" | "bone-rotate" | "pivot" | "ik-target";
  id: string;
  frame?: number;
  startPoint: { x: number; y: number };
  startDoc: ProjectDoc;
  ikKeyIds?: { upper: string; lower: string };
  center: { x: number; y: number };
  startAngle: number;
  parentRotation: number;
  boneRotation: number;
}

type ConstraintDrag = {
  pointerId: number;
  projectId: string | null;
  clipId: string;
  frame: number;
  lowerBoneId: string;
  control: "target" | "pole";
  grabOffset: IKPoint;
  startDoc: ProjectDoc;
};

function moveConstraintControl(doc: ProjectDoc, drag: ConstraintDrag, pointer: IKPoint): ProjectDoc {
  const clipIndex = doc.clips.findIndex((clip) => clip.id === drag.clipId);
  const clip = doc.clips[clipIndex];
  const tracks = clip?.ikTracks;
  const index = tracks?.findIndex((track) => track.lowerBoneId === drag.lowerBoneId) ?? -1;
  const source = tracks?.[index];
  if (!clip || !tracks || !source || drag.frame >= clip.duration) return doc;
  const clamp = (value: number) => Math.min(MAX_IK_COORD, Math.max(-MAX_IK_COORD, value));
  const value = { x: clamp(pointer.x + drag.grabOffset.x), y: clamp(pointer.y + drag.grabOffset.y) };
  const keyIndex = source.keys.findIndex((key) => key.frame === drag.frame);
  const oldKey = source.keys[keyIndex];
  if (oldKey?.[drag.control]?.x === value.x && oldKey[drag.control]?.y === value.y) return doc;

  const track = { ...source, keys: source.keys.slice() };
  if (oldKey) track.keys[keyIndex] = { ...oldKey, [drag.control]: value };
  else ensureIKTargetKey(track, clip, drag.frame)[drag.control] = value;
  const ikTracks = tracks.slice();
  ikTracks[index] = track;
  const clips = doc.clips.slice();
  clips[clipIndex] = { ...clip, ikTracks };
  return { ...doc, clips };
}

function drawIKHandle(ctx: CanvasRenderingContext2D, point: IKPoint, unit: number, pole = false) {
  const { x, y } = point;
  const radius = 9 * unit;
  const tint = pole ? "#2dd4bf" : "#f5b83d";
  ctx.strokeStyle = tint;
  ctx.fillStyle = pole ? "rgba(45,212,191,0.22)" : "rgba(245,184,61,0.22)";
  ctx.lineWidth = 2 * unit;
  ctx.beginPath();
  if (pole) {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
  } else {
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  if (!pole) {
    ctx.beginPath();
    ctx.moveTo(x - radius * 1.5, y);
    ctx.lineTo(x + radius * 1.5, y);
    ctx.moveTo(x, y - radius * 1.5);
    ctx.lineTo(x, y + radius * 1.5);
    ctx.stroke();
  }
}

type MeshDrag = {
  pointerId: number;
  projectId: string | null;
  slotId: string;
  startDoc: ProjectDoc;
} & (
  | { kind: "vertex"; index: number; startPointer: MeshPoint; startPosition: MeshPoint;
      basis: ReturnType<typeof meshWorldBasis>; pose?: { clipId: string; frame: number } }
  | { kind: "weights"; points: readonly MeshPoint[]; lastPoint: MeshPoint; radius: number;
      boneId: string; weight: number; visited: Set<number> }
);

function drawMeshControls(
  ctx: CanvasRenderingContext2D, item: DrawItem, settings: MeshEditSettings,
  unit: number, mirrorX: (x: number) => number, painting: boolean,
) {
  if (!item.mesh || !meshSlot(item.slot)) return;
  const points = item.mesh;
  const { vertices, triangles } = item.slot.attachment;
  ctx.save();
  ctx.lineWidth = unit;
  ctx.strokeStyle = "rgba(45,212,191,0.85)";
  ctx.beginPath();
  for (const [a, b, c] of triangles) {
    const p = points[a], q = points[b], r = points[c];
    if (!p || !q || !r) continue;
    ctx.moveTo(mirrorX(p.x), p.y);
    ctx.lineTo(mirrorX(q.x), q.y);
    ctx.lineTo(mirrorX(r.x), r.y);
    ctx.closePath();
  }
  ctx.stroke();
  points.forEach((point, index) => {
    const weight = painting ? vertices[index]?.weights.find((entry) => entry.boneId === settings.paintBoneId)?.weight ?? 0 : 0;
    const selected = index === settings.vertex && !painting;
    ctx.fillStyle = painting ? `rgba(245,184,61,${0.25 + 0.75 * weight})` : selected ? "#f5b83d" : "#2dd4bf";
    ctx.beginPath();
    ctx.arc(mirrorX(point.x), point.y, (selected || weight > 0 && painting ? 5 : 3) * unit, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

type StageEditorProps = {
  activeId: string | null;
  doc: ProjectDoc;
  clip: Clip;
  images: Map<string, ImageSource>;
  selection: Selection;
  selectedBone: Bone | null;
  selectedSlot: Slot | null;
  mode: Mode;
  tool: Tool;
  showBones: boolean;
  frame: number;
  playing: boolean;
  onionOn: boolean;
  onionOpacity: number;
  desktopPanel: "scene" | "inspector" | null;
  docRef: RefObject<ProjectDoc | null>;
  frameStateRef: RefObject<number>;
  playingRef: RefObject<boolean>;
  spaceHeldRef: RefObject<boolean>;
  spacePanTriggeredRef: RefObject<boolean>;
  drawFrameRef: RefObject<(frame: number) => void>;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  clearSelection: () => void;
  inspectSelection: (selection: NonNullable<Selection>) => void;
  setDocBoth: (doc: ProjectDoc) => void;
  beginGesture: () => void;
  endGesture: () => void;
  onOpenSliceStudio: () => void;
  onImportParts: () => void;
  onImportSequence: () => void;
  celEdit: StageCelEdit | null;
  meshSettings: MeshEditSettings;
  selectMeshVertex: (index: number) => void;
  previewCamera: boolean;
};

export function StageEditor({
  activeId, doc, clip, images, selection, selectedBone, selectedSlot, mode, tool,
  showBones, frame, playing, onionOn, onionOpacity, desktopPanel, docRef,
  frameStateRef, playingRef, spaceHeldRef, spacePanTriggeredRef, drawFrameRef,
  setPlaying, clearSelection, inspectSelection, setDocBoth, beginGesture, endGesture,
  onOpenSliceStudio, onImportParts, onImportSequence, celEdit, meshSettings, selectMeshVertex, previewCamera,
}: StageEditorProps) {
  const [stageSize, setStageSize] = useState({ w: 800, h: 600 });
  const [stageZoom, setStageZoom] = useState(1);
  const [restPoseGhost, setRestPoseGhost] = useState(false);
  const [referenceSourceId, setReferenceSourceId] = useState("");
  const [referenceVisible, setReferenceVisible] = useState(false);
  const [referenceOpacity, setReferenceOpacity] = useState(50);
  const [silhouetteQa, setSilhouetteQa] = useState<{
    analysis: SilhouetteAnalysis;
    frame: number;
    sampleWidth: number;
    sampleHeight: number;
  } | { error: string } | null>(null);
  const qaCanvasesRef = useRef<{ reference: HTMLCanvasElement; artwork: HTMLCanvasElement } | null>(null);
  const [stagePan, setStagePan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<DragState | null>(null);
  const meshDragRef = useRef<MeshDrag | null>(null);
  const constraintDragRef = useRef<ConstraintDrag | null>(null);
  const panDragRef = useRef<{ pointerId: number; x: number; y: number; startPan: { x: number; y: number } } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageWrapRef = useRef<HTMLDivElement | null>(null);

  const artworkSources = doc.artworkSources ?? [];
  const referenceSource = artworkSources.find((source) => source.id === referenceSourceId) ?? artworkSources[0];
  const referenceImage = referenceSource ? images.get(referenceSource.assetId) : undefined;

  const celSlotId = celEdit?.slotId;
  const celFrameId = celEdit?.frameId;
  const celAssetId = celEdit?.asset.id;
  const celClipId = celEdit?.clipId;
  const repaint = useCallback(() => drawFrameRef.current(frameStateRef.current), [drawFrameRef, frameStateRef]);
  const painter = useCelPainter({
    key: celEdit ? JSON.stringify([activeId, celClipId, celSlotId, celFrameId, celAssetId]) : undefined,
    image: celEdit?.image,
    width: celEdit?.asset.width,
    height: celEdit?.asset.height,
    repaint,
  });
  const celCanvas = painter.canvas;
  const paintItem = useMemo(() => {
    if (playing || !celSlotId || clip.id !== celClipId) return;
    return evaluate(doc, frame).find((item) =>
      item.slot.id === celSlotId && !item.slot.locked && item.asset.id === celAssetId &&
      item.sequenceIndex !== null && item.sequenceFrames?.[item.sequenceIndex]?.id === celFrameId,
    );
  }, [doc, clip.id, frame, playing, celSlotId, celClipId, celFrameId, celAssetId]);

  useEffect(() => {
    const clearPan = () => { panDragRef.current = null; };
    window.addEventListener("blur", clearPan);
    return () => window.removeEventListener("blur", clearPan);
  }, []);

  useEffect(() => {
    setStageZoom(1);
    setStagePan({ x: 0, y: 0 });
  }, [activeId]);

  useEffect(() => {
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => {
      const rect = wrap.getBoundingClientRect();
      setStageSize({ w: rect.width, h: rect.height });
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  const stageScale = Math.max(0.001, Math.min((stageSize.w - 20) / doc.width, (stageSize.h - 20) / doc.height));
  const viewportZoom = stageScale * stageZoom;
  const editZoom = viewportZoom * (previewCamera ? cameraAt(clip, frame).zoom : 1);

  const compareSilhouette = () => {
    if (!referenceSource || !referenceImage) {
      setSilhouetteQa({ error: "Pilih artwork sumber yang gambarnya sudah dimuat sebelum membandingkan." });
      return;
    }
    try {
      const sampleScale = Math.min(1, 768 / doc.width, 768 / doc.height);
      const sampleWidth = Math.max(1, Math.ceil(doc.width * sampleScale));
      const sampleHeight = Math.max(1, Math.ceil(doc.height * sampleScale));
      let canvases = qaCanvasesRef.current;
      if (!canvases) {
        canvases = { reference: document.createElement("canvas"), artwork: document.createElement("canvas") };
        qaCanvasesRef.current = canvases;
      }
      for (const canvas of [canvases.reference, canvases.artwork]) {
        if (canvas.width !== sampleWidth) canvas.width = sampleWidth;
        if (canvas.height !== sampleHeight) canvas.height = sampleHeight;
      }
      const referenceContext = canvases.reference.getContext("2d", { willReadFrequently: true });
      const artworkContext = canvases.artwork.getContext("2d", { willReadFrequently: true });
      if (!referenceContext || !artworkContext) throw new Error("Canvas 2D is unavailable.");
      const camera = previewCamera ? cameraAt(clip, frame) : DEFAULT_CAMERA;
      for (const context of [referenceContext, artworkContext]) {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, sampleWidth, sampleHeight);
        context.setTransform(sampleScale, 0, 0, sampleScale, 0, 0);
      }
      drawScene(artworkContext, doc, frame, images, {
        onionSkin: false,
        onionOpacity: 0,
        background: false,
        camera,
      });
      drawArtworkReference(referenceContext, referenceSource, referenceImage, doc, camera, 1);
      const analysis = analyzeSilhouette(
        referenceContext.getImageData(0, 0, sampleWidth, sampleHeight),
        artworkContext.getImageData(0, 0, sampleWidth, sampleHeight),
      );
      setSilhouetteQa({ analysis, frame, sampleWidth, sampleHeight });
    } catch (error) {
      setSilhouetteQa({ error: error instanceof Error ? error.message : "Silhouette comparison failed." });
    }
  };

  const zoomAtClientPoint = (clientX: number, clientY: number, factor: number) => {
    const wrap = stageWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const next = zoomStageAtPoint(
      stageZoom,
      stagePan,
      { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 },
      factor,
    );
    setStageZoom(next.zoom);
    setStagePan(next.pan);
  };

  const fitStage = () => {
    setStageZoom(1);
    setStagePan({ x: 0, y: 0 });
  };

  const zoomAtStageCenter = (factor: number) => {
    const rect = stageWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAtClientPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  };

  const onStageWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    zoomAtClientPoint(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const backingScale = stageBackingScale(doc.width, doc.height, viewportZoom, dpr);
    canvas.width = Math.max(1, Math.floor(doc.width * backingScale * dpr));
    canvas.height = Math.max(1, Math.floor(doc.height * backingScale * dpr));
    canvas.style.width = `${doc.width * viewportZoom}px`;
    canvas.style.height = `${doc.height * viewportZoom}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr * backingScale, 0, 0, dpr * backingScale, 0, 0);
    const renderFrame = (frameToDraw: number) => {
      ctx.clearRect(0, 0, doc.width, doc.height);
      const meshItems = tool === "mesh" && selectedSlot?.attachment.kind === "mesh" && !celSlotId
        ? evaluate(doc, frameToDraw)
        : undefined;
      const camera = previewCamera ? cameraAt(clip, frameToDraw) : DEFAULT_CAMERA;
      drawScene(ctx, doc, frameToDraw, images, {
        items: meshItems,
        camera,
        onionSkin: onionOn && !playingRef.current,
        onionOpacity,
        background: true,
        restPoseGhost: restPoseGhost && mode === "rig",
        previewCel: celCanvas && celSlotId && celFrameId && celAssetId && clip.id === celClipId
          ? { slotId: celSlotId, frameId: celFrameId, assetId: celAssetId, image: celCanvas }
          : undefined,
      });
      if (referenceVisible && referenceSource && referenceImage) {
        drawArtworkReference(ctx, referenceSource, referenceImage, doc, camera, referenceOpacity / 100);
      }

      const bonePoses = boneWorldPoses(doc, clip, frameToDraw);
      const unit = 1 / (viewportZoom * camera.zoom);
      ctx.save();
      applyCameraTransform(ctx, doc, camera);
      const mirrorX = (x: number) => (doc.flipX ? doc.width - x : x);
      const mirrorRot = (r: number) => (doc.flipX ? -r : r);

      if (selectedSlot && !celSlotId) {
        const evaluatedSlot = { ...selectedSlot, ...slotTransformAt(clip, selectedSlot, frameToDraw) };
        const world = slotWorld(evaluatedSlot, bonePoses);
        const frames = effectiveSequenceFrames(clip, selectedSlot);
        const hit = selectedSlot.attachment.kind === "sequence" && frames
          ? sequenceAt(frames, frameToDraw, selectedSlot.attachment.loop)
          : null;
        const exposure = hit ? frames?.[hit.index] : undefined;
        const assetId = hit?.assetId ?? effectiveSpriteAssetId(clip, selectedSlot, frameToDraw);
        const asset = doc.assets.find((a) => a.id === assetId);
        if (asset && selectedSlot.attachment.kind !== "mesh") {
          ctx.save();
          ctx.translate(mirrorX(world.x), world.y);
          ctx.rotate((mirrorRot(world.rotation) * Math.PI) / 180);
          ctx.scale(doc.flipX ? -evaluatedSlot.scaleX : evaluatedSlot.scaleX, evaluatedSlot.scaleY);
          ctx.strokeStyle = "#f5b83d";
          ctx.lineWidth = 1.8 * unit;
          ctx.setLineDash([7 * unit, 5 * unit]);
          ctx.strokeRect(
            (exposure?.offsetX ?? 0) - evaluatedSlot.pivotX * asset.width,
            (exposure?.offsetY ?? 0) - evaluatedSlot.pivotY * asset.height,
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
        if (tool === "ik" && selection?.type === "bone") {
          const chain = resolveTwoBoneIKChain(doc, clip, frameToDraw, selection.id, bonePoses);
          const track = clip.ikTracks?.find((item) => item.lowerBoneId === selection.id);
          const controls = track ? sampleIKTarget(track, clip, frameToDraw) : null;
          const target = controls?.target ?? chain?.tip;
          const pole = controls?.pole;
          if (target) {
            if (chain && controls) {
              ctx.lineWidth = 1.5 * unit;
              ctx.setLineDash([4 * unit, 4 * unit]);
              ctx.strokeStyle = "#f5b83d";
              ctx.beginPath();
              ctx.moveTo(mirrorX(chain.tip.x), chain.tip.y);
              ctx.lineTo(mirrorX(target.x), target.y);
              ctx.stroke();
              if (pole) {
                ctx.strokeStyle = "#2dd4bf";
                ctx.beginPath();
                ctx.moveTo(mirrorX(chain.currentElbow.x), chain.currentElbow.y);
                ctx.lineTo(mirrorX(pole.x), pole.y);
                ctx.stroke();
              }
              ctx.setLineDash([]);
            }
            drawIKHandle(ctx, { x: mirrorX(target.x), y: target.y }, unit);
            if (pole) drawIKHandle(ctx, { x: mirrorX(pole.x), y: pole.y }, unit, true);
            if (controls?.locked) {
              ctx.fillStyle = "#f5b83d";
              ctx.font = `600 ${12 * unit}px system-ui, sans-serif`;
              ctx.fillText("Kunci", mirrorX(target.x) + 16 * unit, target.y - 6 * unit);
            }
          }
        }
        ctx.restore();
      }
      const meshItem = meshItems?.find((item) => item.slot.id === selectedSlot?.id);
      if (meshItem) drawMeshControls(ctx, meshItem, meshSettings, unit, mirrorX, mode === "rig" && meshSettings.paint);
      ctx.restore();
    };
    drawFrameRef.current = renderFrame;
    renderFrame(frameStateRef.current);
    return () => {
      drawFrameRef.current = () => {};
    };
  }, [doc, clip, images, stageScale, viewportZoom, showBones, selection, selectedSlot, onionOn, onionOpacity, tool, celCanvas, celSlotId, celFrameId, celAssetId, celClipId, meshSettings, mode, previewCamera, restPoseGhost, referenceVisible, referenceSource, referenceImage, referenceOpacity]);

  useEffect(() => {
    if (!playing) drawFrameRef.current(frame);
  }, [frame, playing]);

  const pointerToDoc = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = docRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    const point = pointerToStageDocument(
      { x: e.clientX, y: e.clientY },
      rect,
      current?.width ?? 1,
      current?.height ?? 1,
      current?.flipX ?? false,
    );
    return previewCamera && current ? cameraToWorld(point, current.width, current.height, cameraAt(activeClip(current), frame)) : point;
  };

  const startStagePan = (
    e: ReactPointerEvent<HTMLCanvasElement | HTMLDivElement>,
  ) => {
    e.preventDefault();
    if (spaceHeldRef.current) spacePanTriggeredRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startPan: stagePan,
    };
  };

  const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.button !== 1 && !spaceHeldRef.current)) return;
    startStagePan(e);
  };

  const moveStagePan = (pointerId: number, clientX: number, clientY: number) => {
    const pan = panDragRef.current;
    if (!pan || pan.pointerId !== pointerId) return false;
    setStagePan({ x: pan.startPan.x + clientX - pan.x, y: pan.startPan.y + clientY - pan.y });
    return true;
  };

  const onStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    moveStagePan(e.pointerId, e.clientX, e.clientY);
  };

  const openMeshGesture = (e: ReactPointerEvent<HTMLCanvasElement>, point: MeshPoint) => {
    if (meshDragRef.current) return;
    const items = evaluate(doc, frame);
    const item = items.find(({ slot }) => slot.id === selectedSlot?.id);
    if (item?.mesh && meshSlot(item.slot) && !item.slot.locked) {
      const shared = { pointerId: e.pointerId, projectId: activeId, slotId: item.slot.id, startDoc: doc };
      const radius = meshSettings.paintRadius / editZoom;
      if (mode === "rig" && meshSettings.paint && doc.bones.some((bone) => bone.id === meshSettings.paintBoneId)) {
        const drag: MeshDrag = {
          ...shared, kind: "weights", points: item.mesh, lastPoint: point, radius, visited: new Set(),
          boneId: meshSettings.paintBoneId, weight: meshSettings.paintWeight,
        };
        beginGesture();
        meshDragRef.current = drag;
        const next = paintMeshWeights(doc, drag.slotId, drag.points, point, point, radius, drag.visited, drag.boneId, drag.weight);
        if (next !== doc) setDocBoth(next);
      } else {
        let index = -1;
        let nearest = 12 / editZoom;
        item.mesh.forEach((vertex, candidate) => {
          const distance = Math.hypot(vertex.x - point.x, vertex.y - point.y);
          if (distance <= nearest) { nearest = distance; index = candidate; }
        });
        const vertex = item.slot.attachment.vertices[index];
        if (vertex) {
          const basis = meshWorldBasis(item.slot, item.asset, vertex, boneWorldPoses(doc, clip, frame), restBoneWorldPoses(doc));
          const pose = mode === "pose" ? { clipId: clip.id, frame } : undefined;
          const start = pose ? meshOffsetsAt(clip, item.slot.id, frame)?.[index] : vertex;
          selectMeshVertex(index);
          if (!meshPointDelta(basis, 0, 0)) return;
          beginGesture();
          meshDragRef.current = {
            ...shared, kind: "vertex", index, basis, pose,
            startPosition: { x: start?.x ?? 0, y: start?.y ?? 0 }, startPointer: point,
          };
        }
      }
      if (meshDragRef.current) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setPlaying(false);
        return;
      }
    }
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const hit = items[i]!;
      if (hit.mesh && meshSlot(hit.slot) && meshContainsPoint(hit.mesh, hit.slot.attachment.triangles, point)) {
        inspectSelection({ type: "slot", id: hit.slot.id });
        return;
      }
    }
  };

  const finishMeshGesture = (pointerId: number, cancel: boolean) => {
    const drag = meshDragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    meshDragRef.current = null;
    if (drag.projectId !== activeId) return;
    if (cancel) setDocBoth(drag.startDoc);
    endGesture();
  };

  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button === 1 || spaceHeldRef.current) {
      startStagePan(e);
      return;
    }
    if (e.button !== 0 || constraintDragRef.current) return;
    const point = pointerToDoc(e);
    if (celEdit) {
      if (paintItem && painter.start(e.pointerId, imagePoint(paintItem, point))) {
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
      }
      return;
    }
    if (tool === "mesh") {
      openMeshGesture(e, point);
      return;
    }
    const bonePoses = boneWorldPoses(doc, clip, frame);
    const threshold = 22 / editZoom;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === "ik" && mode === "pose" && showBones && selectedBone) {
      const track = clip.ikTracks?.find((item) => item.lowerBoneId === selectedBone.id);
      if (track) {
        const { target, pole } = sampleIKTarget(track, clip, frame);
        const targetDistance = Math.hypot(point.x - target.x, point.y - target.y);
        const poleDistance = pole ? Math.hypot(point.x - pole.x, point.y - pole.y) : Infinity;
        if (Math.min(targetDistance, poleDistance) <= 16 / editZoom) {
          const control = pole && poleDistance < targetDistance ? "pole" : "target";
          const anchor = control === "pole" && pole ? pole : target;
          setPlaying(false);
          // End a focused inspector field's gesture before starting the drag.
          e.currentTarget.focus({ preventScroll: true });
          beginGesture();
          constraintDragRef.current = {
            pointerId: e.pointerId, projectId: activeId, clipId: clip.id, frame,
            lowerBoneId: track.lowerBoneId, control, startDoc: doc,
            grabOffset: { x: anchor.x - point.x, y: anchor.y - point.y },
          };
          return;
        }
      }
      const chain = track ? null : resolveTwoBoneIKChain(doc, clip, frame, selectedBone.id, bonePoses);
      if (chain && Math.hypot(point.x - chain.tip.x, point.y - chain.tip.y) <= threshold * 1.6) {
        setPlaying(false);
        beginGesture();
        dragRef.current = {
          kind: "ik-target",
          id: selectedBone.id,
          frame,
          startPoint: point,
          startDoc: cloneDoc(doc),
          ikKeyIds: {
            upper: clip.tracks.find((track) => track.boneId === chain.upperBoneId)?.keys.find((key) => key.frame === frame)?.id ?? uid("key"),
            lower: clip.tracks.find((track) => track.boneId === chain.lowerBoneId)?.keys.find((key) => key.frame === frame)?.id ?? uid("key"),
          },
          center: chain.tip,
          startAngle: 0,
          parentRotation: 0,
          boneRotation: 0,
        };
        return;
      }
    }

    // Pivot handle of the selected slot.
    if (tool === "pivot" && selectedSlot && !selectedSlot.locked) {
      const evaluatedSlot = { ...selectedSlot, ...slotTransformAt(clip, selectedSlot, frame) };
      const world = slotWorld(evaluatedSlot, bonePoses);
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
      if (!nearest) {
        for (const bone of doc.bones) {
          const pose = bonePoses.get(bone.id);
          if (!pose) continue;
          const end = rotatePoint(0, bone.length, pose.rotation);
          const dist = distanceToSegment(
            point,
            { x: pose.x, y: pose.y },
            { x: pose.x + end.x, y: pose.y + end.y },
          );
          if (dist <= threshold && (!nearest || dist < nearest.dist)) {
            nearest = { bone, dist };
          }
        }
      }
      if (nearest) {
        const bone = nearest.bone;
        const pose = bonePoses.get(bone.id) as { x: number; y: number; rotation: number };
        inspectSelection({ type: "bone", id: bone.id });
        if (tool === "ik") return;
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
      const { x: imgX, y: imgY } = imagePoint(item, point);
      if (item.mesh && meshSlot(item.slot)
        ? meshContainsPoint(item.mesh, item.slot.attachment.triangles, point)
        : imgX >= 0 && imgX <= item.asset.width && imgY >= 0 && imgY <= item.asset.height) {
        inspectSelection({ type: "slot", id: item.slot.id });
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
    clearSelection();
  };

  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (moveStagePan(e.pointerId, e.clientX, e.clientY)) return;
    if (celEdit) {
      if (paintItem) painter.move(e.pointerId, imagePoint(paintItem, pointerToDoc(e)));
      return;
    }
    const constraintDrag = constraintDragRef.current;
    if (constraintDrag?.pointerId === e.pointerId) {
      const current = docRef.current;
      if (current && constraintDrag.projectId === activeId) {
        const next = moveConstraintControl(current, constraintDrag, pointerToDoc(e));
        if (next !== current) setDocBoth(next);
      }
      return;
    }
    const meshDrag = meshDragRef.current;
    if (meshDrag?.pointerId === e.pointerId) {
      const current = docRef.current;
      if (!current || meshDrag.projectId !== activeId) return;
      const point = pointerToDoc(e);
      let next = current;
      if (meshDrag.kind === "vertex") {
        const dx = point.x - meshDrag.startPointer.x, dy = point.y - meshDrag.startPointer.y;
        const delta = meshPointDelta(meshDrag.basis, dx, dy);
        if (delta && (current !== meshDrag.startDoc || Math.hypot(dx, dy) * editZoom >= 1)) {
          next = moveMeshVertex(current, meshDrag.slotId, meshDrag.index, {
            x: meshDrag.startPosition.x + delta.x, y: meshDrag.startPosition.y + delta.y,
          }, meshDrag.pose);
        }
      } else {
        next = paintMeshWeights(current, meshDrag.slotId, meshDrag.points, meshDrag.lastPoint, point,
          meshDrag.radius, meshDrag.visited, meshDrag.boneId, meshDrag.weight);
        meshDrag.lastPoint = point;
      }
      if (next !== current) setDocBoth(next);
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const point = pointerToDoc(e);

    if (drag.kind === "ik-target") {
      const next = applyTwoBoneIKPose(
        drag.startDoc,
        activeClip(drag.startDoc).id,
        drag.frame ?? frame,
        drag.id,
        point,
        drag.ikKeyIds,
      );
      if (next) setDocBoth(next);
      return;
    }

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
      const startClip = activeClip(drag.startDoc);
      const startTransform = slotTransformAt(startClip, startSlot, frame);
      if (drag.kind === "slot-move") {
        const local = rotatePoint(dx, dy, -drag.boneRotation);
        const x = startTransform.x + local.x;
        const y = startTransform.y + local.y;
        if (mode === "rig") {
          slot.x = x;
          slot.y = y;
        } else {
          const key = ensureSlotTransformKey(next, drag.id, frame);
          key.x = x;
          key.y = y;
        }
      } else if (drag.kind === "slot-rotate") {
        if (mode === "rig") slot.rotation = startTransform.rotation + dAngle;
        else ensureSlotTransformKey(next, drag.id, frame).rotation = startTransform.rotation + dAngle;
      } else {
        // Move pivot to the pointer while the artwork stays in place.
        const assetId = startSlot.attachment.kind === "sequence"
          ? sequenceAt(effectiveSequenceFrames(startClip, startSlot) ?? [], frame, startSlot.attachment.loop)?.assetId
          : effectiveSpriteAssetId(startClip, startSlot, frame);
        const asset = drag.startDoc.assets.find((a) => a.id === assetId);
        if (!asset) return;
        const worldRot = drag.boneRotation + startTransform.rotation;
        const deltaImg = rotatePoint(
          point.x - drag.center.x,
          point.y - drag.center.y,
          -worldRot,
        );
        slot.pivotX = Math.max(
          0,
          Math.min(1, startSlot.pivotX + deltaImg.x / (startTransform.scaleX || 1) / asset.width),
        );
        slot.pivotY = Math.max(
          0,
          Math.min(1, startSlot.pivotY + deltaImg.y / (startTransform.scaleY || 1) / asset.height),
        );
        const local = rotatePoint(
          (slot.pivotX - startSlot.pivotX) * asset.width * startTransform.scaleX,
          (slot.pivotY - startSlot.pivotY) * asset.height * startTransform.scaleY,
          startTransform.rotation,
        );
        const x = startTransform.x + local.x;
        const y = startTransform.y + local.y;
        if (mode === "rig") {
          slot.x = x;
          slot.y = y;
        } else {
          const key = ensureSlotTransformKey(next, drag.id, frame);
          key.x = x;
          key.y = y;
        }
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

  const onStagePointerUp = (pointerId: number) => {
    if (panDragRef.current?.pointerId === pointerId) panDragRef.current = null;
  };

  const finishConstraintGesture = (pointerId: number, cancel: boolean) => {
    const drag = constraintDragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    constraintDragRef.current = null;
    if (drag.projectId !== activeId) return;
    if (cancel) setDocBoth(drag.startDoc);
    endGesture();
  };

  const onCanvasPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    onStagePointerUp(e.pointerId);
    painter.finish(e.pointerId, e.type === "pointercancel" || !paintItem);
    finishMeshGesture(e.pointerId, e.type === "pointercancel");
    finishConstraintGesture(e.pointerId, e.type === "pointercancel");
    if (dragRef.current) {
      dragRef.current = null;
      endGesture();
    }
  };

  return (
    <section
      className="relative order-1 flex min-h-[46dvh] w-full min-w-0 flex-col bg-[var(--stage)] lg:order-none lg:min-h-0 lg:w-auto"
      style={{ gridColumn: desktopPanel === "scene" ? 2 : 1, gridRow: 1 }}
      aria-label="Kanvas stage"
      onKeyDown={(e) => {
        if (!celEdit || e.defaultPrevented || (e.target as HTMLElement).closest("input, textarea, select, [contenteditable='true']")) return;
        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && (key === "z" || key === "y")) {
          e.preventDefault();
          e.stopPropagation();
          painter.traverse(key === "y" || e.shiftKey);
        } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (key === "b" || key === "e")) {
          e.preventDefault();
          painter.setTool(key === "b" ? "brush" : "eraser");
        }
      }}
    >
      <div
        ref={stageWrapRef}
        className="flex flex-1 items-center justify-center overflow-hidden p-2"
        onWheel={onStageWheel}
        onPointerDown={onStagePointerDown}
        onPointerMove={onStagePointerMove}
        onPointerUp={(e) => onStagePointerUp(e.pointerId)}
        onPointerCancel={(e) => onStagePointerUp(e.pointerId)}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Stage animasi ${doc.width} kali ${doc.height}, frame ${frame} dari ${clip.duration}`}
          className={`${doc.background ? "" : "checkerboard"} ${celEdit ? "cursor-crosshair" : ""} touch-none rounded-sm shadow-[0_0_0_1px_var(--border)]`}
          tabIndex={celEdit || tool === "ik" ? 0 : undefined}
          style={{ transform: `translate(${stagePan.x}px, ${stagePan.y}px)` }}
          onPointerDown={onCanvasPointerDown}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerUp}
          onPointerCancel={onCanvasPointerUp}
          onLostPointerCapture={(e) => {
            painter.finish(e.pointerId, true);
            finishMeshGesture(e.pointerId, true);
            finishConstraintGesture(e.pointerId, true);
          }}
        />
      </div>
      {mode === "rig" && artworkSources.length > 0 && <div className="absolute top-24 right-3 z-10 w-64 rounded-lg border border-[var(--border)] bg-[var(--surface)]/95 p-2.5 shadow-lg">
        <label className="block text-xs font-semibold" htmlFor="stage-reference-source">Artwork reference</label>
        <select
          id="stage-reference-source"
          aria-label="Artwork reference source"
          value={referenceSource?.id ?? ""}
          onChange={(event) => { setReferenceSourceId(event.currentTarget.value); setSilhouetteQa(null); }}
          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-xs text-[var(--text)]"
        >
          {artworkSources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
        </select>
        <label className="mt-2 flex items-center justify-between gap-2 text-xs" htmlFor="stage-reference-opacity">
          <span>Opacity</span><output>{referenceOpacity}%</output>
        </label>
        <input
          id="stage-reference-opacity"
          aria-label="Reference overlay opacity"
          type="range" min="0" max="100" step="1" value={referenceOpacity}
          onChange={(event) => setReferenceOpacity(Number(event.currentTarget.value))}
          className="w-full accent-[var(--accent)]"
        />
        <label className="mt-1 flex items-center gap-2 text-xs">
          <input type="checkbox" checked={referenceVisible} onChange={(event) => setReferenceVisible(event.currentTarget.checked)} />
          Show reference overlay
        </label>
        <button
          type="button"
          aria-label="Compare alpha silhouettes"
          disabled={!referenceImage}
          onClick={compareSilhouette}
          className="mt-2 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1.5 text-xs disabled:opacity-50"
        >
          Compare alpha silhouettes
        </button>
        <p className="mt-1 text-[10px] leading-snug text-[var(--dim)]">
          On-demand alpha-mask heuristic; samples at up to 768 px per edge. Does not alter artwork or export.
        </p>
        {silhouetteQa && <div className="mt-2 max-h-36 overflow-auto text-[11px] leading-snug" role={"error" in silhouetteQa ? "alert" : "status"}>
          {"error" in silhouetteQa ? <p>{silhouetteQa.error}</p> : silhouetteQa.analysis.referencePixels === 0 ? (
            <p>No opaque reference pixels at the selected alpha threshold; coverage score is not meaningful.</p>
          ) : <>
            <p>Frame {silhouetteQa.frame} · sample {silhouetteQa.sampleWidth}×{silhouetteQa.sampleHeight} · alpha-mask IoU {(silhouetteQa.analysis.iou * 100).toFixed(1)}%</p>
            <p>Reference alpha pixels: {silhouetteQa.analysis.referencePixels}; artwork alpha pixels: {silhouetteQa.analysis.artworkPixels}.</p>
            <p>Missing reference coverage: {silhouetteQa.analysis.missingPixels} pixels. Check part placement, scale, visibility, and pose where the reference alpha mask is uncovered.</p>
            <p>Extra artwork alpha: {silhouetteQa.analysis.extraPixels} pixels. Check protruding or misplaced parts against the reference alpha mask.</p>
            <p>Interior enclosed gaps: {silhouetteQa.analysis.seamPixels} missing pixels with four opaque reference neighbors; heuristic only, not a literal source-seam diagnosis. Inspect overlaps or patch uncovered joints.</p>
          </>}
        </div>}
      </div>}

      {mode === "rig" && <div className="absolute top-14 right-3 z-10">
        <button
          type="button"
          aria-label="Tampilkan ghost pose istirahat"
          aria-pressed={restPoseGhost}
          title="Tampilkan gambar susunan saat pose istirahat"
          onClick={() => setRestPoseGhost((visible) => !visible)}
          className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-sm whitespace-nowrap transition-colors ${
            restPoseGhost
              ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
              : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--dim)]"
          }`}
        >
          {restPoseGhost ? "Ghost istirahat: aktif" : "Ghost istirahat"}
        </button>
      </div>}
      <div className="absolute top-2 right-3 z-10 flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)]/95 p-1 shadow-lg" role="group" aria-label="Navigasi stage" title="Gulir untuk zoom; tahan Space atau gunakan tombol tengah mouse untuk pan">
        <ToolButton label="Perkecil stage" title="Perkecil stage" onClick={() => zoomAtStageCenter(1 / 1.25)}>
          −
        </ToolButton>
        <span className="min-w-12 text-center font-mono text-xs">{Math.round(stageZoom * 100)}%</span>
        <ToolButton label="Perbesar stage" title="Perbesar stage" onClick={() => zoomAtStageCenter(1.25)}>
          +
        </ToolButton>
        <ToolButton label="Fit stage" title="Fit canvas" onClick={fitStage}>Fit</ToolButton>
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
      {celEdit && <CelEditor edit={celEdit} painter={painter} canPaint={!!paintItem && !!celCanvas} />}
      {doc.slots.length === 0 && (
        <div className="absolute inset-x-3 bottom-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 p-3 text-sm lg:left-auto lg:max-w-sm">
          <p className="font-semibold">Mulai dari gambar</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            Punya satu gambar karakter utuh? Potong jadi bagian tubuh
            langsung di aplikasi, buat rig otomatis, lalu terapkan preset.
            Atau impor potongan/frame yang sudah siap.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <ToolButton label="Potong gambar karakter utuh di dalam aplikasi" onClick={onOpenSliceStudio}>
              ✂ Potong gambar utuh
            </ToolButton>
            <ToolButton label="Impor potongan gambar" onClick={onImportParts}>
              Potongan gambar
            </ToolButton>
            <ToolButton label="Impor urutan frame" onClick={onImportSequence}>
              Urutan frame
            </ToolButton>
          </div>
        </div>
      )}
    </section>
  );
}
