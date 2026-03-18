"""
FX News Scraper — main entry point.

Runs a single scrape-and-process cycle, then optionally schedules it
every 6 hours via APScheduler.

Usage:
    python main.py              # run once now
    python main.py --schedule   # run now, then every 6 hours
"""

import argparse
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

# Load .env before importing modules that read env vars
load_dotenv()

from apscheduler.schedulers.blocking import BlockingScheduler

from ai_processor import AIProcessor
from config import (
    ARTICLES_DIR,
    IMAGES_DIR,
    OUTPUT_DIR,
    SCRAPE_INTERVAL_HOURS,
    STATE_FILE,
)
from scraper import FXStreetScraper, ProcessedURLs
from storage import save_article

import requests

# ── Logging ────────────────────────────────────────────────────────────── #

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler(Path(__file__).parent / "fx_news.log", encoding="utf-8"),
    ],
)
logger = logging.getLogger(__name__)


# ── Output directories ─────────────────────────────────────────────────── #

def _ensure_dirs():
    for d in (OUTPUT_DIR, ARTICLES_DIR, IMAGES_DIR):
        d.mkdir(parents=True, exist_ok=True)


# ── Core job ───────────────────────────────────────────────────────────── #

def run_job():
    """Scrape → translate → rewrite → save, for all new articles."""
    _ensure_dirs()

    logger.info("=" * 60)
    logger.info("Job started at %s", datetime.now(timezone.utc).isoformat())

    api_key = os.getenv("ANTHROPIC_API_KEY")
    if not api_key:
        logger.error("ANTHROPIC_API_KEY not set. Aborting.")
        return

    processed_urls = ProcessedURLs(STATE_FILE)
    scraper = FXStreetScraper()
    ai = AIProcessor()
    http_session = requests.Session()

    # 1. Scrape new articles
    articles = scraper.scrape_new_articles(processed_urls)

    if not articles:
        logger.info("No new articles found this cycle.")
        return

    # 2. Process each article
    success = 0
    for article in articles:
        try:
            result = ai.process(article)
            save_article(result, http_session)
            processed_urls.add(article.url)
            processed_urls.save()
            success += 1
            logger.info("✓ Saved: %s", result.title_zh[:50])
        except Exception as e:
            logger.exception("Failed to process article %s: %s", article.url, e)

    logger.info("Job finished: %d/%d articles saved.", success, len(articles))
    logger.info("=" * 60)


# ── Entry point ────────────────────────────────────────────────────────── #

def main():
    parser = argparse.ArgumentParser(description="FX News Scraper")
    parser.add_argument(
        "--schedule",
        action="store_true",
        help=f"Keep running and repeat every {SCRAPE_INTERVAL_HOURS} hours",
    )
    args = parser.parse_args()

    # Always run once immediately
    run_job()

    if args.schedule:
        scheduler = BlockingScheduler(timezone="UTC")
        scheduler.add_job(
            run_job,
            trigger="interval",
            hours=SCRAPE_INTERVAL_HOURS,
            id="fx_news_job",
            name="FX News Scrape",
            misfire_grace_time=300,
        )
        logger.info(
            "Scheduler started — next run in %d hours. Press Ctrl+C to stop.",
            SCRAPE_INTERVAL_HOURS,
        )
        try:
            scheduler.start()
        except (KeyboardInterrupt, SystemExit):
            logger.info("Scheduler stopped.")


if __name__ == "__main__":
    main()
