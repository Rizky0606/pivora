import { afterEach, describe, expect, it, vi } from "vitest";
import { renderFrameCanvas, drawScene, type ImageSource } from "./canvasRenderer";
import { createGridMesh } from "./mesh";
import { blankDoc } from "./model";

function sceneFixture() {
  const doc = blankDoc(100, 100, 24, "Rest ghost");
  const root = doc.bones[0]!;
  doc.clips[0]!.tracks.push({
    boneId: root.id,
    keys: [{ id: "move", frame: 0, x: 70, y: 60, rotation: 90, interp: "linear" }],
  });
  const asset = { id: "ink", name: "Ink", kind: "blob" as const, width: 20, height: 10 };
  doc.assets.push(asset);
  doc.slots.push({
    id: "body", name: "Body", boneId: root.id, visible: true, locked: false, z: 0,
    x: 10, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
    attachment: { kind: "sprite", assetId: asset.id },
  });
  const image = {} as ImageSource;
  return { doc, image, images: new Map([[asset.id, image]]) };
}

function traceContext() {
  const draws: { image: ImageSource; x: number; y: number; alpha: number }[] = [];
  const points: { x: number; y: number }[] = [];
  const stack: { alpha: number; x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  const ctx = {
    globalAlpha: 1,
    save() { stack.push({ alpha: this.globalAlpha, x, y }); },
    restore() {
      const state = stack.pop();
      if (state) {
        this.globalAlpha = state.alpha;
        x = state.x;
        y = state.y;
      }
    },
    translate(nextX: number, nextY: number) { x = nextX; y = nextY; },
    rotate() {},
    scale() {},
    beginPath() {},
    moveTo(pointX: number, pointY: number) { points.push({ x: pointX, y: pointY }); },
    lineTo(pointX: number, pointY: number) { points.push({ x: pointX, y: pointY }); },
    closePath() {},
    clip() {},
    transform() {},
    setTransform() {},
    clearRect() {},
    drawImage(image: ImageSource) { draws.push({ image, x, y, alpha: this.globalAlpha }); },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, draws, points };
}

afterEach(() => vi.unstubAllGlobals());

describe("rest-pose ghost rendering", () => {
  it("draws artwork at bone rest positions", () => {
    const { doc, image, images } = sceneFixture();
    const { ctx, draws } = traceContext();
    drawScene(ctx, doc, 0, images, {
      onionSkin: false, onionOpacity: 0, background: false, restPoseGhost: true,
    });

    expect(draws).toEqual([
      { image, x: 60, y: 85, alpha: 0.5 },
      { image, x: 70, y: 70, alpha: 1 },
    ]);
  });

  it("uses the mesh attachment's rest-pose pivot and mesh geometry", () => {
    const { doc, images } = sceneFixture();
    const mesh = createGridMesh("ink", 1, 1);
    doc.slots[0]!.attachment = mesh;
    const { ctx, points } = traceContext();
    drawScene(ctx, doc, 0, images, {
      onionSkin: false, onionOpacity: 0, background: false, restPoseGhost: true,
    });

    expect(points.slice(0, 6)).toEqual([
      { x: 50, y: 80 }, { x: 70, y: 80 }, { x: 70, y: 90 },
      { x: 50, y: 80 }, { x: 70, y: 90 }, { x: 50, y: 90 },
    ]);
    expect(points[6]).toEqual({ x: 75, y: 60 });
  });
  it("uses the active exposure for the ghost while normal onion skin keeps neighbors", () => {
    const { doc, image, images } = sceneFixture();
    const previous = {} as ImageSource;
    const next = {} as ImageSource;
    doc.assets.push(
      { id: "previous", name: "Previous", kind: "blob", width: 20, height: 10 },
      { id: "next", name: "Next", kind: "blob", width: 20, height: 10 },
    );
    images.set("previous", previous);
    images.set("next", next);
    doc.slots[0]!.attachment = {
      kind: "sequence", loop: true, frames: [
        { id: "previous", assetId: "previous", duration: 1 },
        { id: "current", assetId: "ink", duration: 1 },
        { id: "next", assetId: "next", duration: 1 },
      ],
    };
    const { ctx, draws } = traceContext();
    const savedDoc = JSON.stringify(doc);
    drawScene(ctx, doc, 1, images, {
      onionSkin: true, onionOpacity: 0.5, background: false, restPoseGhost: true,
    });

    expect(draws).toEqual([
      { image, x: 60, y: 85, alpha: 0.5 },
      { image: previous, x: 70, y: 70, alpha: 0.5 },
      { image: next, x: 70, y: 70, alpha: 0.5 },
      { image, x: 70, y: 70, alpha: 1 },
    ]);
    expect(JSON.stringify(doc)).toBe(savedDoc);
  });

  it("keeps renderFrameCanvas on the ordinary animated path when no editor ghost option is passed", () => {
    const { doc, image, images } = sceneFixture();
    const { ctx, draws } = traceContext();
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    vi.stubGlobal("document", { createElement: () => canvas });

    expect(renderFrameCanvas(doc, 0, images, 1)).toBe(canvas);
    expect(draws).toEqual([{ image, x: 70, y: 70, alpha: 1 }]);
  });
});
