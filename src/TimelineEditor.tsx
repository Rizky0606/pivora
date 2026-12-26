import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { activeClip, cloneDoc, uid, type Bone, type Clip, type Interp, type ProjectDoc } from "./model";
import { effectiveSequenceFrames } from "./animationEvaluator";
import { copyTimelineKeys, pasteTimelineKeys, retimeSelectedKeyframes, retimeSelectedSlotKeyframes, timelineKeySelectionId, type TimelineKeyClipboard, type TimelineKeyRef, type TimelineSlotKeyRef } from "./timelineEditing";
import { ensureKey, keyAtFrame } from "./editorKeyframes";
import { ToolButton } from "./editorControls";
import type { Mode, Selection, UpdateDoc } from "./editorTypes";

const ZOOM_LEVELS = [12, 18, 24, 36, 54, 72] as const;
const DEFAULT_ZOOM = 1;
const TRACK_LABEL_WIDTH = 128;
const TIMELINE_PADDING = 12;

const INTERPOLATION_PREVIEWS: ReadonlyArray<{ mode: Interp; label: string; path: string; description: string }> = [
  { mode: "step", label: "Tahan", path: "M2 18 H30 V2", description: "Tahan nilai hingga key berikutnya" },
  { mode: "linear", label: "Linear", path: "M2 18 L30 2", description: "Berubah dengan laju tetap" },
  { mode: "easeInOut", label: "Masuk–keluar", path: "M2 18 C11.33 18 20.67 2 30 2", description: "Melambat di kedua ujung segmen" },
  { mode: "smooth", label: "Halus", path: "M2 18 C11.33 10 20.67 2 30 2", description: "Kemiringan mengikuti key tetangga; kurva ini contoh" },
];

interface TimelineSlotKeyDrag {
  pointerId: number;
  clipId: string;
  startClientX: number;
  startScrollLeft: number;
  pixelsPerFrame: number;
  startDoc: ProjectDoc;
  keys: TimelineSlotKeyRef[];
  lastPointerDelta: number;
  moved: boolean;
}

interface TimelineKeyDrag {
  pointerId: number;
  clipId: string;
  startClientX: number;
  startScrollLeft: number;
  pixelsPerFrame: number;
  startDoc: ProjectDoc;
  keys: TimelineKeyRef[];
  lastPointerDelta: number;
  moved: boolean;
}

type TimelineEditorProps = {
  activeId: string | null;
  doc: ProjectDoc;
  clip: Clip;
  selection: Selection;
  selectedBone: Bone | null;
  frame: number;
  playing: boolean;
  loopPlayback: boolean;
  onionOn: boolean;
  onionOpacity: number;
  timelineExpanded: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setLoopPlayback: Dispatch<SetStateAction<boolean>>;
  setOnionOn: Dispatch<SetStateAction<boolean>>;
  setOnionOpacity: (opacity: number) => void;
  setTimelineExpanded: Dispatch<SetStateAction<boolean>>;
  setSelection: (selection: Selection) => void;
  inspectSelection: (selection: NonNullable<Selection>) => void;
  setMode: (mode: Mode) => void;
  setFrame: (frame: number) => void;
  activateIK: () => void;
  showNotice: (text: string) => void;
  setDocBoth: (doc: ProjectDoc) => void;
  updateDoc: UpdateDoc;
  beginGesture: () => void;
  endGesture: () => void;
  createCelTrack: () => Promise<void>;
  openCameraAt: (frame: number) => void;
  audioPanel: ReactNode;
};

