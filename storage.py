"""Storage — save processed articles as JSON metadata + Markdown XHS post."""

import json
import logging
import re
from datetime import datetime
from pathlib import Path

import requests

from ai_processor import ProcessedArticle
from config import ARTICLES_DIR, IMAGES_DIR
from image_processor import process_article_images

logger = logging.getLogger(__name__)


def _make_slug(title: str, pub_date: str) -> str:
    """Create a filesystem-safe slug from article title + date."""
    # Try to extract a short date prefix
    date_prefix = ""
    if pub_date:
        try:
            dt = datetime.fromisoformat(pub_date.replace("Z", "+00:00"))
            date_prefix = dt.strftime("%Y%m%d")
        except ValueError:
            pass

    # Sanitise title
    slug_title = re.sub(r"[^\w\s-]", "", title.lower())
    slug_title = re.sub(r"[\s_-]+", "-", slug_title).strip("-")[:60]

    return f"{date_prefix}-{slug_title}" if date_prefix else slug_title


def save_article(processed: ProcessedArticle, session: requests.Session) -> Path:
    """
    Save one processed article to disk:

    output/articles/<slug>/
        article.json     — full metadata
        post.md          — XHS-style Markdown post (ready to copy-paste)

    output/images/<slug>/
        chart_*.jpg      — colour-treated chart images

    Returns the article directory path.
    """
    article = processed.original
    slug = _make_slug(article.title, article.published_at)

    article_dir = ARTICLES_DIR / slug
    article_dir.mkdir(parents=True, exist_ok=True)

    # ---- 1. Download and process images --------------------------------
    image_paths: list[str] = []
    if article.image_urls:
        image_paths = process_article_images(
            article.image_urls,
            slug,
            IMAGES_DIR,
            session,
        )

    # ---- 2. Save JSON metadata -----------------------------------------
    metadata = {
        "slug": slug,
        "url": article.url,
        "topic": article.topic,
        "topic_tag": article.topic_tag,
        "title_en": article.title,
        "title_zh": processed.title_zh,
        "author": article.author,
        "published_at": article.published_at,
        "scraped_at": article.scraped_at,
        "summary_zh": processed.summary_zh,
        "content_en": article.content,
        "xhs_content": processed.xhs_content,
        "hashtags": processed.hashtags,
        "image_urls_original": article.image_urls,
        "image_paths_processed": image_paths,
    }

    json_path = article_dir / "article.json"
    json_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2))
    logger.info("Saved JSON: %s", json_path)

    # ---- 3. Save Markdown XHS post -------------------------------------
    md_lines = [
        f"# {processed.title_zh}",
        "",
        f"> 原文: [{article.title}]({article.url})",
        f"> 发布时间: {article.published_at}  |  作者: {article.author}",
        "",
        "---",
        "",
        processed.xhs_content,
        "",
        "---",
        "",
        processed.hashtags,
    ]

    # Append processed image references
    if image_paths:
        md_lines += ["", "**图表：**", ""]
        for p in image_paths:
            rel = Path(p).relative_to(IMAGES_DIR.parent)
            md_lines.append(f"![chart]({rel})")

    md_path = article_dir / "post.md"
    md_path.write_text("\n".join(md_lines), encoding="utf-8")
    logger.info("Saved Markdown post: %s", md_path)

    return article_dir
