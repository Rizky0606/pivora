import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { blankDoc, type ProjectDoc } from "../src/model";
import { createProjectArchive, readProjectArchive } from "../src/projectArchive";

test("drag a clip IK target and pole, pin the foot, and export the constrained pose", async ({ page }) => {
  await page.goto("/");
  const project = blankDoc(1024, 1024, 24, "Lutut uji IK");
  const root = project.bones[0]!;
  root.restX = 512;
  root.restY = 350;
  project.bones.push(
    { id: "upper", name: "Paha uji", parentId: root.id, restX: 0, restY: 0, restRotation: 0, length: 125 },
    { id: "lower", name: "Betis uji", parentId: "upper", restX: 0, restY: 125, restRotation: -30, length: 125 },
  );
  const clip = project.clips[0]!;
  clip.loop = false;
  clip.duration = 12;
  clip.tracks.push({ boneId: root.id, keys: [
    { id: "root-start", frame: 0, x: 512, y: 350, rotation: 0, interp: "linear" },
    { id: "root-end", frame: 8, x: 565, y: 350, rotation: 0, interp: "linear" },
  ] });
  const png = await page.evaluate(() => {
    const canvas = new OffscreenCanvas(20, 20);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#a324f1";
    ctx.fillRect(0, 0, 20, 20);
    return canvas.convertToBlob({ type: "image/png" }).then(async (blob) => Array.from(new Uint8Array(await blob.arrayBuffer())));
  });
  project.assets.push({ id: "foot-art", name: "Kaki", kind: "blob", blobKey: "foot-ink", width: 20, height: 20, mime: "image/png" });
  project.slots.push({
    id: "foot", name: "Kaki uji", boneId: "lower", attachment: { kind: "sprite", assetId: "foot-art" },
    visible: true, locked: false, z: 0, x: 0, y: 125, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
  });
  const archive = await createProjectArchive(project.name, JSON.stringify(project), [
    { blobKey: "foot-ink", name: "Kaki.png", mimeType: "image/png", blob: new Blob([Uint8Array.from(png)], { type: "image/png" }) },
  ]);
  await page.getByLabel("Impor cadangan proyek animasi", { exact: true }).setInputFiles({
    name: "lutut.animproj", mimeType: "application/zip", buffer: Buffer.from(await archive.arrayBuffer()),
  });
  await expect(page.getByText(/berhasil diimpor sebagai salinan baru dan dibuka/)).toBeVisible();
  await page.getByRole("button", { name: "Buka timeline" }).click();
  const playhead = page.getByRole("slider", { name: "Scrub playhead" });
  await playhead.press("Home");
  await page.getByRole("button", { name: "Objek", exact: true }).click();
  await page.getByRole("button", { name: "Pilih bone Betis uji" }).click();
  const inspector = page.getByRole("region", { name: "IK lanjutan", exact: true });
  await inspector.getByRole("button", { name: "Tambah constraint IK" }).click();
  const keyAt = (frame: number) => page.getByRole("button", { name: `Key target IK Betis uji frame ${frame}`, exact: true });
  await expect(keyAt(0)).toBeVisible();
  const targetX = inspector.getByLabel("Target X", { exact: true });
  const targetY = inspector.getByLabel("Target Y", { exact: true });
  const poleX = inspector.getByLabel("Pole X", { exact: true });
  const poleY = inspector.getByLabel("Pole Y", { exact: true });
  await targetX.fill("520");
  await targetY.fill("550");
  await inspector.getByRole("checkbox", { name: "Gunakan pole" }).check();
  await poleX.fill("620");
  await poleY.fill("443");
  await inspector.getByRole("button", { name: "Aktifkan alat IK" }).click();

  const canvas = page.getByRole("img", { name: /^Stage animasi/ });
  async function drag(x: number, y: number, dx: number, dy: number) {
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + x * box.width / 1024, box.y + y * box.height / 1024);
    await page.mouse.down();
    await page.mouse.move(box.x + (x + dx) * box.width / 1024, box.y + (y + dy) * box.height / 1024, { steps: 5 });
    await page.mouse.up();
  }
  await drag(520, 550, 20, -10);
  await expect.poll(async () => Number(await targetX.inputValue())).toBeGreaterThan(536);
  await drag(620, 443, 22, 0);
  await expect.poll(async () => Number(await poleX.inputValue())).toBeGreaterThan(638);
  await inspector.getByRole("checkbox", { name: "Batasi bone bawah" }).check();
  await inspector.getByLabel("Minimum bone bawah (°)").fill("-125");
  await inspector.getByLabel("Maksimum bone bawah (°)").fill("125");
  const pinned = { x: Math.round(Number(await targetX.inputValue())), y: Math.round(Number(await targetY.inputValue())) };
  await inspector.getByRole("checkbox", { name: "Kunci kaki" }).check();
  await page.getByRole("button", { name: "Alat Geser" }).click();
  await page.getByRole("button", { name: "Sembunyikan bone" }).click();

  const readPixel = () => canvas.evaluate((surface: HTMLCanvasElement, point) => {
    const context = surface.getContext("2d")!;
    return Array.from(context.getImageData(surface.width * point.x / 1024, surface.height * point.y / 1024, 1, 1).data);
  }, pinned);
  const color = [163, 36, 241, 255];
  await expect.poll(readPixel).toEqual(color);
  for (let i = 0; i < 8; i++) await playhead.press("ArrowRight");
  await expect(playhead).toHaveAttribute("aria-valuenow", "8");
  await expect.poll(readPixel).toEqual(color);
  await inspector.getByRole("button", { name: "FK", exact: true }).click();
  await expect(keyAt(8)).toBeVisible();
  await expect.poll(readPixel).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(readPixel).toEqual(color);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(readPixel).toEqual([0, 0, 0, 0]);
  await playhead.press("ArrowLeft");
  await expect(playhead).toHaveAttribute("aria-valuenow", "7");
  await expect.poll(readPixel).toEqual(color);

  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Ekspor cadangan proyek yang bisa diedit" }).click(),
  ]);
  const bytes = new Uint8Array(await readFile((await backup.path())!));
  const restored = JSON.parse((await readProjectArchive(new Blob([bytes]))).doc) as ProjectDoc;
  expect(restored.clips[0]?.ikTracks?.[0]?.lowerLimit).toEqual({ min: -125, max: 125 });
  expect(restored.clips[0]?.ikTracks?.[0]?.keys).toMatchObject([
    { frame: 0, locked: true }, { frame: 8, locked: false, blend: 0 },
  ]);
  expect(restored.clips[0]?.tracks).toEqual(clip.tracks);

  await page.getByRole("button", { name: "Export animasi", exact: true }).click();
  await page.getByLabel("Frame awal", { exact: true }).fill("7");
  await page.getByLabel("Frame akhir", { exact: true }).fill("7");
  const [animation] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /PNG sequence \(ZIP\)/ }).click(),
  ]);
  const zip = await readFile((await animation.path())!);
  expect(zip.readUInt32LE(0)).toBe(0x04034b50);
  expect(zip.readUInt16LE(8)).toBe(0);
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  const frame = zip.subarray(start, start + zip.readUInt32LE(18));
  const exported = await page.evaluate(async ({ pngBytes, point }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(pngBytes)], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return Array.from(ctx.getImageData(point.x, point.y, 1, 1).data);
  }, { pngBytes: Array.from(frame), point: pinned });
  expect(exported).toEqual(color);
});
