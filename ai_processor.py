"""Gemini AI processor — translate articles to Chinese and rewrite in XHS style."""

import logging
import time
from dataclasses import dataclass

import google.generativeai as genai

from config import GEMINI_MODEL, TOPIC_HASHTAGS
from scraper import Article

logger = logging.getLogger(__name__)

# Free tier: 15 requests/minute → wait 4s between calls to stay safe
_CALL_INTERVAL = 4


@dataclass
class ProcessedArticle:
    original: Article
    title_zh: str
    summary_zh: str      # 2-3 sentence Chinese summary
    xhs_content: str     # Full Xiaohongshu-style post
    hashtags: str


class AIProcessor:
    def __init__(self):
        # Reads GOOGLE_API_KEY from env (configured in main.py after load_dotenv)
        import os
        genai.configure(api_key=os.environ["GOOGLE_API_KEY"])
        self.model = genai.GenerativeModel(GEMINI_MODEL)

    def _call(self, system: str, user: str) -> str:
        """Single Gemini API call; returns response text."""
        prompt = f"{system}\n\n{user}"
        response = self.model.generate_content(prompt)
        time.sleep(_CALL_INTERVAL)   # respect free-tier rate limit
        return response.text.strip()

    # ------------------------------------------------------------------ #
    #  Step 1 — translate title                                            #
    # ------------------------------------------------------------------ #

    def _translate_title(self, article: Article) -> str:
        system = (
            "你是一位专业的金融翻译专家，专注于外汇、大宗商品和宏观经济新闻。"
            "将英文财经标题翻译成简洁、准确的中文，保留所有数字、货币对和专有名词。"
            "只输出翻译结果，不要任何解释。"
        )
        user = f"请翻译以下标题：\n\n{article.title}"
        return self._call(system, user)

    # ------------------------------------------------------------------ #
    #  Step 2 — translate and summarize article body                       #
    # ------------------------------------------------------------------ #

    def _translate_summary(self, article: Article) -> str:
        system = (
            "你是一位专业的金融分析师和翻译专家。"
            "将以下英文财经新闻文章翻译成中文，然后提炼出2-3句核心要点摘要。"
            "格式要求：直接输出中文摘要，简洁有力，突出最重要的数据和结论。"
        )
        content_preview = article.content[:3000]
        user = (
            f"文章标题：{article.title}\n\n"
            f"文章内容（节选）：\n{content_preview}\n\n"
            "请提供2-3句中文摘要，直接输出，无需标题或格式前缀。"
        )
        return self._call(system, user)

    # ------------------------------------------------------------------ #
    #  Step 3 — rewrite as XHS viral post                                  #
    # ------------------------------------------------------------------ #

    def _write_xhs_post(self, article: Article, title_zh: str, summary_zh: str) -> str:
        system = """你是一位小红书爆款财经博主，擅长将枯燥的财经新闻转化为年轻人爱看的干货笔记。

小红书爆款写作公式：
1. 开头：用1-2句话抓住眼球（可以用疑问句、数字、惊叹等）
2. 中间：用短段落+emoji+数据讲清楚核心信息，每个要点独立成段
3. 关键数据：用加粗格式（**数字**）或🔢标出
4. 结尾：给出简短的个人观点或投资提示（温馨提示：仅供参考，非投资建议）
5. 全程使用中文，语气活泼但专业
6. 控制在400-600字以内

禁止：
- 不要写"小红书"这个词
- 不要写"免责声明"长段
- 不要用官方媒体腔调
- 不要空洞的废话"""

        content_preview = article.content[:2000]
        user = (
            f"原文标题：{article.title}\n"
            f"中文标题：{title_zh}\n"
            f"核心摘要：{summary_zh}\n"
            f"话题分类：{article.topic}\n\n"
            f"原文内容（节选）：\n{content_preview}\n\n"
            "请写一篇爆款笔记。直接输出笔记正文，不要写任何前缀或说明。"
        )
        return self._call(system, user)

    # ------------------------------------------------------------------ #
    #  Public: process one article                                         #
    # ------------------------------------------------------------------ #

    def process(self, article: Article) -> ProcessedArticle:
        logger.info("Processing article: %s", article.title[:60])

        title_zh = self._translate_title(article)
        logger.debug("Title: %s", title_zh)

        summary_zh = self._translate_summary(article)
        logger.debug("Summary done (%d chars)", len(summary_zh))

        xhs_content = self._write_xhs_post(article, title_zh, summary_zh)
        logger.debug("XHS post done (%d chars)", len(xhs_content))

        hashtags = TOPIC_HASHTAGS.get(article.topic_tag, "#外汇 #财经 #投资")

        return ProcessedArticle(
            original=article,
            title_zh=title_zh,
            summary_zh=summary_zh,
            xhs_content=xhs_content,
            hashtags=hashtags,
        )
