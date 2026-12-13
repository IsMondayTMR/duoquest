# Layered anime traveler

The active avatar uses [traveler-v2](traveler-v2/manifest.json). The map, wardrobe, thumbnails and reward card assemble the same layers. See the [source art and packing instructions](../../art/atlas/README.md). The original assets below remain for the historical prototype.

## Original layered avatar prototype

Original front-facing chibi artwork authored as SVG geometry in `mobile/scripts/generate-avatar-assets.mjs`. It was not cut from a whole-character PNG. The SVG and PNG files in this folder are the editable source and runtime layers for a technical wardrobe prototype, not final production art.

Every runtime layer is a full **256 × 320 RGBA transparent canvas**, with a shared feet anchor at **(128, 284)**. Keep each layer at the same size and transform; trimming individual images would break alignment. `manifest.json` records slot, theme, draw order, alpha bounding box and source path. Bounding-box right and bottom coordinates are exclusive.

Draw in this order:

1. back
2. base
3. shoes
4. bottom
5. top
6. head
7. hand
8. effect

The base includes a modest cotton underlayer, face, hair and limbs. The forest set has one independent file for each of the six wearable slots. `traveler/head.png` and `cafe/hand.png` are the two cross-theme mixing samples. `forest/effect.png` is a separate static cosmetic layer; the application should activate it only when all six forest pieces are currently equipped.

The forest hand item is a mushroom staff: an earthy red spotted cap, cream gills and stem, leaf collar and wood shaft. Its grip position shares the base character's right hand.

`forest-composite.png` and `mixed-composite.png` are visual review outputs only. Runtime equipment should composite the individual layers so changing one slot does not replace the whole character. The mixed preview deliberately omits the matching-set effect.

Regenerate from the `mobile` directory:

```powershell
node scripts/generate-avatar-assets.mjs
```

The generator uses an available `sharp` module, with a fallback to the bundled Codex desktop runtime. It does not install dependencies or access the network. A machine without either renderer needs `sharp` available before running this developer utility; the generated PNG files need no renderer at runtime.

Visual review: the bare base, full forest set and mixed set were inspected together for facial visibility, shared feet position, garment overlap, hand grip and transparent edges. No animation frames, gameplay values or reward rules are embedded in the artwork.
