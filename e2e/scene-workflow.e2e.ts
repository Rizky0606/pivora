import { expect, test, type Page } from "@playwright/test";
import { activeClip, blankDoc, type ProjectDoc } from "../src/model";
import { createProjectArchive, readProjectArchive } from "../src/projectArchive";
import { readFile } from "node:fs/promises";
import { BlobSource, Input, WEBM } from "mediabunny";

function storedZipEntry(bytes: Uint8Array, target: string): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
    const dataStart = nameStart + nameLength + extraLength;
    if (name === target) return bytes.subarray(dataStart, dataStart + size);
    offset = dataStart + size;
  }
  throw new Error(`ZIP entry not found: ${target}`);
}

async function artwork(page: Page, color: string, size: number) {
  return Buffer.from(await page.evaluate(async ({ color, size }) => {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    return Array.from(new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()));
  }, { color, size }));
}

async function actorArchive(page: Page, doc: ProjectDoc, filename: string) {
  const png = await artwork(page, "#f00000", 16);
  doc.assets.push({ id: "art", name: "Art", kind: "blob", blobKey: "art-png", width: 16, height: 16, mime: "image/png" });
  doc.assets.push({ id: "mouth", name: "Mulut terbuka", kind: "blob", blobKey: "art-png", width: 16, height: 16, mime: "image/png" });
  doc.bones.push({ id: "actor-root", name: "Akar", parentId: null, restX: 0, restY: 0, restRotation: 0, length: 12 });
  doc.slots.push({ id: "art-slot", name: "Badan", boneId: "actor-root", visible: true, locked: false, z: 0,
    x: 80, y: 50, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
    attachment: { kind: "sprite", assetId: "art" } });
  const clip = activeClip(doc);
  clip.duration = 12;
  clip.loop = false;
  clip.tracks.push({ boneId: "actor-root", keys: [{ id: "move", frame: 0, x: 0, y: 0, rotation: 0, interp: "linear" }] });
  const archive = await createProjectArchive(doc.name, JSON.stringify(doc), [{ blobKey: "art-png", name: "Art.png", mimeType: "image/png", blob: new Blob([new Uint8Array(png)], { type: "image/png" }) }]);
  return { name: filename, mimeType: "application/zip", buffer: Buffer.from(await archive.arrayBuffer()) };
}

async function openProject(page: Page, upload: Awaited<ReturnType<typeof actorArchive>>) {
  await page.getByLabel("Impor cadangan proyek animasi", { exact: true }).setInputFiles(upload);
  await expect(page.getByText(/berhasil diimpor sebagai salinan baru dan dibuka/)).toBeVisible();
  await page.getByRole("button", { name: "Pengaturan scene", exact: true }).click();
}

async function downloadProject(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Ekspor cadangan proyek yang bisa diedit", exact: true }).click()]);
  const bytes = new Uint8Array(await readFile((await download.path())!));
  const archive = await readProjectArchive(new Blob([bytes]));
  return JSON.parse(archive.doc) as ProjectDoc;
}

test("previews camera motion over a screen-fixed background, and persists both", async ({ page }) => {
  await page.goto("/");
  await openProject(page, await actorArchive(page, blankDoc(160, 100, 24, "Scene camera"), "camera.animproj"));
  await page.getByLabel("Impor gambar latar").setInputFiles({ name: "Blue.png", mimeType: "image/png", buffer: await artwork(page, "#0055ff", 16) });
  await expect(page.getByText("Gambar dijadikan latar tetap scene.")).toBeVisible();
  await page.getByLabel("Penyesuaian latar").selectOption("stretch");
  await page.getByRole("button", { name: "Buka timeline" }).click();
  const ruler = page.getByRole("slider", { name: "Scrub playhead" });
  await ruler.press("Home");
  await page.getByRole("button", { name: "Tambah key kamera" }).click();
  for (let i = 0; i < 4; i++) await ruler.press("ArrowRight");
  const x = page.getByLabel("Kamera X (px)");
  await x.fill("24");
  await x.press("Tab");
  await expect(page.getByRole("button", { name: "Key kamera frame 4" })).toBeVisible();
  const stage = page.getByRole("img", { name: /^Stage animasi/ });
  const color = (x: number, y: number) => stage.evaluate((canvas: HTMLCanvasElement, [x, y]) => {
    return [...canvas.getContext("2d")!.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data];
  }, [x, y] as const);
  await expect.poll(() => color(56 / 160, 0.5)).toEqual([240, 0, 0, 255]);
  await expect.poll(() => color(0.5, 0.5)).toEqual([0, 85, 255, 255]);
  await page.getByLabel("Preview dari kamera").uncheck();
  await expect.poll(() => color(0.5, 0.5)).toEqual([240, 0, 0, 255]);
  await expect.poll(() => color(0.1, 0.1)).toEqual([0, 85, 255, 255]);

  const dialog = page.getByRole("dialog", { name: "Export animasi", exact: true });
  await page.getByRole("button", { name: "Export animasi", exact: true }).click();
  await dialog.getByLabel("Frame awal", { exact: true }).fill("4");
  await dialog.getByLabel("Frame akhir", { exact: true }).fill("4");
  const [frameFile] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Export GIF", exact: true }).click()]);
  const gif = Array.from(await readFile((await frameFile.path())!));
  const exported = await page.evaluate(async (bytes) => {
    const decoder = new ImageDecoder({ type: "image/gif", data: Uint8Array.from(bytes) });
    try {
      const { image } = await decoder.decode({ frameIndex: 0 });
      try {
        const canvas = new OffscreenCanvas(160, 100);
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return [56, 80].map((x) => [...ctx.getImageData(x, 50, 1, 1).data]);
      } finally { image.close(); }
    } finally { decoder.close(); }
  }, gif);
  expect(exported[0]![0]).toBeGreaterThan(200);
  expect(exported[0]![2]).toBeLessThan(20);
  expect(exported[1]![2]).toBeGreaterThan(220);

  const saved = await downloadProject(page);
  expect(saved.backgroundLayer).toMatchObject({ fit: "stretch", opacity: 1 });
  expect(activeClip(saved).cameraKeys?.map(({ frame, x }) => [frame, x])).toEqual([[0, 0], [4, 24]]);
});

