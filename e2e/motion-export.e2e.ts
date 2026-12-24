import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { BlobSource, EncodedPacketSink, Input, WEBM } from "mediabunny";
import { blankDoc } from "../src/model";
import { createProjectArchive } from "../src/projectArchive";

test("exports selected frames as GIF and alpha WebM, then cancels without a download", async ({ page }) => {
  await page.goto("/");
  const doc = blankDoc(256, 256, 24, "Ekspor gerak");
  const clip = doc.clips[0]!;
  clip.duration = 240;
  clip.loop = false;
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(24, 24);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 24, 24);
    ctx.fillStyle = "#ff0044";
    ctx.fillRect(12, 0, 12, 24);
    return Array.from(new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()));
  });
  doc.assets.push({ id: "art", name: "Art", kind: "blob", blobKey: "motion-art", width: 24, height: 24, mime: "image/png" });
  doc.slots.push({ id: "slot", name: "Art", boneId: null, visible: true, locked: false, z: 0, x: 40, y: 128,
    rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5, attachment: { kind: "sprite", assetId: "art" } });
  clip.slotTracks = [{ slotId: "slot", keys: [0, 4].map((frame) => ({
    id: `key-${frame}`, frame, x: 40 + 40 * frame, y: 128, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear",
  })) }];
  const archive = await createProjectArchive(doc.name, JSON.stringify(doc), [
    { blobKey: "motion-art", name: "Art.png", mimeType: "image/png", blob: new Blob([Uint8Array.from(png)], { type: "image/png" }) },
  ]);
  await page.getByLabel("Impor cadangan proyek animasi", { exact: true }).setInputFiles({
    name: "motion.animproj", mimeType: "application/zip", buffer: Buffer.from(await archive.arrayBuffer()),
  });
  await expect(page.getByText(/berhasil diimpor sebagai salinan baru dan dibuka/)).toBeVisible();
  await page.getByRole("button", { name: "Jeda", exact: true }).press("Enter");
  await expect.poll(() => page.getByRole("img", { name: /^Stage animasi/ }).evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 68) return true;
    return false;
  })).toBe(true);
  const dialog = page.getByRole("dialog", { name: "Export animasi", exact: true });
  async function open(start: string, end: string, scale = "1") {
    await page.getByRole("button", { name: "Export animasi", exact: true }).click();
    await dialog.getByLabel("Frame awal", { exact: true }).fill(start);
    await dialog.getByLabel("Frame akhir", { exact: true }).fill(end);
    await dialog.getByLabel("Skala export", { exact: true }).selectOption(scale);
  }
  async function download(format: "GIF" | "WebM") {
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: `Export ${format}`, exact: true }).click()]);
    expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`));
    return new Uint8Array(await readFile((await file.path())!));
  }
  await open("1", "3");
  await dialog.getByLabel("Kualitas GIF/WebM").selectOption("high");
  const gif = await download("GIF");
  expect(new TextDecoder().decode(gif.subarray(0, 6))).toBe("GIF89a");
  expect(new TextDecoder().decode(gif)).not.toContain("NETSCAPE2.0");
  const decodedGif = await page.evaluate(async (bytes) => {
    const decoder = new ImageDecoder({ type: "image/gif", data: Uint8Array.from(bytes) });
    try {
      await decoder.tracks.ready;
      const frames = [];
      for (let frameIndex = 0; frameIndex < decoder.tracks.selectedTrack!.frameCount; frameIndex++) {
        const { image } = await decoder.decode({ frameIndex });
        const canvas = new OffscreenCanvas(image.displayWidth, image.displayHeight);
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        const pixel = (x: number) => Array.from(ctx.getImageData(x, 128, 1, 1).data);
        const x = 80 + frameIndex * 40;
        frames.push({ size: [image.displayWidth, image.displayHeight], duration: image.duration, black: pixel(x - 6), red: pixel(x + 6), previous: pixel(x - 46) });
        image.close();
      }
      return frames;
    } finally { decoder.close(); }
  }, Array.from(gif));
  expect(decodedGif).toEqual([40_000, 40_000, 50_000].map((duration) => ({
    size: [256, 256], duration, black: [0, 0, 0, 255], red: [255, 0, 68, 255], previous: [0, 0, 0, 0],
  })));

  await open("1", "3", "0.5");
  const webm = await download("WebM");
  const input = new Input({ formats: [WEBM], source: new BlobSource(new Blob([webm])) });
  try {
    const track = await input.getPrimaryVideoTrack();
    expect(track).not.toBeNull();
    expect(await track!.getDisplayWidth()).toBe(128);
    expect(await track!.getDisplayHeight()).toBe(128);
    expect(await input.getAudioTracks()).toHaveLength(0);
    const packets = [];
    for await (const packet of new EncodedPacketSink(track!).packets()) packets.push(packet);
    expect(packets).toHaveLength(3);
    expect(packets.every((packet) => Boolean(packet.sideData.alpha?.length))).toBe(true);
    for (const [index, packet] of packets.entries()) expect(Math.abs(packet.timestamp - index / 24)).toBeLessThan(0.002);
    expect(await input.computeDuration()).toBeCloseTo(3 / 24, 2);
  } finally { input.dispose(); }
  const decodedWebm = await page.evaluate(async (bytes) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: "video/webm" }));
    const awaitMedia = (event: "loadeddata" | "seeked") => new Promise<void>((resolve, reject) => {
      video.addEventListener(event, () => resolve(), { once: true });
      video.onerror = () => reject(new Error(`WebM tidak dapat diputar: ${video.error?.message}`));
    });
    try {
      const loaded = awaitMedia("loadeddata");
      video.src = url;
      await loaded;
      const seeked = awaitMedia("seeked");
      video.currentTime = 0.10;
      await seeked;
      const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(video, 0, 0);
      return {
        moving: Array.from(ctx.getImageData(83, 64, 1, 1).data),
        unused: Array.from(ctx.getImageData(10, 10, 1, 1).data),
      };
    } finally {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    }
  }, Array.from(webm));
  expect(decodedWebm.moving[0]).toBeGreaterThan(180);
  expect(decodedWebm.moving[3]).toBeGreaterThan(240);
  expect(decodedWebm.unused[3]).toBeLessThan(15);

  await open("0", "239");
  let downloaded = false;
  const markDownload = () => { downloaded = true; };
  page.on("download", markDownload);
  await dialog.getByRole("button", { name: "Export GIF", exact: true }).click();
  await expect(dialog.getByRole("progressbar", { name: "Progress encoding" })).toBeVisible();
  await dialog.getByRole("button", { name: "Batalkan export", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Export dibatalkan. Tidak ada file yang diunduh.");
  await expect(dialog.getByRole("button", { name: "Export GIF", exact: true })).toBeEnabled();
  expect(downloaded).toBe(false);
  page.off("download", markDownload);
  await dialog.getByLabel("Frame akhir", { exact: true }).fill("0");
  await dialog.getByLabel("Pertahankan transparansi").uncheck();
  await dialog.getByLabel("Warna latar ekspor").fill("#00ff00");
  const matted = await download("GIF");
  const corner = await page.evaluate(async (bytes) => {
    const decoder = new ImageDecoder({ type: "image/gif", data: Uint8Array.from(bytes) });
    const { image } = await decoder.decode({ frameIndex: 0 });
    try {
      const ctx = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    } finally { image.close(); decoder.close(); }
  }, Array.from(matted));
  expect(corner).toEqual([0, 255, 0, 255]);

  await open("0", "1", "0.5");
  const [spritesheet] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: /Spritesheet PNG \+ metadata JSON/ }).click(),
  ]);
  const zip = await readFile((await spritesheet.path())!);
  expect(zip.includes("spritesheet.png")).toBe(true);
  expect(zip.includes("spritesheet.json")).toBe(true);
});
