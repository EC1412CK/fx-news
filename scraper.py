"""FXStreet news scraper — fetches articles for configured topics."""

import json
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

from config import REQUEST_HEADERS, SEARCH_TOPICS, STATE_FILE

logger = logging.getLogger(__name__)


@dataclass
class Article:
    url: str
    title: str
    published_at: str
    author: str
    content: str
    topic: str
    topic_tag: str
    image_urls: list[str] = field(default_factory=list)
    scraped_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ProcessedURLs:
    """Persist already-processed URLs so we don't re-translate on every run."""

    def __init__(self, path=STATE_FILE):
        self.path = path
        self._urls: set[str] = set()
        self._load()

    def _load(self):
        if self.path.exists():
            try:
                self._urls = set(json.loads(self.path.read_text()))
            except Exception:
                self._urls = set()

    def save(self):
        self.path.write_text(json.dumps(list(self._urls), indent=2))

    def contains(self, url: str) -> bool:
        return url in self._urls

    def add(self, url: str):
        self._urls.add(url)


class FXStreetScraper:
    BASE_URL = "https://www.fxstreet.com"

    def __init__(self):
        self.session = requests.Session()
        self.session.headers.update(REQUEST_HEADERS)

    def _get(self, url: str, retries: int = 3) -> Optional[BeautifulSoup]:
        for attempt in range(retries):
            try:
                resp = self.session.get(url, timeout=20)
                resp.raise_for_status()
                return BeautifulSoup(resp.text, "lxml")
            except requests.HTTPError as e:
                if e.response.status_code == 429:
                    wait = 2 ** (attempt + 1)
                    logger.warning("Rate limited, waiting %ds", wait)
                    time.sleep(wait)
                else:
                    logger.error("HTTP error %s for %s", e.response.status_code, url)
                    return None
            except requests.RequestException as e:
                logger.warning("Request error for %s: %s", url, e)
                if attempt < retries - 1:
                    time.sleep(2 ** attempt)
        return None

    # ------------------------------------------------------------------ #
    #  Collect article links from a topic listing page                     #
    # ------------------------------------------------------------------ #

    def get_article_links(self, topic: dict) -> list[str]:
        """Return a list of absolute article URLs from a topic page."""
        soup = self._get(topic["url"])
        if not soup:
            return []

        links: list[str] = []

        # FXStreet article links are in <a> tags whose href contains the
        # date-path pattern  /YYYY/MM/DD/  or simply point to /news/
        for a in soup.select("a[href]"):
            href = a["href"]
            if not href:
                continue
            abs_url = urljoin(self.BASE_URL, href)
            parsed = urlparse(abs_url)
            # Keep only fxstreet.com paths that look like news articles
            if (
                "fxstreet.com" in parsed.netloc
                and "/news/" in parsed.path
                and parsed.path.count("/") >= 4  # /news/YYYY/MM/DD/slug
                and abs_url not in links
            ):
                links.append(abs_url)

        # Deduplicate while preserving order
        seen: set[str] = set()
        unique: list[str] = []
        for l in links:
            if l not in seen:
                seen.add(l)
                unique.append(l)

        logger.info("Found %d links on %s", len(unique), topic["url"])
        return unique[:20]  # cap at 20 per topic per run

    # ------------------------------------------------------------------ #
    #  Parse a single article page                                         #
    # ------------------------------------------------------------------ #

    def parse_article(self, url: str, topic: dict) -> Optional[Article]:
        soup = self._get(url)
        if not soup:
            return None

        # Title
        title_el = (
            soup.select_one("h1.fxs_headline_tiny")
            or soup.select_one("h1.fxs_article_title")
            or soup.select_one("h1")
        )
        title = title_el.get_text(strip=True) if title_el else ""
        if not title:
            logger.debug("No title found at %s, skipping", url)
            return None

        # Published date
        time_el = soup.select_one("time[datetime]")
        published_at = time_el["datetime"] if time_el else ""

        # Author
        author_el = soup.select_one("a.fxs_author_name") or soup.select_one(
            "[data-testid='article-author-name']"
        )
        author = author_el.get_text(strip=True) if author_el else "FXStreet"

        # Article body — try multiple selectors FXStreet uses
        body_el = (
            soup.select_one("div.fxs_article_magnet")
            or soup.select_one("div.fxs_article_content")
            or soup.select_one("article")
            or soup.select_one("div.fxs_entryBody")
        )
        if not body_el:
            logger.debug("No body found at %s", url)
            return None

        # Extract plain text, keeping paragraph structure
        paragraphs = []
        for elem in body_el.find_all(["p", "h2", "h3", "li", "blockquote"]):
            text = elem.get_text(strip=True)
            if text and len(text) > 20:
                paragraphs.append(text)
        content = "\n\n".join(paragraphs)

        if len(content) < 100:
            logger.debug("Content too short at %s, skipping", url)
            return None

        # Images (charts) — look for <img> inside the article body
        image_urls: list[str] = []
        for img in body_el.find_all("img"):
            src = img.get("src") or img.get("data-src") or img.get("data-lazy-src")
            if not src:
                continue
            abs_img = urljoin(self.BASE_URL, src)
            # Skip tiny icons/avatars — only keep larger chart images
            width = img.get("width")
            if width and int(str(width).replace("px", "") or 0) < 100:
                continue
            if any(skip in abs_img for skip in ["avatar", "logo", "icon", "author"]):
                continue
            if abs_img not in image_urls:
                image_urls.append(abs_img)

        return Article(
            url=url,
            title=title,
            published_at=published_at,
            author=author,
            content=content,
            topic=topic["name"],
            topic_tag=topic["tag"],
            image_urls=image_urls,
        )

    # ------------------------------------------------------------------ #
    #  Public: scrape all topics, skip already-processed URLs              #
    # ------------------------------------------------------------------ #

    def scrape_new_articles(self, processed: ProcessedURLs) -> list[Article]:
        articles: list[Article] = []

        for topic in SEARCH_TOPICS:
            logger.info("Scraping topic: %s", topic["name"])
            links = self.get_article_links(topic)

            for url in links:
                if processed.contains(url):
                    logger.debug("Already processed: %s", url)
                    continue

                logger.info("Fetching article: %s", url)
                article = self.parse_article(url, topic)

                if article:
                    articles.append(article)
                    logger.info("Scraped: %s", article.title[:60])

                # Polite delay between requests
                time.sleep(1.5)

        logger.info("Total new articles scraped: %d", len(articles))
        return articles
