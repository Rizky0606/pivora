import { expect, test } from "@playwright/test";

test("registered artwork overlay opacity and on-demand alpha silhouette QA", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Proyek baru", exact: true }).click();
  await page.getByLabel("Nama proyek baru").fill("Visual QA smoke");
  await page.locator('input[name="template-proyek"][value="kosong"]').check();
  await page.getByRole("button", { name: "Buat proyek", exact: true }).click();

  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#1768c4";
    context.fillRect(4, 4, 24, 24);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.getByRole("button", { name: /Buka ruang potong gambar/ }).click();
  await page.getByLabel("Impor gambar karakter utuh untuk dipotong").setInputFiles({
    name: "visual-qa-reference.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByRole("img", { name: /Gambar sumber visual-qa-reference/ })).toBeVisible();
  await page.getByRole("button", { name: "Kembali ke stage" }).click();
  await page.getByRole("button", { name: "Mode Rig (rest pose)" }).click();

  const source = page.getByLabel("Artwork reference source");
  await expect(source).toBeVisible();
  const opacity = page.getByLabel("Reference overlay opacity");
  await expect(opacity).toHaveAttribute("min", "0");
  await expect(opacity).toHaveAttribute("max", "100");
  await opacity.focus();
  await opacity.press("ArrowRight");
  await expect(opacity).toHaveValue("51");

  await page.getByLabel("Show reference overlay").check();
  const stage = page.getByRole("img", { name: /^Stage animasi/ });
  await expect.poll(() => stage.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let offset = 3; offset < pixels.length; offset += 4) if (pixels[offset]! > 0) return true;
    return false;
  })).toBe(true);

  await page.getByRole("button", { name: "Compare alpha silhouettes" }).click();
  const result = page.locator('div[role="status"]').filter({ hasText: "alpha-mask IoU" });
  await expect(result).toContainText("alpha-mask IoU");
  await expect(result).toContainText("Missing reference coverage:");
  await expect(result).toContainText("Extra artwork alpha:");
  await expect(result).toContainText("Interior enclosed gaps:");
  await expect(result).toContainText("not a literal source-seam diagnosis");
});
