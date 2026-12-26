# Different frames in one prompt

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Prompt (English)

```text
Generate a coherent 8-frame storyboard/contact sheet of the SAME character performing one walk cycle: frame 1 contact left, 2 down, 3 passing, 4 up, 5 contact right, 6 down, 7 passing, 8 up. Each frame MUST be visibly different in limb positions, weight shift and silhouette while maintaining exact face, hairstyle, costume, palette, scale and camera angle. Equal-size cells, entire character inside each cell, constant ground line, same canvas coordinates, clean transparent background. No panel numbering, no captions, no extra characters.
```

## Input references

Attach the original approved character image; optionally attach original part crops and pose sheet. Do not rely on text alone for identity fidelity.

## Acceptance

Compare character silhouette and face with approved reference, check transparent edges, distinct frame poses, complete body, consistent registration and absence of new accessories.

## Fallback

If model cannot reliably preserve identity or output clean cutouts, extract parts manually from original image inside Pivora; never replace original source pixels with unapproved generated art.
