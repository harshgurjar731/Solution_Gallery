"""Server-side thumbnail helpers.

* Images are resized/cropped to a 16:9 JPEG.
* Office files (pptx/docx/xlsx) usually embed `docProps/thumbnail.jpeg` - we extract it.
* Video / PDF thumbnails are captured in the browser at upload time and sent alongside the file.
"""

import io
import logging
import os
import zipfile
from typing import BinaryIO

from PIL import Image, ImageOps

log = logging.getLogger(__name__)

THUMB_SIZE = (960, 540)
OFFICE_EXTS = {".pptx", ".docx", ".xlsx", ".ppsx", ".potx"}


def make_thumbnail(data: bytes | BinaryIO, size: tuple[int, int] = THUMB_SIZE) -> bytes | None:
    try:
        src = io.BytesIO(data) if isinstance(data, (bytes, bytearray)) else data
        with Image.open(src) as img:
            img = ImageOps.exif_transpose(img)
            if img.mode not in ("RGB", "L"):
                bg = Image.new("RGB", img.size, (255, 255, 255))
                rgba = img.convert("RGBA")
                bg.paste(rgba, mask=rgba.split()[-1])
                img = bg
            img = ImageOps.fit(img.convert("RGB"), size, Image.Resampling.LANCZOS, centering=(0.5, 0.4))
            out = io.BytesIO()
            img.save(out, "JPEG", quality=84, optimize=True, progressive=True)
            return out.getvalue()
    except Exception as exc:
        log.info("thumbnail generation failed: %s", exc)
        return None


def office_thumbnail(stream: BinaryIO, filename: str) -> bytes | None:
    if os.path.splitext(filename.lower())[1] not in OFFICE_EXTS:
        return None
    try:
        stream.seek(0)
        with zipfile.ZipFile(stream) as zf:
            for name in ("docProps/thumbnail.jpeg", "docProps/thumbnail.jpg", "docProps/thumbnail.png"):
                if name in zf.namelist():
                    return make_thumbnail(zf.read(name))
    except Exception as exc:
        log.info("office thumbnail extraction failed for %s: %s", filename, exc)
    finally:
        stream.seek(0)
    return None
