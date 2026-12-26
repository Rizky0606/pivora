# Body parts cutout sheet

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Prompt (English)

```text
Using the SAME character reference, create individually isolated 2D cutout body parts: head, torso, pelvis, left/right upper arms, forearms, hands, thighs, shins and feet. Preserve source pixels/design, anatomical lengths, consistent scale and direction. Show each part separated with enough spacing, transparent background, no overlap between sheet items; include hidden joint overlap geometry under sleeves and clothing. Avoid changing face, clothes, body proportions or drawing style. Output also a semantic parts manifest with role names and source-space anchor locations when structured output is supported.
```

## Input references

Attach the original approved character image; optionally attach original part crops and pose sheet. Do not rely on text alone for identity fidelity.

## Acceptance

Compare character silhouette and face with approved reference, check transparent edges, distinct frame poses, complete body, consistent registration and absence of new accessories.

## Fallback

If model cannot reliably preserve identity or output clean cutouts, extract parts manually from original image inside Pivora; never replace original source pixels with unapproved generated art.