test("camera-matched preview and PNG export representative-pixel smoke check", async ({ page }) => {
  await page.goto("/");
  const doc = blankDoc(64, 64, 24, "Preview export parity");
  activeClip(doc).cameraKeys = [{ id: "camera", frame: 0, x: 4, y: 0, zoom: 2, interp: "linear" }];
  doc.assets.push({ id: "art", name: "Art", kind: "blob", blobKey: "parity-art", width: 16, height: 16, mime: "image/png" });
  doc.bones = [];
  doc.slots.push({ id: "art-slot", name: "Art", boneId: null, visible: true, locked: false, z: 0,
    x: 24, y: 32, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
    attachment: { kind: "sprite", assetId: "art" } });
  const png = await artwork(page, "#e83d71", 16);
  const archive = await createProjectArchive(doc.name, JSON.stringify(doc), [
    { blobKey: "parity-art", name: "Art.png", mimeType: "image/png", blob: new Blob([png], { type: "image/png" }) },
  ]);
  await page.getByLabel("Impor cadangan proyek animasi", { exact: true }).setInputFiles({
    name: "parity.animproj", mimeType: "application/zip", buffer: Buffer.from(await archive.arrayBuffer()),
  });
  await expect(page.getByText(/berhasil diimpor sebagai salinan baru dan dibuka/)).toBeVisible();
  await page.getByRole("button", { name: "Mode Pose/Animasi (keyframe)" }).click();
  const stage = page.getByRole("img", { name: /^Stage animasi/ });
  await page.getByRole("button", { name: "Pengaturan scene", exact: true }).click();
  const cameraPreview = page.getByLabel("Preview dari kamera");
  if (!(await cameraPreview.isChecked())) await cameraPreview.check();
  const previewPixel = () => stage.evaluate((canvas: HTMLCanvasElement) => {
    const point = canvas.getContext("2d")!.getImageData(Math.floor(canvas.width * 8 / 64), Math.floor(canvas.height * 32 / 64), 1, 1);
    return Array.from(point.data);
  });
  await expect.poll(previewPixel).toEqual([232, 61, 113, 255]);
  const preview = await previewPixel();
  await page.getByRole("button", { name: "Pengaturan scene", exact: true }).click();
  await page.getByRole("button", { name: "Export animasi", exact: true }).click();
  await page.getByLabel("Frame awal", { exact: true }).fill("0");
  await page.getByLabel("Frame akhir", { exact: true }).fill("0");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /PNG sequence \(ZIP\)/ }).click(),
  ]);
  const pngBytes = storedZipEntry(new Uint8Array(await readFile((await download.path())!)), "frame_0001.png");
  const exported = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return Array.from(context.getImageData(8, 32, 1, 1).data);
    } finally { bitmap.close(); }
  }, Array.from(pngBytes));
  expect(exported).toEqual(preview);
});

test("imports a compatible clip and a second independently positioned character", async ({ page }) => {
  await page.goto("/");
  await openProject(page, await actorArchive(page, blankDoc(160, 100, 24, "Cast host"), "host.animproj"));
  const library = blankDoc(160, 100, 24, "Cast source");
  activeClip(library).name = "Gerak pustaka";
  const file = await actorArchive(page, library, "library.animproj");

  await page.getByLabel("Arsip pustaka (.animproj)").setInputFiles(file);
  await page.getByRole("button", { name: "Impor klip terpilih" }).click();
  const withClip = await downloadProject(page);
  expect(withClip.clips).toHaveLength(2);
  expect(withClip.clips.find((clip) => clip.name === "Gerak pustaka")?.tracks[0]?.boneId).toBe("actor-root");

  await page.getByLabel("Arsip karakter (.animproj)").setInputFiles(file);
  await page.getByLabel("Nama karakter").fill("Karakter kedua");
  await page.getByLabel("Geser X (px)").fill("-40");
  await page.getByRole("button", { name: "Impor karakter", exact: true }).click();
  await expect(page.getByText(/Karakter kedua.*ditambahkan|Karakter kedua.*diimpor/i)).toBeVisible();
  const after = await downloadProject(page);
  expect(after.slots).toHaveLength(2);
  const parent = after.bones.find((bone) => bone.name === "Karakter kedua");
  expect(parent?.restX).toBe(-40);
  expect(after.slots[1]?.boneId).not.toBe("actor-root");
});

