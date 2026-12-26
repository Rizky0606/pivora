import { evaluate, type DrawItem } from "./animationEvaluator";
import { activeClip, type Asset, type BackgroundLayer, type CameraPose, type ProjectDoc } from "./model";
import { cameraAt } from "./sceneCamera";

export interface RenderSceneBackgroundLayer {
  asset: Asset;
  fit: BackgroundLayer["fit"];
  opacity: number;
}

/** Evaluated drawing data plus the document-space metadata needed by Canvas2D. */
export interface RenderScene {
  width: number;
  height: number;
  flipX: boolean | undefined;
  background: string | null;
  backgroundLayer: RenderSceneBackgroundLayer | undefined;
  camera: Readonly<CameraPose> | null;
  items: readonly DrawItem[];
}

export interface RenderSceneOptions {
  /** Undefined selects the clip camera; null explicitly disables it. */
  camera?: Readonly<CameraPose> | null;
  /** Reuse caller-evaluated items when a preview tool needs a custom draw list. */
  items?: readonly DrawItem[];
  /** Avoid resolving background metadata for transparent/export-specific draws. */
  includeBackgroundLayer?: boolean;
}

/** Adapt project evaluation and stage metadata for the shared Canvas2D draw path. */
export function createRenderScene(
  doc: ProjectDoc,
  frame: number,
  options: RenderSceneOptions = {},
): RenderScene {
  const layer = options.includeBackgroundLayer === false ? undefined : doc.backgroundLayer;
  const backgroundAsset = layer && doc.assets.find((asset) => asset.id === layer.assetId);
  return {
    width: doc.width,
    height: doc.height,
    flipX: doc.flipX,
    background: doc.background,
    backgroundLayer: layer && backgroundAsset
      ? { asset: backgroundAsset, fit: layer.fit, opacity: layer.opacity }
      : undefined,
    camera: options.camera === undefined ? cameraAt(activeClip(doc), frame) : options.camera,
    items: options.items ?? evaluate(doc, frame),
  };
}
