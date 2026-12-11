"""Shrinks art-src/<pack>/*.png into the WebP files the game loads from public/packs/<pack>/art/ (needs Pillow).

Usage: python3 tools/optimize-art.py [pack]   (default corporate-hell)
"""
import glob, os, sys
from PIL import Image

pack = sys.argv[1] if len(sys.argv) > 1 else "corporate-hell"
out = f"public/packs/{pack}/art"
os.makedirs(out, exist_ok=True)
for src in sorted(glob.glob(f"art-src/{pack}/*.png")):
    name = os.path.splitext(os.path.basename(src))[0]
    im = Image.open(src)
    if name.startswith("portrait-"):
        im = im.convert("RGBA").resize((384, 384), Image.LANCZOS)
        im.save(f"{out}/{name}.webp", quality=86, method=6)
    else:
        im = im.convert("RGB").resize((1536, 1024), Image.LANCZOS)
        im.save(f"{out}/{name}.webp", quality=80, method=6)
    print(name, os.path.getsize(f"{out}/{name}.webp") // 1024, "KB")
