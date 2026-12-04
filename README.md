# Everything Library

The 3D models from David OReilly's *Everything Library* asset packs, split into one file per model, with a searchable three.js viewer.

**Viewer:** https://ettubrutesbro.github.io/everything-library-animals/

## Packs

| Category | Models | GLB files |
| --- | ---: | ---: |
| Animals | 178 | 231 |
| Buildings | 85 | 215 |
| Consumables | 83 | 138 |
| Furnishings | 152 | 228 |
| Geology | 77 | 465 |
| **Total** | **575** | **1,277** |

Many models have several variants, which is why there are more files than models.

## What's here

| Path | Contents |
| --- | --- |
| `index.html` | The viewer: search, category filter, orbit view, per-model GLB download. |
| `models/<category>/` | The GLB files. Vertex-coloured, no textures, metres, Y-up, standing on the origin. |
| `models.json` | Manifest the viewer reads: name, category, source group, and per-variant triangle count, size and file. |
| `source/` | The original, unmodified `.blend` and `.fbx` files from each pack (Geology is `.fbx` only). |
| `tools/` | The script that generates `models/` and `models.json` from the FBX files. |

Each model's category is the pack it came from. `group` in the manifest is the name of the group the model sat in inside that pack's FBX.

## Rebuilding the models

```sh
cd tools
npm install
npm run build
```

This re-reads the FBX files in `source/` and rewrites `models/` and `models.json`. To add a pack, put its FBX in `source/` and add it to `PACKS` in `tools/build-models.mjs`.

## Running the viewer locally

The page fetches `models.json`, so it needs a web server rather than `file://`:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/. three.js is loaded from the jsDelivr CDN.

## Credit and license

The models were created by **David OReilly**. Everything Library © David OReilly.

- Source: http://davidoreilly.com/library
- License: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/); see `LICENSE.txt`, which ships with the packs.

The files in `source/` are unmodified. The files in `models/` are derived from them: split per model, converted to GLB, rescaled to metres, recentred and quantized. If you use these models, credit David OReilly as the license requires.
