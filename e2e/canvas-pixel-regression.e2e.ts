import { expect, test } from "@playwright/test";
import type { ProjectDoc } from "../src/model";

test("Canvas2D preview and export match a synthetic RGBA pixel golden", async ({ page }) => {
  const assetId = "synthetic-pixels";
  const doc: ProjectDoc = {
    schemaVersion: 1,
    name: "Canvas pixel golden",
    width: 5,
    height: 3,
    fps: 24,
    background: "#102030",
    assets: [{ id: assetId, name: "Synthetic pixels", kind: "blob", blobKey: "not-loaded", width: 2, height: 1 }],
    bones: [],
    slots: [{
      id: "pixel-slot",
      name: "Synthetic pixels",
      boneId: null,
      visible: true,
      locked: false,
      z: 0,
      x: 2,
      y: 1,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 0.5,
      pivotX: 0.5,
      pivotY: 0,
      attachment: { kind: "sprite", assetId },
    }],
    clips: [{ id: "pixel-clip", name: "Frame", duration: 1, loop: false, tracks: [], markers: [] }],
    activeClipId: "pixel-clip",
    flipX: true,
  };

  // Only the local Vite origin is permitted; this renderer fixture needs no external services or assets.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === "http://127.0.0.1:4178" ? route.continue() : route.abort();
  });
  await page.goto("/");

  const { exported, preview } = await page.evaluate(async ({ doc, assetId }) => {
    // The renderer needs the browser's document and native Canvas2D context, so it must load in this page realm.
    const { drawScene, renderFrameCanvas } = await import("/src/canvasRenderer.ts");
    const source = document.createElement("canvas");
    source.width = 2;
    source.height = 1;
    source.getContext("2d")!.putImageData(new ImageData(Uint8ClampedArray.from([
      200, 100, 40, 255,
      40, 100, 200, 255,
    ]), 2, 1), 0, 0);
    const images = new Map([[assetId, source]]);

    const exportCanvas = renderFrameCanvas(doc, 0, images, 1);
    const previewCanvas = document.createElement("canvas");
    previewCanvas.width = doc.width;
    previewCanvas.height = doc.height;
    drawScene(previewCanvas.getContext("2d")!, doc, 0, images, {
      onionSkin: false,
      onionOpacity: 0,
      background: true,
    });

    const pixels = (canvas: HTMLCanvasElement) => Array.from(
      canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data,
    );
    return { exported: pixels(exportCanvas), preview: pixels(previewCanvas) };
  }, { doc, assetId });

  // The half-alpha source colors over [16,32,48] yield [108,66,44] and [28,66,124].
  // The centered pivot places the two texels at x=1,2 before stage mirroring swaps them to x=3,2.
  const background = [16, 32, 48, 255];
  const golden = [
    ...background, ...background, ...background, ...background, ...background,
    ...background, ...background, 28, 66, 124, 255, 108, 66, 44, 255, ...background,
    ...background, ...background, ...background, ...background, ...background,
  ];
  expect(exported).toEqual(golden);
  expect(preview).toEqual(exported);
});
