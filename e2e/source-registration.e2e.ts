import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readProjectArchive } from "../src/projectArchive";
import type { ProjectDoc } from "../src/model";

const SOURCE_WIDTH = 12;
const SOURCE_HEIGHT = 10;
const CROP = { x: 2, y: 1, width: 7, height: 7 };
const PART_NAME = "Registration crop";

function sourcePixel(x: number, y: number): number[] {
  return [(17 + x * 29 + y * 3) % 256, (31 + y * 37 + x * 5) % 256, (53 + x * 11 + y * 19) % 256, 255];
}

async function downloadArchive(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Ekspor cadangan proyek yang bisa diedit", exact: true }).click(),
  ]);
  return new Uint8Array(await readFile((await download.path())!));
}

test("offline crop survives project archive and restores at its registered source scale", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === "http://127.0.0.1:4178" ? route.continue() : route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Proyek baru", exact: true }).click();
  await page.getByLabel("Nama proyek baru").fill("Session 06 source registration");
  await page.locator('input[name="template-proyek"][value="kosong"]').check();
  await page.getByRole("button", { name: "Buat proyek", exact: true }).click();

  const sourcePng = await page.evaluate(async ({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    const pixels = ctx.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        pixels.data.set([(17 + x * 29 + y * 3) % 256, (31 + y * 37 + x * 5) % 256, (53 + x * 11 + y * 19) % 256, 255], i);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return Array.from(new Uint8Array(await (await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"))).arrayBuffer()));
  }, { width: SOURCE_WIDTH, height: SOURCE_HEIGHT });

  await page.getByRole("button", { name: "Buka ruang potong gambar: potong gambar karakter utuh di dalam aplikasi", exact: true }).click();
  await page.getByLabel("Impor gambar karakter utuh untuk dipotong").setInputFiles({
    name: "registration-source.png", mimeType: "image/png", buffer: Buffer.from(sourcePng),
  });
  await expect(page.getByRole("img", { name: /Gambar sumber registration-source, 12 kali 10 piksel/ })).toBeVisible();
  await page.getByRole("button", { name: "Alat crop kotak" }).click();
  await page.getByLabel("Seleksi X").fill(String(CROP.x));
  await page.getByLabel("Seleksi Y").fill(String(CROP.y));
  await page.getByLabel("Lebar seleksi").fill(String(CROP.width));
  await page.getByLabel("Tinggi seleksi").fill(String(CROP.height));
  await page.getByRole("button", { name: "Peran Lainnya", exact: true }).click();
  await page.getByLabel("Nama bagian hasil potongan").fill(PART_NAME);
  await page.getByRole("button", { name: `Jadikan bagian: ${PART_NAME}`, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `Bagian "${PART_NAME}"` })).toBeVisible();
  await page.getByRole("button", { name: "Kembali ke stage", exact: true }).click();

  const firstArchiveBytes = await downloadArchive(page);
  const firstArchive = await readProjectArchive(new Blob([firstArchiveBytes]));
  const firstDoc = JSON.parse(firstArchive.doc) as ProjectDoc;
  const firstPart = firstDoc.slots.find((slot) => slot.name === PART_NAME)!;
  if (firstPart.attachment.kind !== "sprite") throw new Error("Cropped part is not a sprite.");
  const firstAsset = firstDoc.assets.find((asset) => asset.id === firstPart.attachment.assetId)!;
  expect(firstAsset.slice).toMatchObject({
    sourceId: expect.any(String), kind: "kotak", rect: CROP, canvasOffsetX: 0, canvasOffsetY: 0,
  });
  expect(firstAsset.width).toBe(CROP.width);
  expect(firstAsset.height).toBe(CROP.height);
  const firstSource = firstDoc.artworkSources!.find((source) => source.id === firstAsset.slice!.sourceId)!;
  const sourceAsset = firstDoc.assets.find((asset) => asset.id === firstSource.assetId)!;
  expect(sourceAsset).toMatchObject({ width: SOURCE_WIDTH, height: SOURCE_HEIGHT, mime: "image/png" });
  expect(firstSource.scale).not.toBe(1);
  const archivedSource = firstArchive.assets.find((asset) => asset.oldKey === sourceAsset.blobKey)!;
  const archivedSourcePixels = await page.evaluate(async ({ bytes, width, height }) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    return Array.from(ctx.getImageData(0, 0, width, height).data);
  }, { bytes: Array.from(new Uint8Array(await archivedSource.blob.arrayBuffer())), width: SOURCE_WIDTH, height: SOURCE_HEIGHT });
  expect(archivedSourcePixels).toEqual(Array.from({ length: SOURCE_HEIGHT }, (_, y) =>
    Array.from({ length: SOURCE_WIDTH }, (_, x) => sourcePixel(x, y)).flat(),
  ).flat());
  const archivedCrop = firstArchive.assets.find((asset) => asset.oldKey === firstAsset.blobKey)!;
  const archivedCropPixels = await page.evaluate(async ({ bytes, width, height }) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    return Array.from(ctx.getImageData(0, 0, width, height).data);
  }, { bytes: Array.from(new Uint8Array(await archivedCrop.blob.arrayBuffer())), width: CROP.width, height: CROP.height });
  expect(archivedCropPixels).toEqual(Array.from({ length: CROP.height }, (_, y) =>
    Array.from({ length: CROP.width }, (_, x) => sourcePixel(CROP.x + x, CROP.y + y)).flat(),
  ).flat());

  await page.getByLabel("Impor cadangan proyek animasi", { exact: true }).setInputFiles({
    name: "source-registration.animproj", mimeType: "application/zip", buffer: Buffer.from(firstArchiveBytes),
  });
  await expect(page.getByRole("status").filter({ hasText: /berhasil diimpor sebagai salinan baru dan dibuka/ })).toBeVisible();
  const restoredBytes = await downloadArchive(page);
  const restoredArchive = await readProjectArchive(new Blob([restoredBytes]));
  const restoredDoc = JSON.parse(restoredArchive.doc) as ProjectDoc;
  const restoredPart = restoredDoc.slots.find((slot) => slot.name === PART_NAME)!;
  if (restoredPart.attachment.kind !== "sprite") throw new Error("Restored cropped part is not a sprite.");
  const restoredAsset = restoredDoc.assets.find((asset) => asset.id === restoredPart.attachment.assetId)!;
  const slice = restoredAsset.slice!;
  const source = restoredDoc.artworkSources!.find((entry) => entry.id === slice.sourceId)!;
  expect(slice).toMatchObject({ sourceId: expect.any(String), rect: CROP, canvasOffsetX: 0, canvasOffsetY: 0 });
  expect(restoredAsset).toMatchObject({ width: CROP.width, height: CROP.height });
  expect(source.scale).not.toBe(1);
  expect(restoredPart.sourceId).toBe(source.id);

  const renderAssets = await Promise.all(restoredDoc.assets.filter((asset) => asset.kind === "blob").map(async (asset) => {
    const archivedAsset = restoredArchive.assets.find((entry) => entry.oldKey === asset.blobKey)!;
    return {
      assetId: asset.id,
      mimeType: archivedAsset.mimeType,
      bytes: Array.from(new Uint8Array(await archivedAsset.blob.arrayBuffer())),
    };
  }));
  const rendered = await page.evaluate(async ({ doc, assets, partAssetId, sourceAssetId, sourceEntry, rect }) => {
    // Load the renderer in the browser realm because it creates a DOM canvas there.
    const { renderFrameCanvas } = await import("/src/canvasRenderer.ts");
    const images = new Map<string, HTMLImageElement>();
    for (const asset of assets) {
      const image = new Image();
      image.src = URL.createObjectURL(new Blob([new Uint8Array(asset.bytes)], { type: asset.mimeType }));
      await image.decode();
      images.set(asset.assetId, image);
    }
    const canvas = renderFrameCanvas(doc, 0, images, 1);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const left = Math.round(sourceEntry.x + rect.x * sourceEntry.scale);
    const top = Math.round(sourceEntry.y + rect.y * sourceEntry.scale);
    const side = Math.round(rect.width * sourceEntry.scale);
    const registeredPixels = Array.from({ length: rect.height }, (_, y) =>
      Array.from({ length: rect.width }, (_, x) => {
        const stageX = Math.floor(left + (x + 0.5) * sourceEntry.scale);
        const stageY = Math.floor(top + (y + 0.5) * sourceEntry.scale);
        return Array.from(ctx.getImageData(stageX, stageY, 1, 1).data);
      }),
    ).flat(2);
    const centerSourceX = rect.x + Math.floor(rect.width / 2);
    const centerSourceY = rect.y + Math.floor(rect.height / 2);
    const expectedCenter = [
      Math.floor(sourceEntry.x + (centerSourceX + 0.5) * sourceEntry.scale),
      Math.floor(sourceEntry.y + (centerSourceY + 0.5) * sourceEntry.scale),
    ];
    const center = Array.from(ctx.getImageData(expectedCenter[0], expectedCenter[1], 1, 1).data);
    return { width: canvas.width, height: canvas.height, left, top, side, registeredPixels, center, expectedCenter, partAssetId, sourceAssetId };
  }, {
    doc: restoredDoc,
    assets: renderAssets,
    partAssetId: restoredAsset.id,
    sourceAssetId: restoredDoc.artworkSources!.find((entry) => entry.id === slice.sourceId)!.assetId,
    sourceEntry: source,
    rect: slice.rect,
  });
  expect(rendered).toMatchObject({ width: restoredDoc.width, height: restoredDoc.height, side: CROP.width * source.scale });
  expect(rendered.left).toBe(Math.round(source.x + CROP.x * source.scale));
  expect(rendered.top).toBe(Math.round(source.y + CROP.y * source.scale));
  const expectedRegisteredPixels = Array.from({ length: CROP.height }, (_, y) =>
    Array.from({ length: CROP.width }, (_, x) => sourcePixel(CROP.x + x, CROP.y + y)).flat(),
  ).flat();
  expect(rendered.registeredPixels).toEqual(expectedRegisteredPixels);
  expect(rendered.center.slice(0, 3)).toEqual(sourcePixel(CROP.x + Math.floor(CROP.width / 2), CROP.y + Math.floor(CROP.height / 2)).slice(0, 3));
});
