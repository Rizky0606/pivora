import { useEffect, useRef, useState } from "react";
import type { ImageSource } from "./canvasRenderer";

type Point = { x: number; y: number };
type Tool = "brush" | "eraser";
type Stroke = { tool: Tool; color: string; size: number; opacity: number; points: Point[] };
type Edit = Stroke | { tool: "clear" };
type Session = {
  key: string;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  source: ImageSource;
  past: Edit[];
  future: Edit[];
  pending: { pointerId: number; stroke: Stroke } | null;
};

function drawPoint(ctx: CanvasRenderingContext2D, stroke: Stroke, point: Point, previous?: Point) {
  ctx.save();
  ctx.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";
  ctx.globalAlpha = stroke.tool === "eraser" ? 1 : stroke.opacity;
  ctx.fillStyle = ctx.strokeStyle = stroke.color;
  ctx.beginPath();
  if (previous) {
    ctx.lineWidth = stroke.size;
    ctx.lineCap = "round";
    ctx.moveTo(previous.x, previous.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  } else {
    ctx.arc(point.x, point.y, stroke.size / 2, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}

function replay(session: Session) {
  const { context, canvas, source } = session;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const edit of session.past) {
    if (edit.tool === "clear") context.clearRect(0, 0, canvas.width, canvas.height);
    else edit.points.forEach((point, index) => drawPoint(context, edit, point, edit.points[index - 1]));
  }
}

export function useCelPainter({ key, image, width, height, repaint }: {
  key: string | undefined;
  image: ImageSource | null | undefined;
  width: number | undefined;
  height: number | undefined;
  repaint: () => void;
}) {
  const sessionRef = useRef<Session | null>(null);
  const [sourceCanvas, setSourceCanvas] = useState<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState("#202020");
  const [size, setSize] = useState(12);
  const [opacity, setOpacity] = useState(1);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    setHistory({ undo: false, redo: false });
    setSourceCanvas(null);
    if (!key || !image || !width || !height) return;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(image, 0, 0, width, height);
    sessionRef.current = { key, context, canvas, source: image, past: [], future: [], pending: null };
    setSourceCanvas({ key, canvas });
    return () => {
      sessionRef.current = null;
      // The PNG encoder may still be reading this canvas after the session closed.
      if (!savingRef.current) canvas.width = canvas.height = 0;
    };
  }, [key, image, width, height]);

  const sessionNow = () => sessionRef.current?.key === key && !savingRef.current ? sessionRef.current : null;
  const syncHistory = (session: Session) => setHistory({ undo: session.past.length > 0, redo: session.future.length > 0 });
  const push = (session: Session, edit: Edit) => {
    session.past.push(edit);
    session.future.length = 0;
    syncHistory(session);
  };
  const start = (pointerId: number, point: Point): boolean => {
    const session = sessionNow();
    if (!session || session.pending || point.x < 0 || point.y < 0 || point.x >= session.canvas.width || point.y >= session.canvas.height) return false;
    const stroke = { tool, color, size, opacity, points: [point] };
    session.pending = { pointerId, stroke };
    drawPoint(session.context, stroke, point);
    repaint();
    return true;
  };
  const move = (pointerId: number, point: Point) => {
    const session = sessionNow();
    if (!session || session.pending?.pointerId !== pointerId) return;
    const { stroke } = session.pending;
    const previous = stroke.points[stroke.points.length - 1]!;
    if (Math.hypot(point.x - previous.x, point.y - previous.y) < 0.25) return;
    stroke.points.push(point);
    drawPoint(session.context, stroke, point, previous);
    repaint();
  };
  const finish = (pointerId: number, cancelled: boolean) => {
    const session = sessionNow();
    if (!session || session.pending?.pointerId !== pointerId) return;
    const { stroke } = session.pending;
    session.pending = null;
    if (!cancelled) push(session, stroke);
    else {
      replay(session);
      repaint();
    }
  };
  const clear = () => {
    const session = sessionNow();
    if (!session || session.pending) return;
    session.context.clearRect(0, 0, session.canvas.width, session.canvas.height);
    push(session, { tool: "clear" });
    repaint();
  };
  const traverse = (redo: boolean) => {
    const session = sessionNow();
    if (!session || session.pending) return;
    const edit = (redo ? session.future : session.past).pop();
    if (!edit) return;
    (redo ? session.past : session.future).push(edit);
    replay(session);
    syncHistory(session);
    repaint();
  };
  const save = async (onSave: (canvas: HTMLCanvasElement) => Promise<void>) => {
    const session = sessionNow();
    if (!session || session.pending || !session.past.length) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await onSave(session.canvas);
    } finally {
      if (sessionRef.current !== session) session.canvas.width = session.canvas.height = 0;
      savingRef.current = false;
      setSaving(false);
    }
  };
  return {
    canvas: sourceCanvas?.key === key ? sourceCanvas?.canvas ?? null : null,
    history, tool, setTool, color, setColor, size, setSize, opacity, setOpacity, saving,
    start, move, finish, clear, traverse, save,
  };
}

export type CelPainter = ReturnType<typeof useCelPainter>;