export function TimelineEditor({
  activeId, doc, clip, selection, selectedBone, frame, playing, loopPlayback, onionOn, onionOpacity,
  timelineExpanded, setPlaying, setLoopPlayback, setOnionOn, setOnionOpacity,
  setTimelineExpanded, setSelection, inspectSelection, setMode, setFrame, showNotice, setDocBoth,
  updateDoc, beginGesture, endGesture, createCelTrack, activateIK, openCameraAt, audioPanel,
}: TimelineEditorProps) {
  const [selectedTimelineKeys, setSelectedTimelineKeys] = useState<TimelineKeyRef[]>([]);
  const [selectedTimelineSlotKeys, setSelectedTimelineSlotKeys] = useState<TimelineSlotKeyRef[]>([]);
  const [clipboard, setClipboard] = useState<TimelineKeyClipboard | null>(null);
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_ZOOM);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shortcutsId = useId();
  const pixelsPerFrame = ZOOM_LEVELS[zoomIndex]!;
  const trackWidth = clip.duration * pixelsPerFrame;
  const labelInterval = Math.max(1, Math.round(108 / pixelsPerFrame));
  const keySize = Math.min(14, pixelsPerFrame - 4);
  const audio = clip.audio;
  const timelineAudioAsset = audio && doc.audioAssets?.find((asset) => asset.id === audio.assetId);
  const frameCenter = (position: number) => (position + 0.5) * pixelsPerFrame;
  const playheadX = TIMELINE_PADDING + TRACK_LABEL_WIDTH + frameCenter(frame);
  const timelineKeyDragRef = useRef<TimelineKeyDrag | null>(null);
  const timelineSlotKeyDragRef = useRef<TimelineSlotKeyDrag | null>(null);
  const timelineSelectionAnchorRef = useRef<TimelineKeyRef | null>(null);
  const timelineSlotSelectionAnchorRef = useRef<TimelineSlotKeyRef | null>(null);
  const suppressTimelineClickRef = useRef(false);

  useEffect(() => {
    setSelectedTimelineKeys([]);
    setSelectedTimelineSlotKeys([]);
    setClipboard(null);
    timelineSelectionAnchorRef.current = null;
    timelineSlotSelectionAnchorRef.current = null;
  }, [activeId]);

  useEffect(() => {
    const hasKey = (ref: TimelineKeyRef | null) =>
      !!ref && !!clip?.tracks.some(
        (track) => track.boneId === ref.boneId && track.keys.some((key) => key.id === ref.keyId),
      );
    setSelectedTimelineKeys((current) => {
      const next = current.filter((ref) => hasKey(ref));
      return next.length === current.length ? current : next;
    });
    if (!hasKey(timelineSelectionAnchorRef.current)) timelineSelectionAnchorRef.current = null;
    const hasSlotKey = (ref: TimelineSlotKeyRef | null) =>
      !!ref && !!clip?.slotTracks?.some(
        (track) => track.slotId === ref.slotId && track.keys.some((key) => key.id === ref.keyId),
      );
    setSelectedTimelineSlotKeys((current) => {
      const next = current.filter((ref) => hasSlotKey(ref));
      return next.length === current.length ? current : next;
    });
    if (!hasSlotKey(timelineSlotSelectionAnchorRef.current)) timelineSlotSelectionAnchorRef.current = null;
  }, [clip]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!timelineExpanded || !scroll) return;
    const leftInset = TRACK_LABEL_WIDTH + TIMELINE_PADDING;
    const rightInset = TIMELINE_PADDING / 2;
    if (scroll.clientWidth <= leftInset + rightInset) return;
    if (playheadX < scroll.scrollLeft + leftInset) {
      scroll.scrollLeft = playheadX - leftInset;
    } else if (playheadX > scroll.scrollLeft + scroll.clientWidth - rightInset) {
      scroll.scrollLeft = playheadX - scroll.clientWidth + rightInset;
    }
  }, [timelineExpanded, playheadX, zoomIndex, trackWidth, clip.id]);

  function changeZoom(delta: number) {
    setZoomIndex((current) => Math.max(0, Math.min(ZOOM_LEVELS.length - 1, current + delta)));
  }

  const selectedKeyframes = useMemo(
    () => copyTimelineKeys(clip, selectedTimelineKeys, selectedTimelineSlotKeys),
    [clip, selectedTimelineKeys, selectedTimelineSlotKeys],
  );
  const selectedCount = selectedKeyframes?.keys.length ?? 0;
  const selectedInterp = selectedKeyframes?.keys[0]?.key.interp;
  const currentInterp = selectedKeyframes?.keys.every(({ key }) => key.interp === selectedInterp) ? selectedInterp : undefined;
  const selectedRotationMode = selectedKeyframes?.keys[0]?.key.rotationMode;
  const currentRotationMode = !selectedKeyframes ? "legacy" as const
    : selectedKeyframes.keys.every(({ key }) => key.rotationMode === selectedRotationMode)
      ? selectedRotationMode ?? "legacy"
      : "mixed";

  function copySelection() {
    if (!selectedKeyframes) return;
    setClipboard(selectedKeyframes);
    showNotice(`${selectedCount} keyframe disalin. Pindahkan playhead untuk menempel.`);
  }

  function pasteSelection() {
    if (!clipboard) return;
    const result = pasteTimelineKeys(clip, clipboard, frame);
    if (!result.ok) {
      const messages = {
        bounds: "keyframe berada di luar durasi clip",
        collision: "frame tujuan sudah berisi keyframe di track yang sama",
        stale: "track tujuan tidak tersedia di clip aktif",
      };
      showNotice(`Tempel dibatalkan: ${messages[result.reason]}. Tidak ada keyframe yang diubah.`);
      return;
    }
    updateDoc((draft) => {
      const target = activeClip(draft);
      if (result.tracks) target.tracks = result.tracks;
      if (result.slotTracks) target.slotTracks = result.slotTracks;
    });
    setPlaying(false);
    setSelectedTimelineKeys(result.boneKeys);
    setSelectedTimelineSlotKeys(result.slotKeys);
    timelineSelectionAnchorRef.current = null;
    timelineSlotSelectionAnchorRef.current = null;
    showNotice(`${clipboard.keys.length} keyframe ditempel mulai frame ${frame}.`);
  }

  function clearKeySelection() {
    setSelectedTimelineKeys([]);
    setSelectedTimelineSlotKeys([]);
    timelineSelectionAnchorRef.current = null;
    timelineSlotSelectionAnchorRef.current = null;
  }

  function deleteSelection() {
    if (!selectedCount) return;
    updateDoc((draft) => {
      const target = activeClip(draft);
      for (const track of target.tracks) {
        if (!selectedTimelineKeys.some((ref) => ref.boneId === track.boneId)) continue;
        track.keys = track.keys.filter((key) =>
          !selectedTimelineKeys.some((ref) => ref.boneId === track.boneId && ref.keyId === key.id));
      }
      for (const track of target.slotTracks ?? []) {
        if (!selectedTimelineSlotKeys.some((ref) => ref.slotId === track.slotId)) continue;
        track.keys = track.keys.filter((key) =>
          !selectedTimelineSlotKeys.some((ref) => ref.slotId === track.slotId && ref.keyId === key.id));
      }
    });
    clearKeySelection();
    scrollRef.current?.focus({ preventScroll: true });
  }

  function changeInterpolation(interp: Interp) {
    if (!selectedCount || currentInterp === interp) return;
    updateDoc((draft) => {
      const target = activeClip(draft);
      for (const { boneId, keyId } of selectedTimelineKeys) {
        const key = target.tracks.find((track) => track.boneId === boneId)?.keys.find((key) => key.id === keyId);
        if (key) key.interp = interp;
      }
      for (const { slotId, keyId } of selectedTimelineSlotKeys) {
        const key = target.slotTracks?.find((track) => track.slotId === slotId)?.keys.find((key) => key.id === keyId);
        if (key) key.interp = interp;
      }
    });
  }

  function changeRotationMode(mode: "legacy" | "shortest" | "continuous") {
    if (!selectedCount || currentRotationMode === mode) return;
    updateDoc((draft) => {
      const target = activeClip(draft);
      const update = (key: { rotationMode?: "shortest" | "continuous" }) => {
        if (mode === "legacy") delete key.rotationMode;
        else key.rotationMode = mode;
      };
      for (const { boneId, keyId } of selectedTimelineKeys) {
        const key = target.tracks.find((track) => track.boneId === boneId)?.keys.find((key) => key.id === keyId);
        if (key) update(key);
      }
      for (const { slotId, keyId } of selectedTimelineSlotKeys) {
        const key = target.slotTracks?.find((track) => track.slotId === slotId)?.keys.find((key) => key.id === keyId);
        if (key) update(key);
      }
    });
  }

  function onTimelineKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    if (!timelineExpanded || e.defaultPrevented || e.nativeEvent.isComposing || e.altKey ||
        (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) ||
        timelineKeyDragRef.current || timelineSlotKeyDragRef.current) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (e.shiftKey) return;
      if (key === "c" && selectedCount && !window.getSelection()?.toString()) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) copySelection();
      } else if (key === "v" && clipboard) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) pasteSelection();
      }
      return;
    }
    if (key !== "delete" && key !== "+" && key !== "=" && key !== "-" && key !== "escape") return;
    if ((key === "delete" || key === "escape") && !selectedCount) return;
    e.preventDefault();
    e.stopPropagation();
    if (key === "delete") {
      if (!e.repeat) deleteSelection();
    } else if (key === "escape") {
      clearKeySelection();
    } else {
      changeZoom(key === "-" ? -1 : 1);
    }
  }

  const onTimelineKeyPointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    boneId: string,
    keyId: string,
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      const ref = { boneId, keyId };
      const track = clip.tracks.find((item) => item.boneId === boneId);
      if (e.shiftKey) {
        const anchor = timelineSelectionAnchorRef.current;
        const anchorFrame = anchor?.boneId === boneId
          ? track?.keys.find((item) => item.id === anchor.keyId)?.frame
          : undefined;
        const targetFrame = track?.keys.find((item) => item.id === keyId)?.frame;
        if (anchorFrame !== undefined && targetFrame !== undefined) {
          const range = (track?.keys ?? [])
            .filter((item) => item.frame >= Math.min(anchorFrame, targetFrame) && item.frame <= Math.max(anchorFrame, targetFrame))
            .map((item) => ({ boneId, keyId: item.id }));
          setSelectedTimelineKeys((current) => [
            ...current.filter((item) => item.boneId !== boneId),
            ...range,
          ]);
          return;
        }
      }
      timelineSelectionAnchorRef.current = ref;
      const toggle = e.ctrlKey || e.metaKey;
      setSelectedTimelineKeys((current) => {
        const currentTrackSelection = current.filter((item) => item.boneId === boneId);
        const otherTracks = current.filter((item) => item.boneId !== boneId);
        const exists = currentTrackSelection.some((item) => item.keyId === keyId);
        const next = toggle && exists
          ? currentTrackSelection.filter((item) => item.keyId !== keyId)
          : currentTrackSelection.some((item) => item.keyId === keyId)
            ? currentTrackSelection
            : [...currentTrackSelection, ref];
        return [...otherTracks, ...next];
      });
      return;
    }

    const ref = { boneId, keyId };
    timelineSelectionAnchorRef.current = ref;
    const isSelected = selectedTimelineKeys.some(
      (item) => timelineKeySelectionId(item) === timelineKeySelectionId(ref),
    );
    const dragKeys = isSelected ? selectedTimelineKeys : [ref];
    if (!isSelected) {
      setSelectedTimelineKeys([ref]);
      setSelectedTimelineSlotKeys([]);
      timelineSlotSelectionAnchorRef.current = null;
    }
    setPlaying(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    beginGesture();
    timelineKeyDragRef.current = {
      pointerId: e.pointerId,
      clipId: clip.id,
      startClientX: e.clientX,
      startScrollLeft: scrollRef.current?.scrollLeft ?? 0,
      pixelsPerFrame,
      startDoc: cloneDoc(doc),
      keys: dragKeys,
      lastPointerDelta: 0,
      moved: false,
    };
  };

  const onTimelineKeyPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timelineKeyDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const pixelDelta = e.clientX - drag.startClientX + (scrollRef.current?.scrollLeft ?? 0) - drag.startScrollLeft;
    const requestedDelta = Math.round(pixelDelta / drag.pixelsPerFrame);
    if (!drag.moved && (Math.abs(pixelDelta) < 3 || requestedDelta === 0)) return;
    drag.moved = true;
    if (requestedDelta === drag.lastPointerDelta) return;
    drag.lastPointerDelta = requestedDelta;
    const next = cloneDoc(drag.startDoc);
    const targetClip = next.clips.find((item) => item.id === drag.clipId);
    if (!targetClip) return;
    retimeSelectedKeyframes(targetClip.tracks, drag.keys, requestedDelta, targetClip.duration);
    setDocBoth(next);
  };

  const onTimelineKeyPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timelineKeyDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    timelineKeyDragRef.current = null;
    if (drag.moved) {
      suppressTimelineClickRef.current = true;
      window.setTimeout(() => {
        suppressTimelineClickRef.current = false;
      }, 0);
    }
    endGesture();
  };

  const onTimelineKeyPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timelineKeyDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    timelineKeyDragRef.current = null;
    suppressTimelineClickRef.current = false;
    setDocBoth(drag.startDoc);
    endGesture();
  };

  const onTimelineSlotKeyPointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    slotId: string,
    keyId: string,
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    const ref = { slotId, keyId };
    const track = clip.slotTracks?.find((item) => item.slotId === slotId);
    if (!track) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      if (e.shiftKey) {
        const anchor = timelineSlotSelectionAnchorRef.current;
        const anchorFrame = anchor?.slotId === slotId
          ? track.keys.find((key) => key.id === anchor.keyId)?.frame
          : undefined;
        const targetFrame = track.keys.find((key) => key.id === keyId)?.frame;
        if (anchorFrame !== undefined && targetFrame !== undefined) {
          const range = track.keys
            .filter((key) => key.frame >= Math.min(anchorFrame, targetFrame) && key.frame <= Math.max(anchorFrame, targetFrame))
            .map((key) => ({ slotId, keyId: key.id }));
          setSelectedTimelineSlotKeys((current) => [
            ...current.filter((item) => item.slotId !== slotId),
            ...range,
          ]);
          return;
        }
      }
      timelineSlotSelectionAnchorRef.current = ref;
      const toggle = e.ctrlKey || e.metaKey;
      setSelectedTimelineSlotKeys((current) => {
        const sameSlot = current.filter((item) => item.slotId === slotId);
        const otherSlots = current.filter((item) => item.slotId !== slotId);
        const exists = sameSlot.some((item) => item.keyId === keyId);
        const next = toggle && exists
          ? sameSlot.filter((item) => item.keyId !== keyId)
          : exists ? sameSlot : [...sameSlot, ref];
        return [...otherSlots, ...next];
      });
      return;
    }

    timelineSlotSelectionAnchorRef.current = ref;
    const isSelected = selectedTimelineSlotKeys.some(
      (item) => item.slotId === slotId && item.keyId === keyId,
    );
    const dragKeys = isSelected ? selectedTimelineSlotKeys : [ref];
    if (!isSelected) {
      setSelectedTimelineSlotKeys([ref]);
      setSelectedTimelineKeys([]);
      timelineSelectionAnchorRef.current = null;
    }
    setSelection({ type: "slot", id: slotId });
    setPlaying(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    beginGesture();
    timelineSlotKeyDragRef.current = {
      pointerId: e.pointerId,
      clipId: clip.id,
      startClientX: e.clientX,
      startScrollLeft: scrollRef.current?.scrollLeft ?? 0,
      pixelsPerFrame,
      startDoc: cloneDoc(doc),
      keys: dragKeys,
      lastPointerDelta: 0,
      moved: false,
    };
  };

  const onTimelineSlotKeyPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timelineSlotKeyDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const pixelDelta = e.clientX - drag.startClientX + (scrollRef.current?.scrollLeft ?? 0) - drag.startScrollLeft;
    const requestedDelta = Math.round(pixelDelta / drag.pixelsPerFrame);
    if (!drag.moved && (Math.abs(pixelDelta) < 3 || requestedDelta === 0)) return;
    drag.moved = true;
    if (requestedDelta === drag.lastPointerDelta) return;
    drag.lastPointerDelta = requestedDelta;
    const next = cloneDoc(drag.startDoc);
    const targetClip = next.clips.find((item) => item.id === drag.clipId);
    if (!targetClip?.slotTracks) return;
    retimeSelectedSlotKeyframes(targetClip.slotTracks, drag.keys, requestedDelta, targetClip.duration);
    setDocBoth(next);
  };

  const onTimelineSlotKeyPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timelineSlotKeyDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    timelineSlotKeyDragRef.current = null;
    if (drag.moved) {
      suppressTimelineClickRef.current = true;
      window.setTimeout(() => { suppressTimelineClickRef.current = false; }, 0);
    }
    endGesture();
  };

  const onTimelineSlotKeyPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = timelineSlotKeyDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    timelineSlotKeyDragRef.current = null;
    suppressTimelineClickRef.current = false;
    setDocBoth(drag.startDoc);
    endGesture();
  };

  const boneTracks = doc.bones.filter(
    (b) =>
      (clip.tracks.find((t) => t.boneId === b.id)?.keys.length ?? 0) > 0 ||
      (selection?.type === "bone" && selection.id === b.id),
  );
  const slotTransformSlots = doc.slots.filter((slot) =>
    (clip.slotTracks?.find((track) => track.slotId === slot.id)?.keys.length ?? 0) > 0 ||
    (selection?.type === "slot" && selection.id === slot.id),
  );
  const sequenceSlots = doc.slots.filter((s) => s.attachment.kind === "sequence");
  const meshSlots = doc.slots.filter((slot) => slot.attachment.kind === "mesh" &&
    (selection?.type === "slot" && selection.id === slot.id || clip.meshTracks?.some((track) => track.slotId === slot.id && track.keys.length)));
  const markerAtFrame = clip.markers.find((m) => m.frame === frame);
  const minClipDuration = useMemo(() => {
    let last = 0;
    for (const tracks of [clip.tracks, clip.slotTracks ?? [], clip.meshTracks ?? [], clip.ikTracks ?? []]) {
      for (const track of tracks) for (const key of track.keys) last = Math.max(last, key.frame);
    }
    for (const marker of clip.markers) last = Math.max(last, marker.frame);
    for (const key of clip.cameraKeys ?? []) last = Math.max(last, key.frame);
    if (clip.audio) last = Math.max(last, clip.audio.startFrame);
    for (const swaps of Object.values(clip.attachmentSwaps ?? {})) {
      for (const swap of swaps) last = Math.max(last, swap.frame);
    }
    return last + 1;
  }, [clip]);

  return (
    <section
      className="order-2 w-full min-w-0 border-t border-[var(--border)] bg-[var(--surface)] shadow-[0_-8px_24px_rgb(0_0_0/0.1)] lg:max-h-[38dvh] lg:w-auto lg:overflow-y-auto"
      style={{ gridColumn: "1 / -1", gridRow: 2 }}
      aria-label="Timeline"
      onKeyDown={onTimelineKeyDown}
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
              clearKeySelection();
              updateDoc((draft) => {
                draft.activeClipId = id;
              }, false);
              setFrame(0);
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
      {audioPanel}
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
          <ToolButton label="Buat track cel baru" onClick={() => void createCelTrack()}>
            ✎ Track cel baru
          </ToolButton>
          <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
          Durasi clip
          <input
            aria-label="Durasi clip dalam frame"
            type="number"
            min={minClipDuration}
            max={960}
            value={clip.duration}
            onFocus={beginGesture}
            onBlur={endGesture}
            onChange={(e) => {
              const v = Math.max(minClipDuration, Math.min(960, Math.round(Number(e.target.value) || 1)));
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
              disabled={!keyAtFrame(clip, selectedBone.id, frame)}
              onClick={() => {
                const removedKey = keyAtFrame(clip, selectedBone.id, frame);
                updateDoc((draft) => {
                  const track = activeClip(draft).tracks.find(
                    (t) => t.boneId === selectedBone.id,
                  );
                  if (track) track.keys = track.keys.filter((k) => k.frame !== frame);
                });
                if (removedKey) {
                  setSelectedTimelineKeys((current) => current.filter(
                    (item) => item.boneId !== selectedBone.id || item.keyId !== removedKey.id,
                  ));
                }
              }}
            >
              Hapus key
            </ToolButton>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border)]/70 px-3 py-2">
        <div className="flex items-center gap-1.5" role="group" aria-label="Zoom timeline">
          <ToolButton label="Perkecil zoom timeline" disabled={zoomIndex === 0} onClick={() => changeZoom(-1)}>−</ToolButton>
          <ToolButton label="Reset zoom timeline" onClick={() => setZoomIndex(DEFAULT_ZOOM)}>
            {Math.round(pixelsPerFrame / ZOOM_LEVELS[DEFAULT_ZOOM] * 100)}%
          </ToolButton>
          <ToolButton label="Perbesar zoom timeline" disabled={zoomIndex === ZOOM_LEVELS.length - 1} onClick={() => changeZoom(1)}>+</ToolButton>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Edit keyframe">
          <ToolButton label="Salin keyframe terpilih" disabled={!selectedCount} onClick={copySelection}>Salin</ToolButton>
          <ToolButton label="Tempel keyframe di playhead" disabled={!clipboard} onClick={pasteSelection}>Tempel</ToolButton>
          <ToolButton label="Hapus keyframe terpilih" disabled={!selectedCount} onClick={deleteSelection}>Hapus</ToolButton>
          {!!selectedCount && (
            <ToolButton label="Hapus seleksi keyframe" onClick={clearKeySelection}>Batal pilih</ToolButton>
          )}
        </div>
        <span className="text-xs text-[var(--teal)]" aria-live="polite">
          {selectedCount ? `${selectedCount} key dipilih · tarik untuk retime` : "Belum ada key dipilih"}
        </span>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Interpolasi keyframe">
          <span className="mr-1 text-xs text-[var(--dim)]">Interpolasi ke key berikutnya</span>
          <label className="flex min-h-9 items-center gap-2 text-xs text-[var(--dim)]">
            Spin segmen
            <select
              aria-label="Mode spin keyframe"
              value={currentRotationMode}
              disabled={!selectedCount}
              onChange={(event) => {
                if (event.currentTarget.value !== "mixed") changeRotationMode(event.currentTarget.value as "legacy" | "shortest" | "continuous");
              }}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-[var(--text)] disabled:opacity-35"
            >
              <option value="legacy">Legacy</option>
              <option value="shortest">Shortest</option>
              <option value="continuous">Continuous</option>
              {currentRotationMode === "mixed" && <option value="mixed">Campuran</option>}
            </select>
          </label>
          {INTERPOLATION_PREVIEWS.map(({ mode, label, path, description }) => (
            <button
              key={mode}
              type="button"
              aria-label={`Interpolasi ${label}`}
              aria-pressed={currentInterp === mode}
              title={description}
              disabled={!selectedCount}
              onClick={() => changeInterpolation(mode)}
              className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 text-xs disabled:opacity-35 ${
                currentInterp === mode
                  ? "border-[var(--accent)] bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]"
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 32 20" className="h-4 w-7 fill-none stroke-current" strokeWidth="1.6">
                <path d={path} />
              </svg>
              {label}
            </button>
          ))}
        </div>
        <p id={shortcutsId} className="w-full text-[11px] text-[var(--dim)]">
          Fokus timeline: Enter pada key untuk memilih, Ctrl/Cmd-klik untuk tambah atau lepas pilihan, Shift-klik untuk rentang.
          Ctrl/Cmd+C/V untuk salin atau tempel di playhead, Delete untuk hapus, +/− untuk zoom.
          Tempel dibatalkan jika ada benturan di track yang sama, track hilang, atau tujuan di luar clip.
        </p>
      </div>
      <div
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label="Area frame timeline"
        aria-describedby={shortcutsId}
        style={{ scrollPaddingInlineStart: TRACK_LABEL_WIDTH + TIMELINE_PADDING }}
        className="max-w-full overflow-x-auto pb-2 focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[var(--accent)]"
      >
        <div
          className="relative min-w-max"
          style={{ width: TRACK_LABEL_WIDTH + trackWidth + 2 * TIMELINE_PADDING, paddingInline: TIMELINE_PADDING }}
        >
          {/* Playhead */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-[var(--accent)]"
            style={{ left: playheadX }}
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
              style={{ width: trackWidth }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.focus({ preventScroll: true });
                e.currentTarget.setPointerCapture(e.pointerId);
                setPlaying(false);
                const rect = e.currentTarget.getBoundingClientRect();
                setFrame(Math.floor((e.clientX - rect.left) / pixelsPerFrame));
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setFrame(Math.floor((e.clientX - rect.left) / pixelsPerFrame));
              }}
              onKeyDown={(e) => {
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                let nextFrame: number;
                switch (e.key) {
                  case "ArrowRight": nextFrame = frame + 1; break;
                  case "ArrowLeft": nextFrame = frame - 1; break;
                  case "Home": nextFrame = 0; break;
                  case "End": nextFrame = clip.duration - 1; break;
                  default: return;
                }
                e.preventDefault();
                e.stopPropagation();
                setPlaying(false);
                setFrame(nextFrame);
              }}
            >
              {Array.from({ length: clip.duration }, (_, i) => (
                <span
                  key={i}
                  className="absolute top-0 bottom-0 border-l border-[var(--border)]/60"
                  style={{ left: i * pixelsPerFrame }}
                >
                  {i % labelInterval === 0 && (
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
              style={{ width: trackWidth }}
            >
              {clip.markers.map((marker) => (
                <button
                  key={marker.id}
                  type="button"
                  aria-label={`Penanda ${marker.label} di frame ${marker.frame}`}
                  title={`${marker.label} · frame ${marker.frame}`}
                  onClick={() => { setPlaying(false); setFrame(marker.frame); }}
                  className="absolute top-0.5 h-5 -translate-x-1/2 rounded bg-[var(--coral)] px-1 text-[10px] font-bold text-[#2a0a10]"
                  style={{ left: frameCenter(marker.frame) }}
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
                  style={{ width: trackWidth }}
                >
                  {(track?.keys ?? []).map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      aria-label={`Keyframe ${bone.name} frame ${k.frame}`}
                      aria-pressed={selectedTimelineKeys.some(
                        (item) => timelineKeySelectionId(item) === timelineKeySelectionId({ boneId: bone.id, keyId: k.id }),
                      )}
                      title={`${bone.name} · frame ${k.frame} · rotasi ${Math.round(k.rotation)}° · ${k.interp} · tarik untuk memindahkan; Ctrl/Cmd-klik atau Shift-klik untuk memilih beberapa`}
                      onPointerDown={(e) => onTimelineKeyPointerDown(e, bone.id, k.id)}
                      onPointerMove={onTimelineKeyPointerMove}
                      onPointerUp={onTimelineKeyPointerUp}
                      onPointerCancel={onTimelineKeyPointerCancel}
                      onClick={(e) => {
                        if (suppressTimelineClickRef.current) {
                          suppressTimelineClickRef.current = false;
                          return;
                        }
                        setPlaying(false);
                        if (e.detail === 0) {
                          clearKeySelection();
                          const ref = { boneId: bone.id, keyId: k.id };
                          setSelectedTimelineKeys([ref]);
                          timelineSelectionAnchorRef.current = ref;
                        }
                        setFrame(k.frame);
                        inspectSelection({ type: "bone", id: bone.id });
                        setMode("pose");
                      }}
                      className={`absolute top-1/2 touch-none -translate-x-1/2 -translate-y-1/2 rotate-45 border ${
                        selectedTimelineKeys.some(
                          (item) => timelineKeySelectionId(item) === timelineKeySelectionId({ boneId: bone.id, keyId: k.id }),
                        )
                          ? "border-white bg-[var(--teal)] ring-2 ring-white/70"
                          : k.frame === frame
                            ? "border-white bg-[var(--accent)]"
                            : "border-[#7a5a10] bg-[var(--accent)]/80"
                      }`}
                      style={{ left: frameCenter(k.frame), width: keySize, height: keySize }}
                    />
                  ))}
                </div>
              </TimelineRow>
            );
          })}

          {/* Slot transform key tracks */}
          {slotTransformSlots.map((slot) => {
            const track = clip.slotTracks?.find((item) => item.slotId === slot.id);
            return (
              <TimelineRow key={`slot-transform-${slot.id}`} label={`${slot.name} · transform`}>
                <div className="relative h-6 rounded bg-[var(--surface-2)]/70" style={{ width: trackWidth }}>
                  {(track?.keys ?? []).map((key) => {
                    const isSelected = selectedTimelineSlotKeys.some((item) => item.slotId === slot.id && item.keyId === key.id);
                    return (
                      <button
                        key={key.id}
                        type="button"
                        aria-label={`Key transform ${slot.name} frame ${key.frame}`}
                        aria-pressed={isSelected}
                        title={`${slot.name} · frame ${key.frame} · posisi ${Math.round(key.x)}, ${Math.round(key.y)} · rotasi ${Math.round(key.rotation)}° · skala ${key.scaleX.toFixed(2)}, ${key.scaleY.toFixed(2)} · opacity ${Math.round(key.opacity * 100)}% · ${key.interp}`}
                        onPointerDown={(e) => onTimelineSlotKeyPointerDown(e, slot.id, key.id)}
                        onPointerMove={onTimelineSlotKeyPointerMove}
                        onPointerUp={onTimelineSlotKeyPointerUp}
                        onPointerCancel={onTimelineSlotKeyPointerCancel}
                        onClick={(e) => {
                          if (suppressTimelineClickRef.current) {
                            suppressTimelineClickRef.current = false;
                            return;
                          }
                          setPlaying(false);
                          if (e.detail === 0) {
                            clearKeySelection();
                            const ref = { slotId: slot.id, keyId: key.id };
                            setSelectedTimelineSlotKeys([ref]);
                            timelineSlotSelectionAnchorRef.current = ref;
                          }
                          setFrame(key.frame);
                          inspectSelection({ type: "slot", id: slot.id });
                        }}
                        className={`absolute top-1/2 touch-none -translate-x-1/2 -translate-y-1/2 rounded-full border ${
                          isSelected ? "border-white bg-[var(--teal)] ring-2 ring-white/70" : key.frame === frame ? "border-white bg-[var(--accent)]" : "border-[#7a5a10] bg-[var(--accent)]/80"
                        }`}
                        style={{ left: frameCenter(key.frame), width: keySize, height: keySize }}
                      />
                    );
                  })}
                </div>
              </TimelineRow>
            );
          })}

          {!!clip.cameraKeys?.length && (
            <TimelineRow label="Kamera">
              <div className="relative h-6 rounded bg-[var(--surface-2)]/70" style={{ width: trackWidth }}>
                {clip.cameraKeys.map((key) => (
                  <button key={key.id} type="button" aria-label={`Key kamera frame ${key.frame}`}
                    title={`Kamera · frame ${key.frame} · ${key.interp}`}
                    onClick={() => openCameraAt(key.frame)}
                    className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-[var(--teal)] ${key.frame === frame ? "bg-[var(--teal)]" : "bg-[var(--bg)]"}`}
                    style={{ left: frameCenter(key.frame), width: keySize, height: keySize }} />
                ))}
              </div>
            </TimelineRow>
          )}
          {audio && timelineAudioAsset && (
            <TimelineRow label="Audio">
              <div className="relative h-6 rounded bg-[var(--surface-2)]/70" style={{ width: trackWidth }}>
                <span className={`absolute top-1 truncate rounded bg-[var(--accent)]/25 px-1 text-xs ${audio.muted ? "opacity-50" : ""}`}
                  title={`${timelineAudioAsset.name}${audio.muted ? " · dibisukan" : ""}`}
                  style={{ left: audio.startFrame * pixelsPerFrame,
                    width: Math.min(clip.duration - audio.startFrame, (timelineAudioAsset.duration - audio.offsetSeconds) * doc.fps) * pixelsPerFrame }}>
                  ♪ {timelineAudioAsset.name}
                </span>
              </div>
            </TimelineRow>
          )}
          {clip.ikTracks?.map((track) => {
            const name = doc.bones.find((bone) => bone.id === track.lowerBoneId)?.name ?? track.lowerBoneId;
            return (
              <TimelineRow key={`ik-${track.lowerBoneId}`} label={`${name} · IK`}>
                <div className="relative h-6 rounded bg-[var(--surface-2)]/70" style={{ width: trackWidth }}>
                  {track.keys.map((key) => (
                    <button
                      key={key.id}
                      type="button"
                      aria-label={`Key target IK ${name} frame ${key.frame}`}
                      title={`${name} · frame ${key.frame} · ${key.locked ? "Terkunci" : `${Math.round(key.blend * 100)}% IK`}`}
                      onClick={() => {
                        clearKeySelection();
                        activateIK();
                        setFrame(key.frame);
                        inspectSelection({ type: "bone", id: track.lowerBoneId });
                      }}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-[var(--accent)] ${key.frame === frame ? "bg-[var(--accent)]" : "bg-[var(--bg)]"}`}
                      style={{ left: frameCenter(key.frame), width: keySize, height: keySize }}
                    />
                  ))}
                </div>
              </TimelineRow>
            );
          })}

          {meshSlots.map((slot) => (
            <TimelineRow key={`mesh-${slot.id}`} label={`${slot.name} · mesh`}>
              <div className="relative h-6 rounded bg-[var(--surface-2)]/70" style={{ width: trackWidth }}>
                {(clip.meshTracks?.find((track) => track.slotId === slot.id)?.keys ?? []).map((key) => (
                  <button
                    key={key.id}
                    type="button"
                    aria-label={`Key deformasi ${slot.name} frame ${key.frame}`}
                    title={`${slot.name} · deformasi · frame ${key.frame} · ${key.interp}`}
                    onClick={() => {
                      setPlaying(false);
                      setMode("pose");
                      setFrame(key.frame);
                      inspectSelection({ type: "slot", id: slot.id });
                    }}
                    className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[var(--teal)] ${key.frame === frame ? "bg-[var(--teal)]" : "bg-[var(--bg)]"}`}
                    style={{ left: frameCenter(key.frame), width: keySize, height: keySize }}
                  />
                ))}
              </div>
            </TimelineRow>
          ))}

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
                  style={{ width: trackWidth }}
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
                        inspectSelection({ type: "slot", id: slot.id });
                      }}
                      className={`absolute top-0.5 h-5 overflow-hidden rounded border text-[10px] font-semibold ${
                        block.repeat
                          ? "border-[var(--teal)]/40 bg-[var(--teal)]/15 text-[var(--teal)]/80"
                          : "border-[var(--teal)] bg-[var(--teal)]/30 text-[#c9fff6]"
                      }`}
                      style={{
                        left: block.start * pixelsPerFrame + 1,
                        width: block.duration * pixelsPerFrame - 2,
                      }}
                    >
                      {block.index + 1}
                    </button>
                  ))}
                </div>
              </TimelineRow>
            );
          })}
          {boneTracks.length === 0 && slotTransformSlots.length === 0 && sequenceSlots.length === 0 && meshSlots.length === 0 && !clip.ikTracks?.length && !clip.cameraKeys?.length && !clip.audio && (
            <p className="py-2 pl-36 text-xs text-[var(--dim)]">
              Belum ada track. Pilih bone lalu tambah keyframe, atau impor
              urutan frame per frame.
            </p>
          )}
        </div>
      </div>
      </>}
    </section>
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
