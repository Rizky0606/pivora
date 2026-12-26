# Character master reference

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Prompt (English)

```text
Create one full-body 2D character master sheet, front-facing neutral A-pose, clean consistent anatomy, complete limbs, consistent costume and colors, flat transparent background, crisp alpha edges, no crop, no text. The provided reference image is authoritative: preserve face, hair, palette, clothing and proportions exactly. Deliver one coherent full character, not independently redesigned parts.
```

## Input references

Attach the original approved character image; optionally attach original part crops and pose sheet. Do not rely on text alone for identity fidelity.

## Acceptance

Compare character silhouette and face with approved reference, check transparent edges, distinct frame poses, complete body, consistent registration and absence of new accessories.

## Fallback

If model cannot reliably preserve identity or output clean cutouts, extract parts manually from original image inside Pivora; never replace original source pixels with unapproved generated art.
