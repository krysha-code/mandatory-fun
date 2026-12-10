"""Shrinks art-src/*.png into the WebP files the game loads from public/art/ (needs Pillow)."""
import glob, os
from PIL import Image

os.makedirs("public/art", exist_ok=True)
for src in sorted(glob.glob("art-src/*.png")):
    name = os.path.splitext(os.path.basename(src))[0]
    im = Image.open(src)
    if name.startswith("portrait-"):
        im = im.convert("RGBA").resize((384, 384), Image.LANCZOS)
        im.save(f"public/art/{name}.webp", quality=86, method=6)
    else:
        im = im.convert("RGB").resize((1536, 1024), Image.LANCZOS)
        im.save(f"public/art/{name}.webp", quality=80, method=6)
    print(name, os.path.getsize(f"public/art/{name}.webp") // 1024, "KB")
