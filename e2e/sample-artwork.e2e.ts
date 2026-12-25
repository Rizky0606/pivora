import { expect, test } from "@playwright/test";

test("shows bundled fantasy art and copies the reusable prompt from Slice Studio", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const sheet = page.waitForResponse((response) => response.url().endsWith("/pivora-fantasy-sheet.png"));
  await page.goto("/");
  await expect(page.getByLabel("Proyek aktif")).toHaveValue("karakter-contoh-samping");
  expect((await sheet).ok()).toBe(true);
  const stage = page.getByRole("img", { name: /^Stage animasi/ });
  await expect.poll(() => stage.evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    let plum = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [r, g, b] = [pixels[index]!, pixels[index + 1]!, pixels[index + 2]!];
      if (pixels[index + 3] === 255 && r >= 65 && r <= 155 && r - g >= 20 && b - g >= 10 && ++plum > 100) return true;
    }
    return false;
  })).toBe(true);

  await page.getByRole("button", { name: /^Buka ruang potong gambar/ }).click();
  const studio = page.getByRole("dialog", { name: "Ruang potong gambar" });
  await studio.getByRole("button", { name: "Muat sprite sheet contoh" }).click();
  await expect(studio.getByText(/880×756px/)).toBeVisible();
  await studio.getByRole("button", { name: "Prompt aset", exact: true }).click();
  const prompt = page.getByRole("dialog", { name: "Prompt aset potongan tubuh" });
  const text = await prompt.getByLabel("Teks prompt aset").inputValue();
  expect(text).toContain("LEFT PANEL — SEPARATED ASSETS");
  expect(text).toContain("RIGHT PANEL — ASSEMBLY REFERENCE");
  await prompt.getByRole("button", { name: "Salin prompt", exact: true }).click();
  await expect(prompt.getByRole("status")).toHaveText("Prompt disalin ke clipboard.");
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(text);
});
