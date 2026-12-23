// Small browser-platform helpers shared by the editor screens.

/**
 * Paints the phone's top safe-area strip (notch / status bar region) with
 * the app background so content scrolling underneath stays readable.
 * A no-op visually on devices without a top inset.
 */
export function SafeAreaTopScrim({
  backgroundColor,
}: {
  backgroundColor?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50"
      style={{
        height: "env(safe-area-inset-top, 0px)",
        backgroundColor: backgroundColor ?? "transparent",
      }}
    />
  );
}

/** Reads a user-picked file as base64 (without the data: URL prefix). */
export function fileToBase64(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve({
        dataBase64: result.slice(result.indexOf(",") + 1),
        mimeType: file.type,
      });
    };
    reader.onerror = () =>
      reject(new Error(`Gambar ${file.name} tidak bisa dibaca.`));
    reader.readAsDataURL(file);
  });
}
