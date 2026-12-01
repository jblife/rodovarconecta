"""Gera versões WebP leves das imagens de public/assets (miniatura 480px e banner 1600px)
e o índice src/lib/optimizedAssetManifest.ts usado por optimizedAsset() na interface.
Rode de novo sempre que adicionar imagens em public/assets:  python scripts/optimize-images.py
Requer Pillow (pip install pillow)."""
import json, os, sys
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'public', 'assets')
OUT = os.path.join(ASSETS, '_opt')
WIDTHS = (480, 1600)
manifest = {}
saved = 0
for dirpath, _dirs, files in os.walk(ASSETS):
    if os.path.commonpath([dirpath, OUT]) == OUT:
        continue
    for name in files:
        if not name.lower().endswith(('.png', '.jpg', '.jpeg')):
            continue
        src = os.path.join(dirpath, name)
        rel = os.path.relpath(src, ASSETS).replace(os.sep, '/')
        if os.path.getsize(src) < 60 * 1024:
            continue  # já é leve
        try:
            im = ImageOps.exif_transpose(Image.open(src))
        except Exception as e:
            print('ignorado', rel, e); continue
        has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
        im = im.convert('RGBA' if has_alpha else 'RGB')
        entry = {}
        for w in WIDTHS:
            target_w = min(w, im.width)
            h = round(im.height * target_w / im.width)
            out_rel = '_opt/' + os.path.splitext(rel)[0] + f'-{w}.webp'
            out_abs = os.path.join(ASSETS, out_rel)
            os.makedirs(os.path.dirname(out_abs), exist_ok=True)
            if not os.path.exists(out_abs) or os.path.getmtime(out_abs) < os.path.getmtime(src):
                im.resize((target_w, h), Image.LANCZOS).save(out_abs, 'WEBP', quality=80, method=6)
            entry[str(w)] = '/assets/' + out_rel
            saved += 1
        manifest['/assets/' + rel] = entry

ts = os.path.join(ROOT, 'src', 'lib', 'optimizedAssetManifest.ts')
with open(ts, 'w', encoding='utf-8') as f:
    f.write('// Gerado por scripts/optimize-images.py — não editar à mão.\n')
    f.write('export const OPTIMIZED_ASSETS: Record<string, Record<string, string>> = ')
    f.write(json.dumps(manifest, ensure_ascii=False, indent=1))
    f.write(';\n')
print(f'{len(manifest)} imagens indexadas, {saved} versões WebP')
