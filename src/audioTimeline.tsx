import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { api } from "./api";
import { audioTimeAtFrame, makeLipSyncSwaps, MAX_AUDIO_GAIN, WAV_MIME } from "./audioMedia";
import { NumField, ToolButton } from "./editorControls";
import type { UpdateDoc } from "./editorTypes";
import { activeClip, uid, type Clip, type ClipAudio, type ProjectDoc } from "./model";

type AudioTimelineProps = {
  doc: ProjectDoc;
  clip: Clip;
  frame: number;
  playing: boolean;
  expanded: boolean;
  playbackEpoch?: number;
  assetUrls: Record<string, string>;
  onAssetUrl: (key: string, url: string) => void;
  updateDoc: UpdateDoc;
  showNotice: (text: string) => void;
};

function useAudioPreview(
  url: string | undefined,
  clipId: string,
  track: ClipAudio | undefined,
  duration: number,
  fps: number,
  frame: number,
  playing: boolean,
  epoch: number,
  showNotice: AudioTimelineProps["showNotice"],
) {
  const playback = useRef<{
    element: HTMLAudioElement;
    lastFrame: number;
    fps: number;
    startFrame: number;
    offset: number;
    epoch: number;
    running: boolean;
  } | null>(null);
  const notice = useRef(showNotice);
  notice.current = showNotice;
  useEffect(() => {
    if (!url) return;
    const element = new Audio(url);
    element.preload = "auto";
    const error = () => notice.current("Audio WAV tidak dapat diputar di browser ini.");
    element.addEventListener("error", error);
    playback.current = { element, lastFrame: -1, fps: 0, startFrame: -1, offset: -1, epoch: -1, running: false };
    return () => {
      playback.current = null;
      element.removeEventListener("error", error);
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, [url, clipId]);

  useEffect(() => {
    const state = playback.current;
    if (!state || !track) return;
    const { element } = state;
    const time = audioTimeAtFrame(track, fps, frame);
    const inRange = frame >= track.startFrame && time < duration;
    const discontinuity = state.epoch !== epoch || frame < state.lastFrame || frame > state.lastFrame + 1
      || state.startFrame !== track.startFrame || state.offset !== track.offsetSeconds || state.fps !== fps;
    state.epoch = epoch;
    state.lastFrame = frame;
    state.startFrame = track.startFrame;
    state.offset = track.offsetSeconds;
    state.fps = fps;
    element.volume = track.gain;
    if (!playing || track.muted || !inRange) {
      if (state.running) element.pause();
      state.running = false;
      return;
    }
    // The playhead is authoritative; tolerate the fractional frame not included in `frame`.
    if (!state.running || discontinuity || Math.abs(element.currentTime - time) > 1.5 / fps + 0.025) {
      element.currentTime = time;
    }
    if (!state.running || discontinuity && element.paused) {
      state.running = true;
      void element.play().catch((error: unknown) => {
        if (playback.current === state && state.running && error instanceof DOMException && error.name === "NotAllowedError") {
          notice.current("Browser memblokir audio. Klik tombol Putar untuk mencoba lagi.");
        }
      });
    }
  }, [url, clipId, track, duration, fps, frame, playing, epoch]);
}

function pruneReplacedAudio(doc: ProjectDoc, assetId: string | undefined) {
  if (!assetId || doc.clips.some((clip) => clip.audio?.assetId === assetId)) return;
  const remaining = doc.audioAssets?.filter((asset) => asset.id !== assetId);
  if (remaining?.length) doc.audioAssets = remaining;
  else delete doc.audioAssets;
}

const SELECT_CLASS = "rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-sm text-[var(--text)]";

export function AudioTimeline({ doc, clip, frame, playing, expanded, playbackEpoch = 0, assetUrls, onAssetUrl, updateDoc, showNotice }: AudioTimelineProps) {
  const audio = clip.audio;
  const hasAudio = audio !== undefined;
  const asset = audio && doc.audioAssets?.find((item) => item.id === audio.assetId);
  useAudioPreview(asset && assetUrls[asset.blobKey], clip.id, audio, asset?.duration ?? 0, doc.fps, frame, playing, playbackEpoch, showNotice);
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const latest = useRef({ doc, clip });
  latest.current = { doc, clip };
  const [busy, setBusy] = useState(false);
  const [slotId, setSlotId] = useState("");
  const [openId, setOpenId] = useState("");
  const mouth = expanded && slotId ? doc.slots.find((slot) => slot.id === slotId && slot.attachment.kind !== "sequence") : undefined;
  const closedId = mouth && mouth.attachment.kind !== "sequence" ? mouth.attachment.assetId : undefined;
  const mouthOptions = useMemo(() => expanded && hasAudio && doc.slots
    .filter((slot) => slot.attachment.kind !== "sequence")
    .map((slot) => <option key={slot.id} value={slot.id}>{slot.name}</option>), [expanded, hasAudio, doc.slots]);
  const imageOptions = useMemo(() => expanded && hasAudio && doc.assets
    .filter((item) => item.id !== closedId)
    .map((item) => <option key={item.id} value={item.id}>{item.name}</option>), [expanded, hasAudio, doc.assets, closedId]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function changeAudio(patch: Partial<ClipAudio>) {
    updateDoc((draft) => {
      const target = activeClip(draft);
      if (target.audio) Object.assign(target.audio, patch);
    });
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const { blobKey, url, duration } = await api.uploadAudio({ name: file.name, blob: file });
      if (!mounted.current || latest.current.clip.id !== clip.id) {
        await api.collectUnreferencedAssets({ blobKeys: [blobKey] });
        return;
      }
      const id = uid("audio");
      updateDoc((draft) => {
        const target = activeClip(draft);
        const previous = target.audio?.assetId;
        (draft.audioAssets ??= []).push({ id, name: file.name, blobKey, mime: WAV_MIME, duration });
        target.audio = { assetId: id, startFrame: 0, offsetSeconds: 0, gain: 1, muted: false };
        pruneReplacedAudio(draft, previous);
      });
      onAssetUrl(blobKey, url);
      showNotice(`Audio WAV "${file.name}" ditambahkan ke klip.`);
    } catch (error) {
      if (mounted.current) showNotice(error instanceof Error ? error.message : "Gagal mengimpor WAV.");
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!expanded) return null;
  const open = openId && openId !== closedId ? doc.assets.find((item) => item.id === openId) : undefined;
  let maxTrim = asset ? Math.max(0, Math.ceil(asset.duration * doc.fps) - 1) : 0;
  if (asset && maxTrim / doc.fps >= asset.duration) maxTrim -= 1;

  async function generateLipSync() {
    if (!asset || !audio || !mouth || !closedId || !open || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const wav = await api.readAudio(asset.blobKey);
      if (!mounted.current || latest.current.clip.id !== clip.id) return;
      const current = latest.current;
      const track = current.clip.audio;
      const slot = current.doc.slots.find((item) => item.id === mouth.id);
      if (track?.assetId !== asset.id || !slot || slot.attachment.kind === "sequence"
        || !current.doc.assets.some((item) => item.id === open.id) || slot.attachment.assetId === open.id) {
        showNotice("Audio atau pilihan mulut berubah. Periksa kembali sebelum membuat lip-sync.");
        return;
      }
      const swaps = makeLipSyncSwaps(wav, track, current.doc.fps, current.clip.duration, slot.attachment.assetId, open.id);
      updateDoc((draft) => {
        const target = activeClip(draft);
        if (swaps.length) (target.attachmentSwaps ??= {})[slot.id] = swaps;
        else if (target.attachmentSwaps) delete target.attachmentSwaps[slot.id];
      });
      showNotice(swaps.length ? `${swaps.length} swap gambar mulut dibuat dari RMS WAV.` : "Tidak ada bunyi di atas ambang RMS; mulut tetap tertutup.");
    } catch (error) {
      if (mounted.current) showNotice(error instanceof Error ? error.message : "Gagal membaca RMS WAV.");
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section aria-label="Audio klip" className="flex flex-col gap-2 border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--dim)]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-[var(--text)]">Audio WAV</span>
        <input ref={fileInput} type="file" accept=".wav,audio/wav,audio/wave,audio/x-wav" className="hidden" aria-label="File WAV klip" onChange={(event) => void upload(event)} />
        <ToolButton label={audio ? "Ganti WAV" : "Impor WAV"} disabled={busy} onClick={() => fileInput.current?.click()}>{audio ? "Ganti WAV" : "Impor WAV"}</ToolButton>
        {audio && <ToolButton label="Hapus audio klip" disabled={busy} onClick={() => updateDoc((draft) => {
          const target = activeClip(draft);
          const previous = target.audio?.assetId;
          delete target.audio;
          pruneReplacedAudio(draft, previous);
        })}>Hapus audio</ToolButton>}
        {asset && <span>{asset.name} · {asset.duration.toLocaleString("id-ID", { maximumFractionDigits: 2 })} dtk</span>}
        {!asset && <span>Satu track WAV PCM per klip, maksimum 10 MiB.</span>}
      </div>
      {audio && asset && (
        <>
          <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4">
            <NumField label="Mulai di frame" min={0} max={clip.duration - 1} value={audio.startFrame} onChange={(value) => changeAudio({ startFrame: Math.min(clip.duration - 1, Math.max(0, Math.round(value))) })} />
            <NumField label="Pangkas awal (frame)" min={0} max={maxTrim} value={Math.min(maxTrim, Math.round(audio.offsetSeconds * doc.fps))} onChange={(value) => changeAudio({ offsetSeconds: Math.min(maxTrim, Math.max(0, Math.round(value))) / doc.fps })} />
            <NumField label="Gain (%)" min={0} max={MAX_AUDIO_GAIN * 100} value={audio.gain * 100} onChange={(value) => changeAudio({ gain: Math.min(MAX_AUDIO_GAIN, Math.max(0, value / 100)) })} />
            <label className="flex min-h-8 items-center gap-2">
              <input type="checkbox" checked={audio.muted} onChange={(event) => changeAudio({ muted: event.currentTarget.checked })} />
              Bisukan audio
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              Slot mulut (gambar dasar tertutup)
              <select className={SELECT_CLASS} value={mouth?.id ?? ""} onChange={(event) => setSlotId(event.currentTarget.value)}>
                <option value="">Pilih slot sprite/mesh</option>
                {mouthOptions}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Gambar mulut terbuka
              <select className={SELECT_CLASS} value={open?.id ?? ""} onChange={(event) => setOpenId(event.currentTarget.value)}>
                <option value="">Pilih gambar</option>
                {imageOptions}
              </select>
            </label>
            <ToolButton label="Buat lip-sync dan ganti swap slot" disabled={busy || !mouth || !open} onClick={() => void generateLipSync()}>Buat lip-sync</ToolButton>
          </div>
          <p>Perkiraan buka/tutup dari RMS WAV asli, bukan pengenalan fonem. Tombol ini mengganti seluruh swap slot terpilih pada klip ini. Audio hanya ikut export WebM.</p>
        </>
      )}
    </section>
  );
}
