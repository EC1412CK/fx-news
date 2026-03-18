"""Image processor — download chart images and apply XHS-friendly color treatment."""

import logging
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

import requests
from PIL import Image, ImageEnhance, ImageFilter

from config import IMAGE_SETTINGS, REQUEST_HEADERS

logger = logging.getLogger(__name__)


def _slug_from_url(url: str, index: int) -> str:
    """Derive a safe filename from an image URL."""
    path = urlparse(url).path
    name = Path(path).name
    # Keep only safe characters
    safe = "".join(c if c.isalnum() or c in "-_." else "_" for c in name)
    if not safe or safe == ".":
        safe = f"chart_{index}"
    # Ensure an extension
    if "." not in safe[-6:]:
        safe += ".jpg"
    return safe


def download_image(url: str, session: requests.Session) -> Image.Image | None:
    """Download an image and return a PIL Image, or None on failure."""
    try:
        resp = session.get(url, timeout=15, headers=REQUEST_HEADERS)
        resp.raise_for_status()
        img = Image.open(BytesIO(resp.content)).convert("RGBA")
        return img
    except Exception as e:
        logger.warning("Failed to download image %s: %s", url, e)
        return None


def apply_xhs_color_treatment(img: Image.Image) -> Image.Image:
    """
    Apply a warm, vibrant colour treatment suitable for Xiaohongshu:

    1. Resize if wider than max_width (preserve aspect ratio)
    2. Enhance brightness slightly
    3. Boost colour saturation
    4. Boost contrast slightly
    5. Blend a warm (orange-tinted) overlay at low opacity
    """
    s = IMAGE_SETTINGS

    # 1. Resize if too wide
    max_w = s["max_width"]
    if img.width > max_w:
        ratio = max_w / img.width
        new_h = int(img.height * ratio)
        img = img.resize((max_w, new_h), Image.LANCZOS)

    # Work in RGBA throughout so the overlay alpha-blend is correct
    rgb = img.convert("RGBA")

    # 2. Brightness
    enhancer = ImageEnhance.Brightness(rgb.convert("RGB"))
    rgb_bright = enhancer.enhance(s["brightness"]).convert("RGBA")

    # 3. Saturation (colour / vibrance)
    enhancer = ImageEnhance.Color(rgb_bright.convert("RGB"))
    rgb_sat = enhancer.enhance(s["saturation"]).convert("RGBA")

    # 4. Contrast
    enhancer = ImageEnhance.Contrast(rgb_sat.convert("RGB"))
    rgb_con = enhancer.enhance(s["contrast"]).convert("RGBA")

    # 5. Warm overlay: create a solid colour layer at low alpha and composite
    r, g, b = s["warm_overlay_color"]
    a = s["warm_overlay_alpha"]
    overlay = Image.new("RGBA", rgb_con.size, (r, g, b, a))
    result = Image.alpha_composite(rgb_con, overlay)

    return result.convert("RGB")


def process_article_images(
    image_urls: list[str],
    article_slug: str,
    images_dir: Path,
    session: requests.Session,
) -> list[str]:
    """
    Download and colour-treat all images for one article.
    Returns list of saved file paths (relative to images_dir).
    """
    saved_paths: list[str] = []
    article_img_dir = images_dir / article_slug
    article_img_dir.mkdir(parents=True, exist_ok=True)

    for i, url in enumerate(image_urls):
        filename = _slug_from_url(url, i)
        out_path = article_img_dir / filename

        if out_path.exists():
            saved_paths.append(str(out_path))
            continue

        img = download_image(url, session)
        if img is None:
            continue

        try:
            treated = apply_xhs_color_treatment(img)
            # Save as JPEG for smaller file size (PNG for images with transparency)
            if filename.lower().endswith(".png"):
                treated.save(out_path, "PNG", optimize=True)
            else:
                out_path = out_path.with_suffix(".jpg")
                treated.save(out_path, "JPEG", quality=92, optimize=True)

            saved_paths.append(str(out_path))
            logger.info("Saved chart image: %s", out_path.name)
        except Exception as e:
            logger.warning("Failed to process image %s: %s", url, e)

    return saved_paths
