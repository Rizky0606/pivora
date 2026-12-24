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

