import { describe, expect, it } from "vitest";
import { activeClip, blankDoc } from "./model";
import { parseProjectDoc } from "./projectValidation";
import { cameraAt, cameraToWorld, DEFAULT_CAMERA, ensureCameraKey } from "./sceneCamera";

describe("scene camera", () => {
  it("keeps a neutral origin, samples an unsorted track, and wraps loop boundaries", () => {
    const clip = activeClip(blankDoc(160, 100, 24, "Camera"));
    clip.duration = 12;
    expect(cameraAt(clip, 6)).toEqual(DEFAULT_CAMERA);
    const end = ensureCameraKey(clip, 8);
    end.x = 80;
    end.zoom = 3;
    clip.cameraKeys!.reverse();
    expect(cameraAt(clip, 4)).toEqual({ x: 40, y: 0, zoom: 2 });
    clip.loop = false;
    expect(cameraAt(clip, 11)).toMatchObject({ x: 80, zoom: 3 });
    clip.loop = true;
    expect(cameraAt(clip, 10)).toEqual({ x: 40, y: 0, zoom: 2 });
    expect(cameraAt(clip, -2)).toEqual(cameraAt(clip, 10));
    end.interp = "step";
    expect(cameraAt(clip, 11)).toMatchObject({ x: 80, zoom: 3 });
    expect(cameraToWorld({ x: 60, y: 70 }, 160, 100, { x: 40, y: 10, zoom: 2 })).toEqual({ x: 110, y: 70 });
  });

  it("rejects out-of-range camera, background and audio references", () => {
    const doc = blankDoc(160, 100, 24, "Validation");
    const clip = activeClip(doc);
    const key = ensureCameraKey(clip, 3);
    expect(parseProjectDoc(doc)).toEqual(doc);
    clip.cameraKeys!.push({ ...key, id: "another" });
    expect(() => parseProjectDoc(doc)).toThrow(/key kamera duplikat/);
    clip.cameraKeys!.pop();
    key.zoom = 0;
    expect(() => parseProjectDoc(doc)).toThrow(/cameraKeys.*zoom/);
    key.zoom = 1;
    doc.backgroundLayer = { assetId: "missing", fit: "cover", opacity: 1 };
    expect(() => parseProjectDoc(doc)).toThrow(/backgroundLayer.assetId/);
    delete doc.backgroundLayer;
    clip.audio = { assetId: "sound", startFrame: 0, offsetSeconds: 1, gain: 1, muted: false };
    expect(() => parseProjectDoc(doc)).toThrow(/audio.assetId/);
    doc.audioAssets = [{ id: "sound", blobKey: "sound-blob", name: "Silent WAV", mime: "audio/wav", duration: 1 }];
    expect(() => parseProjectDoc(doc)).toThrow(/offsetSeconds/);
    clip.audio.offsetSeconds = 0.99;
    expect(parseProjectDoc(doc)).toEqual(doc);
  });
});
