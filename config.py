"""Configuration for FX News scraper."""

import os
from pathlib import Path

# Output directories
BASE_DIR = Path(__file__).parent
OUTPUT_DIR = BASE_DIR / "output"
ARTICLES_DIR = OUTPUT_DIR / "articles"
IMAGES_DIR = OUTPUT_DIR / "images"
STATE_FILE = OUTPUT_DIR / "processed_urls.json"

# Gemini model (free tier: 1500 requests/day)
GEMINI_MODEL = "gemini-1.5-flash"

# Scrape interval in hours
SCRAPE_INTERVAL_HOURS = 6

# FXStreet news tag URLs to scrape
SEARCH_TOPICS = [
    {
        "name": "AUD/USD",
        "url": "https://www.fxstreet.com/currencies/australian-dollar/news",
        "tag": "aud-usd",
    },
    {
        "name": "澳大利亚经济",
        "url": "https://www.fxstreet.com/news/tags/australia",
        "tag": "australia",
    },
    {
        "name": "RBA利率",
        "url": "https://www.fxstreet.com/news/tags/rba",
        "tag": "rba",
    },
    {
        "name": "美联储",
        "url": "https://www.fxstreet.com/news/tags/federal-reserve",
        "tag": "federal-reserve",
    },
    {
        "name": "美国通胀",
        "url": "https://www.fxstreet.com/news/tags/inflation",
        "tag": "inflation",
    },
    {
        "name": "黄金",
        "url": "https://www.fxstreet.com/commodities/metals/gold/news",
        "tag": "gold",
    },
    {
        "name": "原油",
        "url": "https://www.fxstreet.com/commodities/energies/crude-oil/news",
        "tag": "crude-oil",
    },
]

# HTTP request headers (mimic a real browser)
REQUEST_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/122.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate, br",
    "Connection": "keep-alive",
    "Cache-Control": "no-cache",
}

# Image color transformation settings (for XHS-friendly aesthetic)
IMAGE_SETTINGS = {
    # Brightness multiplier (1.0 = no change, >1 = brighter)
    "brightness": 1.05,
    # Color saturation multiplier (1.0 = no change, >1 = more saturated)
    "saturation": 1.2,
    # Contrast multiplier
    "contrast": 1.05,
    # Warm tint overlay RGBA (orange-warm glow, low alpha)
    "warm_overlay_color": (255, 200, 150),
    "warm_overlay_alpha": 20,
    # Max image width (resize if wider)
    "max_width": 1080,
}

# XHS hashtags to append (by topic)
TOPIC_HASHTAGS = {
    "aud-usd": "#澳元 #AUDUSD #外汇 #澳元美元 #汇率",
    "australia": "#澳大利亚 #澳洲经济 #RBA #澳洲 #外汇",
    "rba": "#澳洲央行 #RBA #利率 #货币政策 #澳大利亚",
    "federal-reserve": "#美联储 #Fed #美国利率 #货币政策 #美元",
    "inflation": "#通货膨胀 #CPI #通胀 #物价 #经济数据",
    "gold": "#黄金 #Gold #贵金属 #XAU #黄金价格",
    "crude-oil": "#原油 #石油 #WTI #油价 #大宗商品",
}
