import { useRef, useState } from "react";
import { Modal, ToolButton } from "./editorControls";

const ASSET_PROMPT = `Create a two-panel 2D cut-out character rigging sheet. Use the attached reference for the layout, part breakdown, and assembly guide. Design an original stylized fantasy adventurer with short plum hair, a dark cape, gloves, boots, and a decorative sword carried on the back.

Use a consistent three-quarter view facing right, with both eyes and both sides of the body visible. Match the proportions, perspective, colors, and lighting between the two panels.

LEFT PANEL — SEPARATED ASSETS (about two-thirds of the sheet):
Arrange clean, individual pieces in a loose grid with generous transparent spacing. Include:
- Head base with no facial features, separate ear and neck
- Back hair, front bangs, and loose hair tufts
- Eye whites, pupils, eyebrows, nose, and mouth as separate pieces
- Torso and pelvis, collar, and rear cape as separate layers
- Near and far upper arms, forearms, and hands, each separate
- Open and closed hands with matching scale and wrist alignment
- Near and far thighs, shins, and boots, each separate
- Sword as a separate prop, not attached to the cape or body

Draw the hidden ends of the limbs as well. Give the shoulders, elbows, wrists, hips, knees, and ankles enough rounded overlap to avoid gaps when the pieces rotate. Do not draw joint circles, bones, text, or pivot markers on the individual assets. No two pieces may touch.

RIGHT PANEL — ASSEMBLY REFERENCE (about one-third of the sheet):
Assemble exactly the same pieces into one full-body neutral standing pose. Show the character from head to boots. Place the cape, back hair, and sword behind the body. Add thin colored bone guides over the assembled character only. Do not invent new details that are missing from the individual pieces.

Output a high-resolution landscape PNG with a real transparent background. Keep a clear gutter between panels. No baked checkerboard, cast shadows, watermark, or signature.`;

export function AssetPromptDialog({ onClose }: { onClose: () => void }) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState("");
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(ASSET_PROMPT);
      setStatus("Prompt disalin ke clipboard.");
    } catch {
      textRef.current?.focus();
      textRef.current?.select();
      setStatus("Browser tidak mengizinkan salin otomatis. Tekan Ctrl/Cmd+C untuk menyalin teks yang dipilih.");
    }
  }
  return (
    <Modal title="Prompt aset potongan tubuh" onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--dim)]">Sertakan gambar referensi saat mengirim prompt. Hanya panel kiri yang perlu diimpor ke ruang potong.</p>
      <textarea ref={textRef} readOnly aria-label="Teks prompt aset" rows={12} value={ASSET_PROMPT}
        className="w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 font-mono text-sm" />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ToolButton label="Salin prompt" onClick={() => void copyPrompt()}>Salin prompt</ToolButton>
        <span role="status" className="text-sm text-[var(--dim)]">{status}</span>
      </div>
    </Modal>
  );
}
