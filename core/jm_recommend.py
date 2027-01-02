# -*- coding: utf-8 -*-
"""
jm_recommend —— 首页推荐去重与每日轮换辅助。

解决两个真实问题
----------------
1. 「每日推荐」重复：同一本子不同语言/汉化组的条目 ID 不同、标题不同，
   但封面是同一张图；只按 ID/标题去重抓不到。
2. 「每日推荐」天天一样 / 全是已下载本子：旧实现在书架作者里取最高频
   作者做站内搜索，内容自然固定在已下载作品附近。

本模块提供：
* ``title_key``      标题归一化（去掉汉化组/语言/标点）
* ``dhash``          封面差异哈希（dHash），用于识别同图不同 ID
* ``pick_daily``     按日期种子打乱候选池，排除已下载/其它板块后去重
* ``dedupe_sections`` 跨板块按 ID / 标题去重

不依赖 jmcomic / tkinter / Android。
"""

import datetime
import random
import re

try:
    from PIL import Image
except Exception:            # 极简环境（理论上不会发生）
    Image = None

__all__ = ['today_str', 'daily_seed', 'title_key', 'dhash', 'hamming',
           'dedupe_entries', 'pick_daily', 'dedupe_sections',
           'fingerprint_sets', 'collect_interest_terms',
           'collect_interest_profile', 'progress_ratio']

# 语言 / 汉化组 / 版本标记：这些标签不参与标题去重
_LANG_MARK_RE = re.compile(
    r'[\[\(（【][^\]\)）】]*(?:中文|漢化|汉化|日文|英文|無修正|无修正|'
    r'全彩|DL版|中国翻訳|中国翻译|翻譯|翻译|生肉|熟肉)[^\]\)）】]*[\]\)）】]',
    re.I)
_BRACKET_RE = re.compile(r'[\[\(（【][^\]\)）】]*[\]\)）】]')
_NON_WORD_RE = re.compile(r'[^\w一-鿿]+', re.UNICODE)


def today_str(date=None):
    d = date or datetime.date.today()
    return d.strftime('%Y-%m-%d')


def daily_seed(date=None):
    """同一天返回同一个种子，跨天变化。"""
    d = date or datetime.date.today()
    return int(d.strftime('%Y%m%d'))


def progress_ratio(progress):
    """阅读进度百分比（0~1）。用于判断「是否认真看过」这本。

    * 分页阅读：index 从 0 开始，按 (index + 1) / total 计算；
    * 长图滚动：优先用调用方保存的 scrollRatio；
    * completed=True 视为 1.0。
    """
    progress = progress or {}
    try:
        total = int(progress.get('total') or 0)
        index = int(progress.get('index') or 0)
        chapter = int(progress.get('chapter') or 0)
        chapter_total = int(progress.get('chapter_total') or 0)
    except Exception:
        total, index, chapter, chapter_total = 0, 0, 0, 0

    ratio = progress.get('scrollRatio')
    page_ratio = None
    if total > 0:
        page_ratio = max(0.0, min(1.0, float(index + 1) / float(total)))
    else:
        try:
            if ratio is not None:
                page_ratio = max(0.0, min(1.0, float(ratio)))
        except Exception:
            page_ratio = None
    if page_ratio is None and progress.get('completed'):
        page_ratio = 1.0
    if page_ratio is None:
        page_ratio = 0.0

    # 在线阅读：章节进度 + 当前章页内进度，才是整本进度
    if chapter_total > 0:
        return max(0.0, min(
            1.0, (float(chapter) + page_ratio) / float(chapter_total)))
    return page_ratio


def title_key(title):
    """把标题归一化成去重键：去汉化组/语言标记/标点/大小写。"""
    s = str(title or '').lower()
    s = _LANG_MARK_RE.sub(' ', s)
    s = _BRACKET_RE.sub(' ', s)
    s = _NON_WORD_RE.sub('', s)
    return s


