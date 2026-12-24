import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { readProjectArchive } from "../src/projectArchive";
import type { ProjectDoc } from "../src/model";

test("paint mesh weights and key a vertex; export the same deformed pixels as preview", async ({ page }) => {
  const projectName = "Uji mesh";
  await page.goto("/");
  await page.getByRole("button", { name: "Proyek baru", exact: true }).click();
  await page.getByLabel("Nama proyek baru").fill(projectName);
  await page.getByRole("radio", { name: /Kanvas kosong/ }).check();
  await page.getByRole("button", { name: "Buat proyek", exact: true }).click();
  await expect(page.getByLabel("Proyek aktif").locator("option:checked")).toHaveText(projectName);

  const color = [26, 114, 222, 255];
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#1a72de";
    ctx.fillRect(0, 0, 256, 256);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.locator('input[type="file"][aria-label="Impor potongan gambar"]').setInputFiles({
    name: "Panel.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByText("Terimpor 1 gambar.", { exact: true })).toBeVisible();
  const inspector = page.getByRole("button", { name: "Inspector", exact: true });
  if (await inspector.getAttribute("aria-pressed") === "false") await inspector.click();
  await page.getByRole("button", { name: "Mode Rig (rest pose)" }).click();
  await page.getByRole("button", { name: "Ubah sprite jadi mesh" }).click();
  await expect(page.getByText("Mesh · 9 vertex · 8 segitiga", { exact: true })).toBeVisible();

  const canvas = page.getByRole("img", { name: /^Stage animasi/ });
  async function stagePoint(x: number, y: number) {
    const box = (await canvas.boundingBox())!;
    return { x: box.x + box.width * x / 1024, y: box.y + box.height * y / 1024 };
  }
  const pixel = (x: number, y: number) => canvas.evaluate((surface: HTMLCanvasElement, point) => {
    const context = surface.getContext("2d")!;
    return Array.from(context.getImageData(Math.round(surface.width * point.x / 1024), Math.round(surface.height * point.y / 1024), 1, 1).data);
  }, { x, y });
  async function drag(x: number, y: number, endX: number, endY: number) {
    const start = await stagePoint(x, y);
    const end = await stagePoint(endX, endY);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
  }

  await page.getByRole("checkbox", { name: "Lukis bobot di kanvas" }).check();
  await page.getByLabel("Bobot kuas", { exact: true }).fill("0.5");
  const left = await stagePoint(500, 512);
  const right = await stagePoint(528, 512);
  await page.mouse.move(left.x, left.y);
  await page.mouse.down();
  await page.mouse.move(right.x, right.y);
  await page.mouse.up();
  await page.getByLabel("Vertex mesh", { exact: true }).selectOption("4");
  await expect(page.getByLabel("Bobot vertex untuk Root", { exact: true })).toHaveValue("0.5");
  await page.getByRole("button", { name: "Edit vertex mesh di kanvas" }).click();
  await drag(384, 384, 320, 384);
  const vertexX = page.getByLabel("Vertex X (%)", { exact: true });
  await expect.poll(async () => Number(await vertexX.inputValue())).toBeLessThan(-23);

  await page.getByRole("button", { name: "Buka timeline" }).click();
  const playhead = page.getByRole("slider", { name: "Scrub playhead" });
  await playhead.press("Home");
  await page.getByRole("button", { name: "Mode Pose/Animasi (keyframe)" }).click();
  await page.getByRole("button", { name: "Tambah key deformasi" }).click();
  for (let i = 0; i < 8; i++) await playhead.press("ArrowRight");
  await expect(playhead).toHaveAttribute("aria-valuenow", "8");
  const sample = { x: 690, y: 411 };
  await expect.poll(() => pixel(sample.x, sample.y)).toEqual([0, 0, 0, 0]);
  await drag(640, 384, 736, 384);
  await expect(page.getByRole("button", { name: "Key deformasi Panel frame 8", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Alat Geser" }).click();
  await expect.poll(() => pixel(sample.x, sample.y)).toEqual(color);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => pixel(sample.x, sample.y)).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => pixel(sample.x, sample.y)).toEqual(color);

  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Ekspor cadangan proyek yang bisa diedit" }).click(),
  ]);
  const bytes = new Uint8Array(await readFile((await backup.path())!));
  const archived = JSON.parse((await readProjectArchive(new Blob([bytes]))).doc) as ProjectDoc;
  const attachment = archived.slots[0]?.attachment;
  expect(attachment?.kind).toBe("mesh");
  if (attachment?.kind !== "mesh") throw new Error("Mesh missing from backup");
  expect(attachment.vertices[4]?.weights).toEqual([{ boneId: archived.bones[0]?.id, weight: 0.5 }]);
  expect(archived.clips[0]?.meshTracks?.[0]?.keys.find((key) => key.frame === 8)?.offsets[2]?.x).toBeGreaterThan(0.35);

  await page.getByRole("button", { name: "Export animasi", exact: true }).click();
  await page.getByLabel("Frame awal", { exact: true }).fill("8");
  await page.getByLabel("Frame akhir", { exact: true }).fill("8");
  const [animation] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /PNG sequence \(ZIP\)/ }).click(),
  ]);
  const zip = await readFile((await animation.path())!);
  expect(zip.readUInt32LE(0)).toBe(0x04034b50);
  expect(zip.readUInt16LE(8)).toBe(0); // Pivora exports stored ZIP entries.
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  const frame = zip.subarray(start, start + zip.readUInt32LE(18));
  const exportedPixel = await page.evaluate(async ({ pngBytes, point }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(pngBytes)], { type: "image/png" }));
    const output = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = output.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return Array.from(context.getImageData(point.x, point.y, 1, 1).data);
  }, { pngBytes: Array.from(frame), point: sample });
  expect(exportedPixel).toEqual(color);
});
