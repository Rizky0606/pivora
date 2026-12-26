import { expect, test } from "@playwright/test";

test("assembly tree selects attached and standalone slots while layer order and pivot editing remain undoable", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === "http://127.0.0.1:4178" ? route.continue() : route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Proyek baru", exact: true }).click();
  await page.getByLabel("Nama proyek baru").fill("Assembly tree regression");
  await page.locator('input[name="template-proyek"][value="kosong"]').check();
  await page.getByRole("button", { name: "Buat proyek", exact: true }).click();
  await page.getByRole("button", { name: "Objek", exact: true }).click();

  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 12;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#21a857";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.locator('input[aria-label="Impor potongan gambar"]').setInputFiles([
    { name: "Part A.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
    { name: "Part B.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
  ]);

  const assembly = page.getByRole("region", { name: "Pohon perakitan" });
  const layers = page.getByRole("region", { name: "Urutan layer global" });
  const treeSlotA = assembly.getByRole("button", { name: "Pilih slot dari pohon Part A", exact: true });
  const treeSlotB = assembly.getByRole("button", { name: "Pilih slot dari pohon Part B", exact: true });
  await expect(treeSlotA).toBeVisible();
  await expect(treeSlotB).toBeVisible();
  const standalone = assembly.getByRole("list", { name: "Slot berdiri sendiri" });
  await expect(standalone.getByRole("button", { name: "Pilih slot dari pohon Part B", exact: true })).toBeVisible();

  // Existing global z-order stays independent from the assembly hierarchy.
  await expect(layers.getByRole("button", { name: "Pilih slot Part B", exact: true })).toBeVisible();
  await layers.getByRole("button", { name: "Naikkan urutan gambar Part A", exact: true }).click();
  await expect(layers.locator("button[aria-label^='Pilih slot ']").first()).toHaveAccessibleName("Pilih slot Part A");

  // Attach one slot, then select it from beneath its bone in the assembly tree.
  await treeSlotB.click();
  await page.getByLabel("Bone tempat slot terpasang").selectOption({ label: "Root" });
  await page.getByRole("button", { name: "Objek", exact: true }).click();
  const attachedSlots = assembly.getByRole("list", { name: "Slot pada bone Root" });
  await expect(attachedSlots.getByRole("button", { name: "Pilih slot dari pohon Part B", exact: true })).toBeVisible();
  await expect(standalone.getByRole("button", { name: "Pilih slot dari pohon Part B", exact: true })).toHaveCount(0);
  await attachedSlots.getByRole("button", { name: "Pilih slot dari pohon Part B", exact: true }).click();
  await expect(page.getByLabel("Nama slot")).toHaveValue("Part B");

  // Pivot gestures are captured by the existing global undo history.
  const pivotX = page.getByLabel("Pivot X %");
  await pivotX.fill("65");
  await pivotX.press("Tab");
  await expect(pivotX).toHaveValue("65");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(pivotX).toHaveValue("50");
  await expect(page.getByLabel("Nama slot")).toHaveValue("Part B");

  // The other slot remains independently selectable from the standalone branch.
  await page.getByRole("button", { name: "Objek", exact: true }).click();
  await assembly.getByRole("button", { name: "Pilih slot dari pohon Part A", exact: true }).click();
  await expect(page.getByLabel("Nama slot")).toHaveValue("Part A");
});
