import { describe, expect, it } from "vitest";
import { drawScene, type ImageSource } from "./canvasRenderer";
import { createGridMesh } from "./mesh";
import { blankDoc } from "./model";

describe("mesh rendering", () => {
  it("clips each triangle before mapping its UVs, preserving alpha and the stage mirror", () => {
    const doc = blankDoc(200, 100, 24, "Mesh");
    doc.flipX = true;
    const mesh = createGridMesh("ink", 1, 1);
    mesh.vertices[2]!.x = 0.5;
    mesh.vertices[2]!.y = 0;
    mesh.vertices[3]!.x = 1.5;
    mesh.vertices[3]!.y = 2;
    mesh.triangles.push([0, 1, 2], [0, 0, 1]);
    doc.assets.push({ id: "ink", name: "Ink", kind: "blob", width: 20, height: 10 });
    doc.slots.push({
      id: "slot", name: "Mesh", boneId: null, visible: true, locked: false, z: 0,
      x: 20, y: 30, rotation: 0, scaleX: 1, scaleY: 1, opacity: 0.5, pivotX: 0, pivotY: 0,
      attachment: mesh,
    });
    const image = {} as ImageSource;
    const operations: unknown[][] = [];
    const ctx = {
      globalAlpha: 1,
      save() { operations.push(["save"]); },
      restore() { operations.push(["restore"]); },
      translate(...args: [number, number]) { operations.push(["translate", ...args]); },
      scale(...args: [number, number]) { operations.push(["scale", ...args]); },
      beginPath() { operations.push(["begin"]); },
      moveTo(x: number, y: number) { operations.push(["move", x, y]); },
      lineTo(x: number, y: number) { operations.push(["line", x, y]); },
      closePath() { operations.push(["close"]); },
      clip() { operations.push(["clip"]); },
      transform(...args: number[]) { operations.push(["transform", ...args.map((value) => value + 0)]); },
      drawImage(source: ImageSource, ...args: number[]) {
        operations.push(["image", source, this.globalAlpha, ...args]);
      },
    };
    drawScene(ctx as unknown as CanvasRenderingContext2D, doc, 0, new Map([["ink", image]]), {
      onionSkin: false, onionOpacity: 0, background: false,
    });
    expect(operations).toEqual([
      ["save"], ["translate", 200, 0], ["scale", -1, 1],
      ["save"], ["begin"], ["move", 20, 30], ["line", 40, 30], ["line", 50, 50], ["close"], ["clip"],
      ["transform", 20, 0, 10, 20, 20, 30], ["image", image, 0.5, 0, 0, 1, 1], ["restore"],
      ["save"], ["begin"], ["move", 20, 30], ["line", 50, 50], ["line", 30, 30], ["close"], ["clip"],
      ["transform", 20, 20, 10, 0, 20, 30], ["image", image, 0.5, 0, 0, 1, 1], ["restore"],
      ["restore"],
    ]);
  });
});

describe("cel rendering", () => {
  it("registers shared-image exposures separately and previews only the exact active exposure", () => {
    const doc = blankDoc(640, 480, 24, "Cel");
    doc.assets.push({ id: "ink", name: "Ink", kind: "blob", blobKey: "ink.png", width: 20, height: 10, mime: "image/png" });
    doc.slots.push({
      id: "slot", name: "Cel", boneId: null, visible: true, locked: false, z: 0,
      x: 30, y: 40, rotation: 90, scaleX: 2, scaleY: 1, opacity: 0.5, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sequence", loop: false, frames: [
        { id: "original", assetId: "ink", duration: 1 },
        { id: "duplicate", assetId: "ink", duration: 1, offsetX: 2, offsetY: -3 },
      ] },
    });
    const original = {} as ImageSource;
    const preview = {} as ImageSource;
    const layers: { image: ImageSource; x: number; y: number; opacity: number }[] = [];
    const ctx = {
      globalAlpha: 1,
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
      drawImage(image: ImageSource, x: number, y: number) {
        layers.push({ image, x, y, opacity: this.globalAlpha });
      },
    };
    const images = new Map([["ink", original]]);
    const options = {
      onionSkin: true, onionOpacity: 0.5, background: false,
      previewCel: { slotId: "slot", assetId: "ink", frameId: "duplicate", image: preview },
    };

    drawScene(ctx as unknown as CanvasRenderingContext2D, doc, 1, images, options);
    expect(layers.map(({ x, y, opacity }) => [x, y, opacity])).toEqual([[-10, -5, 0.25], [-8, -8, 0.5]]);
    expect(layers[0]?.image).toBe(original);
    expect(layers[1]?.image).toBe(preview);

    layers.length = 0;
    drawScene(ctx as unknown as CanvasRenderingContext2D, doc, 0, images, options);
    expect(layers.map(({ x, y, opacity }) => [x, y, opacity])).toEqual([[-8, -8, 0.25], [-10, -5, 0.5]]);
    expect(layers[0]?.image).toBe(original);
    expect(layers[1]?.image).toBe(original);
  });
});
