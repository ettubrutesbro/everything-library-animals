# Everything Library – Animals

The animal 3D models from David OReilly's *Everything Library 01 – Animals* asset pack, split into one file per model, with a searchable three.js viewer.

**Viewer:** https://ettubrutesbro.github.io/everything-library-animals/

## What's here

| Path | Contents |
| --- | --- |
| `index.html` | The viewer: search, category and tag filters, orbit view, per-model GLB download. |
| `models/` | 231 GLB files covering 178 models (some models have several variants). Vertex-coloured, no textures, metres, Y-up, standing on the origin. |
| `models.json` | Manifest the viewer reads: name, category, tags, and per-variant triangle count, size and file. |
| `source/` | The original, unmodified `.blend` and `.fbx` files from the pack. |
| `tools/` | The script that generates `models/` and `models.json` from the FBX. |

## Categories and tags

The categories and tags are **not** part of the original pack. They were written by hand for this viewer in `tools/tags.mjs`, starting from the groups in the source FBX. A few models were moved out of their source group where it was misleading (for example the vampire bat sat with the birds, and the snail and earthworm with the insects).

## Rebuilding the models

```sh
cd tools
npm install
npm run build
```

This re-reads `source/EverythingLibrary_Animals_001.fbx` and rewrites `models/` and `models.json`. Edit `tools/tags.mjs` to change a model's name, category or tags.

## Running the viewer locally

The page fetches `models.json`, so it needs a web server rather than `file://`:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/. three.js is loaded from the jsDelivr CDN.

## Credit and license

The models were created by **David OReilly**.

- Source: https://davidoreilly.itch.io/everything-library-animals
- License: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)

The files in `source/` are unmodified. The files in `models/` are derived from them: split per model, converted to GLB, rescaled to metres, recentred and quantized. If you use these models, credit David OReilly as the license requires.