function silentPcmWav() {
  const sampleRate = 16_000;
  const dataBytes = sampleRate * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(dataBytes, 40);
  return wav;
}

test("archives a trimmed WAV placement and leaves the lip-sync closed over silence", async ({ page }) => {
  await page.goto("/");
  await openProject(page, await actorArchive(page, blankDoc(160, 100, 24, "Audio test"), "audio.animproj"));
  await page.getByRole("button", { name: "Buka timeline" }).click();
  await page.getByLabel("File WAV klip").setInputFiles({ name: "Silence.wav", mimeType: "audio/wav", buffer: silentPcmWav() });
  await page.getByLabel("Mulai di frame").fill("3");
  await page.getByLabel("Pangkas awal (frame)").fill("6");
  await page.getByLabel("Gain (%)").fill("50");
  await page.getByLabel("Slot mulut (gambar dasar tertutup)").selectOption("art-slot");
  await page.getByLabel("Gambar mulut terbuka").selectOption("mouth");
  await page.getByRole("button", { name: "Buat lip-sync dan ganti swap slot" }).click();
  await expect(page.getByText(/Tidak ada bunyi di atas ambang RMS/)).toBeVisible();
  const archived = await downloadProject(page);
  expect(archived.audioAssets?.[0]).toMatchObject({ name: "Silence.wav", duration: 1 });
  expect(activeClip(archived).audio).toMatchObject({ startFrame: 3, offsetSeconds: 0.25, gain: 0.5 });
  expect(activeClip(archived).attachmentSwaps?.["art-slot"]?.every((swap) => swap.assetId !== "mouth") ?? true).toBe(true);

  const dialog = page.getByRole("dialog", { name: "Export animasi", exact: true });
  for (const muted of [false, true]) {
    if (muted) await page.getByLabel("Bisukan audio").check();
    await page.getByRole("button", { name: "Export animasi", exact: true }).click();
    await dialog.getByLabel("Frame awal", { exact: true }).fill("2");
    await dialog.getByLabel("Frame akhir", { exact: true }).fill("7");
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Export WebM", exact: true }).click()]);
    const webm = new Uint8Array(await readFile((await file.path())!));
    const input = new Input({ formats: [WEBM], source: new BlobSource(new Blob([webm])) });
    try {
      expect(await input.getAudioTracks()).toHaveLength(muted ? 0 : 1);
      expect(await input.computeDuration()).toBeCloseTo(0.25, 2);
    } finally { input.dispose(); }
  }
});

test("downloads MagicTouch on demand and archives a confirmed AI mask", async ({ page }) => {
  test.skip(process.env.PIVORA_TEST_AI !== "1", "Requires the public MediaPipe model and WASM downloads.");
  test.setTimeout(90_000);
  await page.goto("/");
  await openProject(page, await actorArchive(page, blankDoc(160, 100, 24, "Mask test"), "mask.animproj"));
  const downloads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("jsdelivr.net") || request.url().includes("mediapipe-models")) downloads.push(request.url());
  });
  await page.getByRole("button", { name: /^Buka ruang potong gambar/ }).click();
  await page.getByRole("button", { name: "Muat sprite sheet contoh", exact: true }).click();
  await page.getByRole("button", { name: "Potong AI", exact: true }).click();
  expect(downloads).toHaveLength(0);
  await page.getByRole("button", { name: "Unduh model AI", exact: true }).click();
  await expect(page.getByText("Model AI siap digunakan di browser.")).toBeVisible({ timeout: 40_000 });
  expect(downloads.some((url) => url.endsWith(".task"))).toBe(true);
  await page.getByLabel("Titik AI X").fill("186");
  await page.getByLabel("Titik AI Y").fill("94");
  await page.getByRole("button", { name: "Pratinjau masker AI" }).click({ timeout: 25_000 });
  await page.getByRole("button", { name: "Konfirmasi masker AI: Kepala" }).click();
  await expect(page.getByText(/Bagian "Kepala".*dibuat dan terdaftar/)).toBeVisible();
  await page.getByRole("button", { name: "Kembali ke stage" }).click();
  const archived = await downloadProject(page);
  const mask = archived.assets.find((asset) => asset.slice?.kind === "mask");
  expect(mask?.slice?.rect).toMatchObject({ width: expect.any(Number), height: expect.any(Number) });
  expect(mask?.blobKey).not.toBe(archived.assets.find((asset) => asset.id === archived.artworkSources?.[0]?.assetId)?.blobKey);
});
