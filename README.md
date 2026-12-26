# Pivora Visual Quality Overhaul v2 — Master Guide

## Scope and provenance
This package is grounded in the accessible prior **Pivora_Project_Review.md** and **2D_Animation_Rigging_Studio_Specification.md**, plus the requirements and reference-image descriptions in the conversation. **The actual `pivora-main (1).zip` and reference image pixels were not accessible in this session.** This is an implementation-ready *design package*, **not** a new verified code audit or measured image-to-image diagnosis. Re-audit the repository and reference images in Session 01 before coding.

## How to use
1. Read `01_PRD.md`, `02_ARCHITECTURE.md`, `AGENTS.md`, `RULES.md`.
2. Inspect `13_REFERENCE_AUDIT_TEMPLATE.md`; capture the actual reference and output images before declaring visual targets.
3. Follow `12_IMPLEMENTATION_ROADMAP.md` and `prompts/coding_sessions/SESSION_01.md` through `SESSION_16.md` in dependency order.
4. Use `prompts/image_generation/` for image-model prompts; always supply the approved reference image, and use original source crops rather than hallucinated replacement parts whenever fidelity is paramount.
5. Run tests, visual golden comparisons, offline checks and legacy project roundtrip at each milestone.

## Existing implementation baseline (from prior static review)
- React + TypeScript + Vite; Canvas2D renderer; sprite Bone→Slot→Attachment model.
- Manual rectangular/polygon slicing, source-preserving part editing, FK animation, imported image sequences and onion skin.
- IndexedDB Blobs, portable archive validation, PNG sequence and spritesheet export.
- Known risks: reparent/delete bone world-transform drift, scalar angle interpolation, shallow schema validation, monolithic App/model/SliceStudio modules, costly document clones and base64 import, cache retention, no true cel drawing or mesh/IK.
- The prior review could not complete dependency installation, so no passing build/test result is claimed here.

## Deliverables index
- `01_PRD.md` — scope and measurable outcomes.
- `02_ARCHITECTURE.md` — system boundaries and CPU renderer.
- `03_ASSET_STANDARD.md` — source registration and cutout rules.
- `04_CHARACTER_ASSEMBLY.md` — reconstruct original without seams.
- `05_RIGGING.md` — joints, hierarchy and optional IK.
- `06_FRAME_ANIMATION.md` — cel editor and hybrid tracks.
- `07_MOTION_RETARGETING.md` — reusable semantic motion.
- `08_DATA_MODEL.md` — versioned entities and migrations.
- `09_UI_UX.md` — workflow and visual QA controls.
- `10_TESTING.md` — visual, regression, offline, performance.
- `11_CODING_STRUCTURE.md` — module organization.
- `12_IMPLEMENTATION_ROADMAP.md` — release gates.
- `13_REFERENCE_AUDIT_TEMPLATE.md` — visual evidence checklist.
- `AGENTS.md`, `RULES.md` — agent and engineering policy.
- `prompts/image_generation/` — 10 focused image generation/analysis prompts.
- `prompts/coding_sessions/` — 16 ordered coding sessions with dependencies and acceptance criteria.
- `sources/` — accessible prior source documents for traceability.

## Hard constraints
Canvas 2D primary rendering; local-first; CPU-friendly; legacy project compatibility; no source-image overwrite; shared evaluator for preview and export; incremental rollout, never a full rewrite.

## Release definition
All relevant sessions accepted; original reference reconstructed and evaluated against approved tolerance; no seam regressions; stable rigs and animation; legacy archives migrate safely; offline preview/export parity verified on target CPU hardware.