def dhash(path, hash_size=8):
    """计算图片的差异哈希（dHash），失败返回 None。"""
    if Image is None or not path:
        return None
    try:
        with Image.open(path) as im:
            im = im.convert('L').resize(
                (hash_size + 1, hash_size), Image.Resampling.LANCZOS)
            pixels = list(im.getdata())
    except Exception:
        try:
            with Image.open(path) as im:
                im = im.convert('L').resize(
                    (hash_size + 1, hash_size), Image.LANCZOS)
                pixels = list(im.getdata())
        except Exception:
            return None
    bits = 0
    width = hash_size + 1
    for row in range(hash_size):
        base = row * width
        for col in range(hash_size):
            left = pixels[base + col]
            right = pixels[base + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    # 纯色/近似纯色封面会产生全 0 或全 1 的退化哈希；
    # 用这种哈希去重会把所有纯色封面误判成同一张，直接放弃更安全。
    if bits in (0, (1 << (hash_size * hash_size)) - 1):
        return None
    return bits


def hamming(a, b):
    return bin(int(a) ^ int(b)).count('1')


def dedupe_entries(entries, cover_path=None, threshold=6, limit=None,
                   exclude_ids=None, exclude_titles=None,
                   exclude_hashes=None):
    """按 ID、标题、封面 dHash 去重。

    :param cover_path: 可调用对象 aid -> 本地封面路径（可以为 None）
    :param threshold:  两张封面 dHash 的汉明距离 ≤ threshold 视为同一本
    :param exclude_hashes: 已下载作品封面哈希集合（含不同语言版本）
    """
    excluded_ids = {str(x) for x in (exclude_ids or []) if str(x)}
    excluded_titles = set(exclude_titles or [])
    blocked_hashes = list(exclude_hashes or [])
    seen_ids = set()
    seen_titles = set()
    hashes = list(blocked_hashes)
    out = []

    for entry in entries or []:
        aid = str(entry.get('id') or '').strip()
        if not aid or aid in seen_ids or aid in excluded_ids:
            continue
        key = title_key(entry.get('title'))
        if key and (key in seen_titles or key in excluded_titles):
            continue

        path = None
        if cover_path is not None:
            try:
                path = cover_path(aid)
            except Exception:
                path = None
        digest = dhash(path) if path else None
        if digest is not None:
            if any(hamming(digest, old) <= threshold for old in hashes):
                continue
            hashes.append(digest)

        seen_ids.add(aid)
        if key:
            seen_titles.add(key)
        out.append(entry)
        if limit and len(out) >= limit:
            break
    return out


def pick_daily(pool, limit=6, seed=None, downloaded_ids=(), exclude_ids=(),
               cover_path=None, threshold=6, max_candidates=18,
               exclude_titles=(), exclude_hashes=()):
    """按日期种子生成当天的推荐。

    * 排除书架里已下载的本子（ID、标题、封面哈希）；
    * 排除其它板块已经展示过的 ID / 上一轮日推；
    * 打乱后做 ID/标题/封面去重，返回最多 limit 本。
    """
    rnd = random.Random(daily_seed() if seed is None else int(seed))
    downloaded = {str(x) for x in (downloaded_ids or []) if str(x)}
    excluded = {str(x) for x in (exclude_ids or []) if str(x)}
    blocked_titles = set(exclude_titles or [])

    candidates = []
    seen = set()
    for entry in pool or []:
        aid = str(entry.get('id') or '').strip()
        if not aid or aid in seen or aid in downloaded or aid in excluded:
            continue
        key = title_key(entry.get('title'))
        if key and key in blocked_titles:
            continue
        seen.add(aid)
        candidates.append(entry)
    rnd.shuffle(candidates)
    # 限制参与封面哈希的数量，避免首页为了去重下载几十张封面
    candidates = candidates[:max(1, int(max_candidates or 1))]
    return dedupe_entries(candidates, cover_path=cover_path,
                          threshold=threshold, limit=limit,
                          exclude_titles=blocked_titles,
                          exclude_hashes=exclude_hashes)


def fingerprint_sets(entries, cover_path=None):
    """把一组作品转成去重指纹：ID / 标题键 / 封面 dHash。

    用于「排除已下载作品」：即使下载的是另一语言版本、ID 和标题都不同，
    只要封面相同也会被挡住。
    """
    ids, titles, hashes = set(), set(), []
    for entry in entries or []:
        aid = str(entry.get('id') or '').strip()
        if aid:
            ids.add(aid)
        key = title_key(entry.get('title'))
        if key:
            titles.add(key)
        if cover_path is not None and aid:
            try:
                path = cover_path(aid)
            except Exception:
                path = None
            digest = dhash(path) if path else None
            if digest is not None:
                hashes.append(digest)
    return {'ids': ids, 'titles': titles, 'hashes': hashes}


def _search_title(title):
    """把标题清洗成适合站内搜索的短语（去本子组/语言标记）。"""
    s = str(title or '').strip()
    if not s:
        return ''
    s = _LANG_MARK_RE.sub(' ', s)
    s = _BRACKET_RE.sub(' ', s)
    s = re.sub(r'[\s\-_—·.,，。:：;；!！?？/\\|]+', ' ', s).strip()
    return s[:40]


def collect_interest_terms(favorites=None, history_entries=None,
                           max_tags=3, max_authors=3, max_titles=2,
                           max_terms=6):
    """从收藏与观看历史提取检索词。

    返回 [('tag'|'site', term), ...]，按收藏标签/作者、历史作者/标题排序。
    这里刻意不遍历整个书架：书架代表「已下载」，不是兴趣信号；
    观看历史与收藏才代表用户真正想看的。
    """
    from collections import Counter
    tags = Counter()
    authors = Counter()
    titles = []

    for fav in favorites or []:
        for tag in fav.get('tags') or []:
            tag = str(tag or '').strip()
            if tag:
                tags[tag] += 1
        for author in fav.get('authors') or []:
            author = str(author or '').strip()
            if author:
                authors[author] += 1
        title = _search_title(fav.get('title'))
        if title and title not in titles:
            titles.append(title)

    for entry in history_entries or []:
        for tag in entry.get('tags') or []:
            tag = str(tag or '').strip()
            if tag:
                tags[tag] += 1
        for author in entry.get('authors') or []:
            author = str(author or '').strip()
            if author:
                authors[author] += 1
        title = _search_title(entry.get('title'))
        if title and title not in titles:
            titles.append(title)

    terms = []
    seen = set()

    def _add(stype, term):
        term = str(term or '').strip()
        if not term:
            return
        key = (stype, term.lower())
        if key in seen:
            return
        seen.add(key)
        terms.append((stype, term))

    for tag, _count in tags.most_common(max_tags):
        _add('tag', tag)
    for author, _count in authors.most_common(max_authors):
        _add('site', author)
    for title in titles[:max_titles]:
        _add('site', title)
    return terms[:max_terms]


def collect_interest_profile(favorites=None, history_entries=None,
                             liked_entries=None, progress_entries=None,
                             searches=None, max_terms=8,
                             cloud_favorites=None, cloud_history=None,
                             cloud_tracking=None):
    """按信号强度汇总推荐词，并保留可展示的来源理由。

    返回按综合权重排序的 ``[{'type','term','reason','score'}, ...]``。
    此函数只处理本地结构，不发网络请求；旧调用方仍可继续使用
    ``collect_interest_terms`` 获取 ``[(type, term), ...]``。
    """
    from collections import Counter

    scores = Counter()
    reasons = {}
    reason_priority = {}
    display_terms = {}

    def _term(value):
        return str(value or '').strip()

    def _add(kind, term, weight, reason, priority):
        term = _term(term)
        if not term or weight <= 0:
            return
        lowered = term.lower()
        key = (kind, lowered)
        # 同一个词可能同时来自标签、作者与站内搜索。只保留更强的语义类型，
        # 将权重合并，避免同一词发两次请求或在榜单中出现两次。
        kind_rank = {'tag': 3, 'author': 2, 'site': 1}
        existing = None
        for old_key in list(scores.keys()):
            if old_key[1] == lowered:
                existing = old_key
                break
        if existing is not None and existing != key:
            if kind_rank.get(key[0], 0) > kind_rank.get(existing[0], 0):
                scores[key] += scores.pop(existing)
                reasons[key] = reasons.pop(existing, '')
                reason_priority[key] = reason_priority.pop(existing, -1)
                display_terms.pop(existing, None)
            else:
                key = existing
        display_terms.setdefault(key, term)
        scores[key] += float(weight)
        old_priority = reason_priority.get(key, -1)
        if priority > old_priority:
            reason_priority[key] = priority
            reasons[key] = reason

    # 云端收藏表示账号长期兴趣，优先于仅保存在单台设备上的本地收藏。
    # 同一本子同时存在于两端时只计云端一次，避免重复放大。
    cloud_favorites = list(cloud_favorites or [])
    cloud_favorite_ids = {
        str(entry.get('id') or '').strip()
        for entry in cloud_favorites
        if isinstance(entry, dict) and str(entry.get('id') or '').strip()
    }
    for entry in cloud_favorites:
        if not isinstance(entry, dict):
            continue
        for tag in entry.get('tags') or []:
            _add('tag', tag, 6.2,
                 '因为你的云收藏「{}」'.format(_term(tag)), 63)
        for author in entry.get('authors') or []:
            _add('author', author, 4.1,
                 '因为你的云收藏有 作者「{}」'.format(_term(author)), 62)
        title = _search_title(entry.get('title'))
        if title:
            _add('site', title, 1.6,
                 '因为你的云收藏「{}」'.format(title), 56)

    # 收藏是最稳定的长期兴趣；标签权重高于作者，标题只作温和补充。
    for entry in favorites or []:
        if not isinstance(entry, dict):
            continue
        if str(entry.get('id') or '').strip() in cloud_favorite_ids:
            continue
        for tag in entry.get('tags') or []:
            _add('tag', tag, 6.0,
                 '因为你收藏了「{}」'.format(_term(tag)), 60)
        for author in entry.get('authors') or []:
            _add('author', author, 4.0,
                 '因为你收藏了 作者「{}」'.format(_term(author)), 59)
        title = _search_title(entry.get('title'))
        if title:
            _add('site', title, 1.6,
                 '因为你收藏了「{}」'.format(title), 55)

    # 显式「感兴趣」是即时反馈。作者字段可能被上传别名污染，这里只取标题/标签。
    for entry in liked_entries or []:
        if not isinstance(entry, dict):
            continue
        for tag in entry.get('tags') or []:
            _add('tag', tag, 7.0,
                 '因为你标记了感兴趣「{}」'.format(_term(tag)), 58)
        title = _search_title(entry.get('title'))
        if title:
            _add('site', title, 1.8,
                 '因为你标记了感兴趣「{}」'.format(title), 54)

    # 云端观看历史跨设备可用，作为比本机历史更稳定的近期兴趣。
    cloud_history = list(cloud_history or [])
    cloud_history_ids = {
        str(entry.get('id') or '').strip()
        for entry in cloud_history
        if isinstance(entry, dict) and str(entry.get('id') or '').strip()
    }
    for index, entry in enumerate(cloud_history[:40]):
        if not isinstance(entry, dict):
            continue
        decay = max(0.45, 1.0 - index * 0.025)
        for tag in entry.get('tags') or []:
            tag = _term(tag)
            _add('tag', tag, 3.8 * decay,
                 '因为你的云端观看记录「{}」'.format(tag), 45)
        for author in entry.get('authors') or []:
            author = _term(author)
            _add('author', author, 2.7 * decay,
                 '因为你的云端观看记录有 作者「{}」'.format(author), 44)
        title = _search_title(entry.get('title'))
        if title:
            _add('site', title, 0.7 * decay,
                 '因为你在云端看过「{}」'.format(title), 40)

    # 追更代表持续关注的系列；只按标签/作者找相似作品，精确 ID 会被推荐流排除。
    for entry in cloud_tracking or []:
        if not isinstance(entry, dict):
            continue
        for tag in entry.get('tags') or []:
            tag = _term(tag)
            _add('tag', tag, 3.2,
                 '因为你在云端追更「{}」'.format(tag), 48)
        for author in entry.get('authors') or []:
            author = _term(author)
            _add('author', author, 2.1,
                 '因为你在云端追更 作者「{}」'.format(author), 47)
        title = _search_title(entry.get('title'))
        if title:
            _add('site', title, 0.6,
                 '因为你在云端追更「{}」'.format(title), 39)

    # 最近打开的详情/阅读记录最贴近当前心情，越新权重越高。
    history_entries = list(history_entries or [])
    for index, entry in enumerate(history_entries[:40]):
        if not isinstance(entry, dict):
            continue
        if str(entry.get('id') or '').strip() in cloud_history_ids:
            continue
        decay = max(0.4, 1.0 - index * 0.025)
        for tag in entry.get('tags') or []:
            tag = _term(tag)
            _add('tag', tag, 3.4 * decay,
                 '最近常看「{}」'.format(tag), 42)
        for author in entry.get('authors') or []:
            author = _term(author)
            _add('author', author, 2.5 * decay,
                 '最近常看 作者「{}」'.format(author), 41)
        title = _search_title(entry.get('title'))
        if title:
            _add('site', title, 0.7 * decay,
                 '最近看过「{}」'.format(title), 38)

    # 进度只有在真正读起来后才有意义；读完或过半比刚开始更强。
    for entry in progress_entries or []:
        if not isinstance(entry, dict):
            continue
        try:
            ratio = float(entry.get('ratio') or 0.0)
        except Exception:
            ratio = progress_ratio(entry)
        if ratio < 0.45:
            continue
        weight = 2.8 if ratio >= 0.9 else 1.8
        label = '因为你看完了「{}」' if ratio >= 0.9 else '最近读到「{}」'
        for tag in entry.get('tags') or []:
            tag = _term(tag)
            _add('tag', tag, weight, label.format(tag), 36)
        for author in entry.get('authors') or []:
            author = _term(author)
            _add('author', author, weight * 0.75,
                 label.format(author), 35)

    # 最近搜索是短期意图，低权重补充；不会压过收藏与明确反馈。
    for index, raw in enumerate(searches or []):
        term = _term(raw)
        if not term:
            continue
        weight = max(0.5, 1.4 - index * 0.08)
        _add('site', term[:60], weight,
             '因为你最近搜索了「{}」'.format(term[:30]), 20)

    ordered = sorted(
        scores.items(),
        key=lambda pair: (
            -pair[1],
            -reason_priority.get(pair[0], 0),
            pair[0][0] != 'tag',
            pair[0][1],
        ),
    )
    out = []
    for (kind, key), score in ordered[:max(1, int(max_terms or 8))]:
        display = display_terms.get((kind, key), key)
        out.append({
            'type': kind,
            'term': display,
            'reason': reasons.get((kind, key), ''),
            'score': round(float(score), 4),
        })
    return out


def dedupe_sections(sections, limit=None):
    """跨板块去重：同一 ID 或同一标题只保留第一次出现。"""
    seen_ids = set()
    seen_titles = set()
    out = []
    for sec in sections or []:
        items = []
        for entry in sec.get('items') or []:
            aid = str(entry.get('id') or '').strip()
            key = title_key(entry.get('title'))
            if not aid or aid in seen_ids:
                continue
            if key and key in seen_titles:
                continue
            seen_ids.add(aid)
            if key:
                seen_titles.add(key)
            items.append(entry)
            if limit and len(items) >= limit:
                break
        new_sec = dict(sec)
        new_sec['items'] = items
        out.append(new_sec)
    return out
