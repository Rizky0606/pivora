import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { readProjectArchive } from "../src/projectArchive";
import type { ProjectDoc } from "../src/model";

test("slice, rig, pose and draw; restore the saved project and export its animation", async ({ page }) => {
  const name = "Workflow animator";
  const menu = page.locator("summary").filter({ hasText: "Lainnya" });
  await page.goto("/");
  await page.getByRole("button", { name: "Proyek baru", exact: true }).click();
  await page.getByLabel("Nama proyek baru").fill(name);
  await page.getByRole("radio", { name: /Kanvas kosong/ }).check();
  await page.getByRole("button", { name: "Buat proyek", exact: true }).click();
  await expect(page.getByLabel("Proyek aktif").locator("option:checked")).toHaveText(name);

  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#21a857";
    context.fillRect(0, 0, 32, 32);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.getByRole("button", { name: /Buka ruang potong gambar/ }).click();
  const slice = page.getByRole("dialog", { name: "Ruang potong gambar" });
  await slice.getByLabel("Impor gambar karakter utuh untuk dipotong").setInputFiles({
    name: "karakter.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await slice.getByRole("button", { name: "Alat crop kotak" }).click();
  await slice.getByLabel("Lebar seleksi").fill("24");
  await slice.getByLabel("Tinggi seleksi").fill("24");
  await slice.getByLabel("Nama bagian hasil potongan").fill("Kepala uji");
  await slice.getByRole("button", { name: "Jadikan bagian: Kepala uji" }).click();
  await slice.getByRole("button", { name: "Buat rig dari bagian" }).click();
  await slice.getByRole("button", { name: "Kembali ke stage" }).click();

  const pause = page.getByRole("button", { name: "Jeda", exact: true });
  if (await pause.isVisible()) await pause.click();
  await page.getByRole("button", { name: "Mode Pose/Animasi (keyframe)" }).click();
  const objects = page.getByRole("button", { name: "Objek", exact: true });
  async function showObjects() {
    if (await objects.getAttribute("aria-pressed") === "false") await objects.click();
  }
  await showObjects();
  await page.getByRole("button", { name: "Pilih bone Kepala", exact: true }).click();
  await page.getByLabel("Pose rotasi (°)").fill("25");
  await page.getByLabel("Pose rotasi (°)").press("Tab");
  await expect(page.getByText("Ada keyframe di frame ini.", { exact: true })).toBeVisible();

  const expandTimeline = page.getByRole("button", { name: "Buka timeline" });
  if (await expandTimeline.isVisible()) await expandTimeline.click();
  const playhead = page.getByRole("slider", { name: "Scrub playhead" });
  const sourceFrame = Number(await playhead.getAttribute("aria-valuenow"));
  const destination = sourceFrame === 47 ? 46 : sourceFrame + 1;
  const sourceKey = page.getByRole("button", { name: `Keyframe Kepala frame ${sourceFrame}`, exact: true });
  await sourceKey.press("Enter");
  await sourceKey.press("ControlOrMeta+c");
  await playhead.press(destination > sourceFrame ? "ArrowRight" : "ArrowLeft");
  await expect(playhead).toHaveAttribute("aria-valuenow", String(destination));
  await playhead.press("ControlOrMeta+v");
  const pastedKey = page.getByRole("button", { name: `Keyframe Kepala frame ${destination}`, exact: true });
  await pastedKey.press("Enter");
  await page.getByRole("button", { name: "Interpolasi Masuk–keluar", exact: true }).click();
  const rulerWidth = (await playhead.boundingBox())!.width;
  await page.getByRole("button", { name: "Perbesar zoom timeline", exact: true }).click();
  await expect.poll(async () => (await playhead.boundingBox())!.width).toBeGreaterThan(rulerWidth);
  await page.getByRole("button", { name: "Buat track cel baru" }).click();
  const cel = page.getByRole("group", { name: "Editor cel di stage" });
  const celCanvas = page.getByRole("img", { name: /^Stage animasi/ });
  const saveCel = cel.getByRole("button", { name: "Simpan cel", exact: true });
  async function openCel() {
    await page.getByRole("button", { name: "Gambar cel frame aktif" }).click();
    await expect(cel.getByRole("button", { name: "Bersihkan cel" })).toBeEnabled();
  }
  const pixelAtX = (offset: number) => celCanvas.evaluate((canvas: HTMLCanvasElement, x) =>
    Array.from(canvas.getContext("2d")!.getImageData(canvas.width * (0.5 + x / 1024), canvas.height / 2, 1, 1).data),
  offset);
  const centerPixel = () => pixelAtX(0);
  async function paint(color: string) {
    await openCel();
    await cel.getByLabel("Warna kuas").fill(color);
    const bounds = (await celCanvas.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    const blue = [0, 0, 255, 255];
    if (color === "#0000ff") {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + bounds.width * 20 / 1024, y, { steps: 3 });
      await page.mouse.up();
      await expect.poll(centerPixel).toEqual(blue);
      await expect.poll(() => pixelAtX(15)).toEqual(blue);
      await celCanvas.press("ControlOrMeta+z");
      await expect.poll(centerPixel).toEqual([255, 0, 0, 255]);
      await expect.poll(() => pixelAtX(15)).not.toEqual(blue);
      await celCanvas.press("ControlOrMeta+Shift+z");
      await expect.poll(() => pixelAtX(15)).toEqual(blue);
    } else {
      await page.mouse.click(x, y);
    }
    await saveCel.click();
    await expect(cel).toBeHidden();
  }
  async function expectPaint(rgba: number[]) {
    await openCel();
    await expect.poll(centerPixel).toEqual(rgba);
    await cel.getByRole("button", { name: "Tutup editor cel" }).click();
  }
  await paint("#ff0000");
  await paint("#0000ff");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expectPaint([255, 0, 0, 255]);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expectPaint([0, 0, 255, 255]);
  await page.getByRole("button", { name: "Duplikat cel aktif", exact: true }).click();
  const registrationX = page.getByLabel("Registrasi X (px)", { exact: true });
  await registrationX.fill("40");
  await registrationX.press("Tab");
  await expect.poll(() => pixelAtX(40)).toEqual([0, 0, 255, 255]);
  await expect(page.getByRole("status").filter({ hasText: /^Tersimpan/ })).toBeVisible();
  await menu.click();
  await expect(page.getByText(/Penyimpanan lokal browser:.*MiB dari.*semua proyek/)).toBeVisible();
  await menu.click();

  const [backup] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Ekspor cadangan proyek yang bisa diedit" }).click(),
  ]);
  const backupBytes = await readFile((await backup.path())!);
  const { doc } = await readProjectArchive(new Blob([new Uint8Array(backupBytes)]));
  const project = JSON.parse(doc) as ProjectDoc;
  const head = project.bones.find((bone) => bone.name === "Kepala");
  expect(project.slots.find((slot) => slot.name === "Kepala uji")?.boneId).toBe(head?.id);
  const keys = project.clips[0]?.tracks.find((track) => track.boneId === head?.id)?.keys;
  expect(keys?.find((key) => key.frame === sourceFrame)?.rotation).toBe(25);
  expect(keys?.find((key) => key.frame === destination)).toMatchObject({ rotation: 25, interp: "easeInOut" });
  // The base exposure is kept for fallback; the superseded red edit is not in the backup.
  expect(project.assets.filter((asset) => asset.generatedCel)).toHaveLength(2);
  const sequence = project.slots.find((slot) => slot.attachment.kind === "sequence")!;
  const exposures = project.clips[0]?.sequenceOverrides?.[sequence.id];
  expect(exposures).toHaveLength(2);
  expect(exposures?.[0]?.assetId).toBe(exposures?.[1]?.assetId);
  expect(exposures?.[0]?.offsetX ?? 0).toBe(0);
  expect(exposures?.[1]?.offsetX).toBe(40);

  await page.reload();
  await expect(page.getByLabel("Proyek aktif").locator("option:checked")).toHaveText(name);
  if (await pause.isVisible()) await pause.click();
  await showObjects();
  await page.getByRole("button", { name: "Pilih slot Gambar frame per frame" }).click();
  await expandTimeline.click();
  await page.getByRole("button", { name: "Exposure Gambar frame per frame gambar 1 mulai frame 0", exact: true }).click();
  await expectPaint([0, 0, 255, 255]);

  await page.getByLabel("Impor cadangan proyek animasi", { exact: true }).setInputFiles({
    name: "workflow.animproj", mimeType: "application/zip", buffer: backupBytes,
  });
  await expect(page.getByText(/berhasil diimpor sebagai salinan baru dan dibuka/)).toBeVisible();
  await page.getByRole("button", { name: "Export animasi", exact: true }).click();
  await page.getByLabel("Frame akhir", { exact: true }).fill("0");
  const [animation] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /PNG sequence \(ZIP\)/ }).click(),
  ]);
  const zip = await readFile((await animation.path())!);
  expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  expect(zip.includes("frame_0001.png")).toBe(true);
  expect(zip.includes("frame_0002.png")).toBe(false);
});
