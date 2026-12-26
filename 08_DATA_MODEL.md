# Data Model and Migration

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Schema

ProjectDoc: schemaVersion, metadata, canvas, assets, characters, bones, slots, attachments, clips, cels, sequences, preferences. IDs unique; references resolvable; transforms finite.

## New entities

PartRegistration {sourceAssetId,cropRect,sourceToPart,maskId,anchorIds}; CharacterAssembly {partIds,landmarks,zOrder,restPose}; Cel {assetId,frame,exposure,layerId,anchor}; RetargetMap {sourceRole,targetBoneId,restCorrection}; QualityReport {metrics,warnings,baselineId}.

## Track union

BoneTransformTrack | SlotTransformTrack | VisibilityTrack | CelExposureTrack | DrawOrderTrack. Each track has typed keys, interpolation and validation.

## Persistence

Store JSON document separately from Blob content. Deduplicate via content hash where safe; manage asset reference counts across undo and project switch. Archive import limits compressed and decoded sizes.

## Migration

Read old schema → validate legacy → pure migration → validate new → save new revision; retain untouched backup and regression fixture. Never assume legacy IDs or missing fields are valid.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
