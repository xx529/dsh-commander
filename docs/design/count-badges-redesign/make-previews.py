#!/usr/bin/env python3
"""从 1440×900 全场景截图裁出气泡+浮球的局部特写（画廊卡片用，2× 放大）。"""
from pathlib import Path
from PIL import Image

BOX = (820, 520, 1440, 900)
for name in ('a-hover-dark', 'b-hover-dark', 'c-hover-dark', 'a-hover-light', 'b-hover-light', 'c-hover-light'):
    src = Path('shots') / f'{name}.png'
    if not src.exists():
        continue
    image = Image.open(src).convert('RGB').crop(BOX)
    image = image.resize((image.width * 2, image.height * 2), Image.LANCZOS)
    out = Path('shots') / f'{name.replace("-hover", "-preview")}.png'
    image.save(out, optimize=True)
    print(out)
