# -*- coding: utf-8 -*-
"""
jm_ai_search —— 「AI 搜本子」的本地语义检索引擎。

用户输入的是自然语言类型描述（例如「我想看某种类型的本子」），
而不是精确标签。本模块把它拆成：

    原始描述 → 清洗填充词 → 命中兴趣词库 → 生成多个搜索查询
             → 分别检索（站内 / 标签）→ 去重 → 相关性排序

特点
----
* 完全离线、无第三方依赖：不需要 API Key，也不会把用户输入发到外部服务。
* 多查询合并：站内搜索 + 标签搜索同时进行，结果按标题/标签命中度排序。
* 兼容 jmcomic 的多种 page 对象（iter_id_title_tag / iter_id_title / 可迭代）。
* 桌面端和 Android 端共用：JmService.ai_search_entries 与 GUI 都调用同一实现。
"""

import re

__all__ = ['ai_search', 'plan_queries', 'describe_plan', 'collect_entries']

# ----------------------------------------------------------------------
# 兴趣词库：canonical（用于标签搜索） + 常见同义/相关说法
# ----------------------------------------------------------------------
_TERM_GROUPS = (
    ('巨乳', ('巨乳', '爆乳', '大胸', '大奶', '丰满', '乳牛', '巨根')),
    ('贫乳', ('贫乳', '平胸', '微乳', '飞机场', '小胸')),
    ('人妻', ('人妻', '已婚', '太太', '少妇', '人妻感')),
    ('熟女', ('熟女', '年上', '御姐', '大姐姐', '成熟女性')),
    ('萝莉', ('萝莉', 'loli', '幼女', '小女孩', '萝莉塔')),
    ('正太', ('正太', 'shota', '小男孩')),
    ('百合', ('百合', 'yuri', '女同', '女生恋', '女子恋爱')),
    ('耽美', ('耽美', 'bl', '男同', '腐向', '蔷薇')),
    ('NTR', ('ntr', '寝取', '牛头人', '出轨', '背叛', '戴绿帽')),
    ('纯爱', ('纯爱', '恋爱', '甜蜜', '治愈', '爱情', '甜文')),
    ('调教', ('调教', '奴隶', '支配', '服从', 'sm', '训练')),
    ('触手', ('触手', 'tentacle', '触手play')),
    ('兽耳', ('兽耳', '猫耳', '犬耳', 'kemonomimi', '兽娘')),
    ('女仆', ('女仆', '女佣', 'maid', '女仆装')),
    ('护士', ('护士', 'nurse', '护理')),
    ('教师', ('教师', '老师', '师生', 'sensei', '家教')),
    ('OL', ('ol', '职场', '办公室', '白领', '上司')),
    ('泳装', ('泳装', '比基尼', '泳衣', 'swimsuit', '死库水')),
    ('丝袜', ('丝袜', '黑丝', '连裤袜', '裤袜', '长筒袜')),
    ('制服', ('制服', '校服', 'jk', '水手服', '职业装')),
    ('校园', ('校园', '学园', '学校', '学生', '青春')),
    ('孕妇', ('孕妇', '怀孕', '妊娠', '孕肚')),
    ('催眠', ('催眠', 'hypnosis', '洗脑')),
    ('时间停止', ('时间停止', '时停', '时间暂停')),
    ('露出', ('露出', '野外', '公共场合', '羞耻')),
    ('群交', ('群交', '多人', '轮奸', '乱交')),
    ('中出', ('中出', '内射', '无套', '体内')),
    ('全彩', ('全彩', '彩色', 'color', '上色')),
    ('无修正', ('无修正', '无码', 'uncensored', '步兵')),
    ('长篇', ('长篇', '连载', '长编', '长篇连载')),
    ('短篇', ('短篇', '单话', '短编', '一话完')),
    ('同人', ('同人', 'doujin', '二次创作')),
    ('Cosplay', ('cosplay', 'cos', '角色扮演', 'coser')),
    ('3D', ('3d', '三维', '渲染')),
    ('韩漫', ('韩漫', '韩国漫画', '条漫')),
    ('美漫', ('美漫', '欧美漫画', '欧美')),
    ('扶她', ('扶她', 'futanari', '双性')),
    ('伪娘', ('伪娘', '男娘', 'trap', '女装少年')),
    ('黑皮', ('黑皮', '日烧', '晒黑', '小麦色')),
    ('眼镜', ('眼镜', '眼镜娘', '镜娘')),
    ('双子', ('双子', '双胞胎', '姐妹花')),
    ('姐妹', ('姐妹', '姊妹', '姐姐妹妹')),
    ('母女', ('母女', '母亲和女儿')),
    ('家庭', ('家庭', '家人', '家族', '近亲')),
    ('温泉', ('温泉', '澡堂', '浴场', '泡汤')),
    ('偶像', ('偶像', '明星', 'idol', '演艺圈')),
    ('魔法少女', ('魔法少女', '魔法', '变身')),
    ('异世界', ('异世界', '转生', '穿越', '奇幻')),
    ('恐怖', ('恐怖', '惊悚', '猎奇')),
    ('搞笑', ('搞笑', '喜剧', '幽默')),
    ('悬疑', ('悬疑', '推理', '侦探')),
)

# 语义冲突：用户明确要「纯爱」时，NTR / 寝取 / 牛头人 是反义标签。
# 站内搜索支持「关键词 -排除词」语法（jmcomic 文档：全彩 -人妻），
# 直接在查询层排除，比事后猜标签更快、更准。
_CONFLICT_GROUPS = {
    '纯爱': ('NTR',),
}
# 冲突组在查询里的实际用词（英文缩写 + 最常见中文说法）；
# 同一组词既拼进站内查询的 `-词`，也用于标题/标签的二次过滤。
_CONFLICT_QUERY_TERMS = {
    'NTR': ('NTR', '寝取', '牛头人'),
}

# 搜索结果的标题可能命中，但标签才是内容的真实分类。对排名靠前的
# 少量候选补查一次详情，拿到 tags 后再校验/过滤（参考 jmcomic-ai 的
# --tags 过滤与 --enrich 思路）。上限 5 条，避免 AI 搜本子等太久。
_ENRICH_LIMIT = 5

# 自然语言里的填充词：只删除多字短语，避免误伤「日本」「本人」等词
_FILLER_RE = re.compile(
    r'(我想看|想看的|想看|有没有|有无|帮我找|帮我|求推荐|推荐|来点|一点|一些|'
    r'那种|这类|那类|类型的|类型|题材|主题|本子|漫画|作品|类似|相关|好看|'
    r'最好|画风|剧情|内容|请|找找|搜一下|搜索|看看|介绍)'
)
_SPLIT_RE = re.compile(r'[\s,，、;；/|·\-—+]+')
_TAG_TEXT_ATTRS = ('text', 'name', 'title', 'value', 'tag', 'label')


try:                                                      # 桌面 / Android 都自带
    from zhconv import convert as _zh_convert
except Exception:                                         # 未安装时退化为原文
    _zh_convert = None


def _norm_text(text):
    """繁简归一 + 小写，避免「純愛」匹配不到「纯爱」。"""
    text = str(text or '')
    if _zh_convert is not None:
        try:
            text = _zh_convert(text, 'zh-cn')
        except Exception:
            pass
    return text.lower()


def _tag_text(item):
    """把 jmcomic 的标签实体/字符串统一成文本。"""
    if item is None or callable(item):
        return ''
    if isinstance(item, str):
        return item.strip()
    for attr in _TAG_TEXT_ATTRS:
        value = getattr(item, attr, None)
        if isinstance(value, str) and value:
            return value.strip()
    text = str(item)
    if '(' in text and text.endswith(')'):
        inner = text[text.index('(') + 1:-1]
        if '=' in inner:
            inner = inner.split('=', 1)[1]
        return inner.strip().strip('\'"')
    return text


def _clean_query(text):
    text = str(text or '').strip()
    if not text:
        return ''
    # 保留 + 标签语法：用户明确写了 +MANA 时不要拆词
    if '+' in text:
        return text
    text = _FILLER_RE.sub(' ', text)
    text = re.sub(r'[。！？!?~～…]+', ' ', text)
    text = re.sub(r'\s+', ' ', text)
    return text.strip()


def _tokenize(text):
    if '+' in text:
        return [t for t in text.split() if t]
    tokens = []
    for part in _SPLIT_RE.split(text or ''):
        part = part.strip()
        if not part:
            continue
        if len(part) == 1 and part in '的了啊吧呢吗':
            continue
        tokens.append(part)
    return tokens


def _match_groups(text):
    """从文本中扫描命中的兴趣词，返回 [(canonical, matched_term), ...]。"""
    haystack = _norm_text(text)
    hits = []
    seen = set()
    for canonical, variants in _TERM_GROUPS:
        matched = None
        for term in variants:
            if _norm_text(term) in haystack:
                matched = term
                break
        if matched is not None and canonical not in seen:
            seen.add(canonical)
            hits.append((canonical, matched))
    return hits


def plan_queries(query, max_tag_queries=4):
    """把自然语言描述转成检索计划。

    返回 dict：
        original  原始输入
        cleaned   去掉填充词后的主查询
        tokens    分词结果
        interests 命中的兴趣词 canonical 列表
        queries   [{'stype': 'site'|'tag', 'term': str, 'weight': float,
                    'reason': str}, ...]

    查询生成策略（解决两个实测问题）：
      * 两个关键词连写（如「纯爱NTR」）时，主站内查询只把它当成一个字符串，
        可能只命中其中一个词。这里为每个识别出的兴趣词额外补站内查询，
        保证两个关键词各自都有结果。
      * 结果偏少时，除了标签查询外，再补「兴趣词 canonical / 用户原词」的
        站内查询；标签与站内是两套索引，合并后召回明显更高。
    """
    original = str(query or '').strip()
    cleaned = _clean_query(original)
    tokens = _tokenize(cleaned)
    hits = [] if '+' in original else _match_groups(original)
    interests = [h[0] for h in hits]

    # 只排除用户没有主动要求的冲突标签：
    #   搜「纯爱」        → 追加 -NTR -寝取 -牛头人
    #   搜「纯爱NTR」     → NTR 本身就是兴趣词，不排除
    exclude = []
    for canonical in interests:
        for conflict in _CONFLICT_GROUPS.get(canonical, ()):
            if conflict not in interests and conflict not in exclude:
                exclude.append(conflict)
    # 站内查询与事后过滤使用同一组核心排除词，避免把「背叛 / 出轨」
    # 这类可能出现在纯爱剧情里的词也误杀。
    exclude_variants = []
    for canonical in exclude:
        for term in _CONFLICT_QUERY_TERMS.get(canonical, (canonical,)):
            if term.lower() in cleaned.lower():
                continue
            if term not in exclude_variants:
                exclude_variants.append(term)
    exclude_query_terms = list(exclude_variants)

    queries = []
    seen = set()

    def _site_term(term):
        """给站内查询追加排除词；已经写过的排除词不重复追加。"""
        term = str(term or '').strip()
        if not term or not exclude_query_terms:
            return term
        low = term.lower()
        extra = [v for v in exclude_query_terms
                 if ('-' + v.lower()) not in low
                 and not re.search(r'(^|\s)' + re.escape(v.lower()) + r'($|\s)',
                                   low)]
        if not extra:
            return term
        return term + ' ' + ' '.join('-' + v for v in extra)

    def _add(stype, term, weight, reason):
        term = str(term or '').strip()
        if not term:
            return
        if stype == 'site':
            term = _site_term(term)
        key = (stype, term.lower())
        if key in seen:
            return
        seen.add(key)
        queries.append({
            'stype': stype,
            'term': term,
            'weight': float(weight),
            'reason': reason,
        })

    if cleaned:
        # 主查询永远保留：用户原话（清洗后）通常最能命中标题/简介
        _add('site', cleaned, 3.0, '语义主查询')

    # 兴趣词 → 标签查询 + 站内补充查询
    for canonical, matched in hits[:max_tag_queries]:
        _add('tag', canonical, 2.2,
             '兴趣词标签：{}'.format(
                 canonical if matched == canonical else
                 '{}（{}）'.format(canonical, matched)))
        # 用户原词与 canonical 不同（「牛头人」→ NTR）时，原词往往能命中标题
        if matched and matched.lower() != canonical.lower() \
                and matched != cleaned:
            _add('site', matched, 1.8, '兴趣词原词：{}'.format(matched))
        # canonical 本身也补一个站内查询；与主查询相同的会被去重
        if canonical.lower() != cleaned.lower():
            _add('site', canonical, 1.6, '兴趣词检索：{}'.format(canonical))

    # 分词补充：
    #   * 没命中词库时，按空格/标点拆出的词逐个站内搜索（多关键词不再只搜整串）
    #   * 命中词库时，也补充与整串不同的分词，提升召回（最多 2 个）
    token_budget = 3 if not hits else 2
    for token in tokens:
        if len([q for q in queries if q.get('reason') == '拆词补充']) >= token_budget:
            break
        if token and token != cleaned:
            _add('site', token, 1.2, '拆词补充')

    return {
        'original': original,
        'cleaned': cleaned,
        'tokens': tokens,
        'interests': interests,
        'hits': hits,
        # 语义上被主动排除的冲突标签（如搜纯爱时排除 NTR）
        'exclude': exclude,
        'exclude_variants': exclude_variants,
        # 请求数量受控：移动端也能在可接受时间内完成
        'queries': queries[:6],
    }


def describe_plan(plan):
    """生成给界面显示的一行说明。"""
    plan = plan or {}
    parts = []
    for item in plan.get('queries') or []:
        label = '标签' if item.get('stype') == 'tag' else '关键词'
        parts.append('{}:{}'.format(label, item.get('term')))
    if not parts:
        return ''
    return 'AI 联想 → ' + ' / '.join(parts)


def _entry_from_item(item):
    tags = []
    if isinstance(item, dict):
        aid = item.get('album_id') or item.get('id') or ''
        title = item.get('title') or item.get('name') or ''
        tags = item.get('tags') or []
    elif isinstance(item, (tuple, list)):
        if not item:
            return None
        aid = item[0]
        title = item[1] if len(item) > 1 else ''
        tags = item[2] if len(item) > 2 else []
    elif isinstance(item, (str, int)):
        aid, title = str(item).strip(), ''
    else:
        aid = getattr(item, 'album_id', None) or getattr(item, 'id', None)
        title = getattr(item, 'title', None) or getattr(item, 'name', None)
        tags = getattr(item, 'tags', None) or []
    if not isinstance(tags, (list, tuple)):
        tags = [tags]
    cid = str(aid).strip() if aid is not None else ''
    if not cid:
        return None
    return {
        'id': cid,
        'title': str(title or ''),
        'tags': [t for t in (_tag_text(x) for x in tags) if t],
    }


def collect_entries(page_obj):
    """从 jmcomic page 对象提取 [{'id','title','tags'}]。"""
    items = []
    for method in ('iter_id_title_tag', 'iter_id_title'):
        fn = getattr(page_obj, method, None)
        if not callable(fn):
            continue
        try:
            for item in fn():
                entry = _entry_from_item(item)
                if entry:
                    items.append(entry)
        except Exception:
            items = []
            continue
        if items:
            return items
    try:
        for item in page_obj:
            entry = _entry_from_item(item)
            if entry:
                items.append(entry)
    except Exception:
        pass
    return items


def _run_query(client, spec, page):
    stype = spec.get('stype')
    term = spec.get('term') or ''
    if stype == 'tag':
        fn = getattr(client, 'search_tag', None)
        if not callable(fn):
            return [], None, None
        page_obj = fn(term, page=page)
    else:
        fn = getattr(client, 'search_site', None)
        if not callable(fn):
            return [], None, None
        page_obj = fn(search_query=term, page=page)
    total = getattr(page_obj, 'total', None)
    page_count = getattr(page_obj, 'page_count', None)
    return collect_entries(page_obj), total, page_count


def _interest_variants(interests):
    """把兴趣词展开成 canonical + 同义说法，供标签校验使用。"""
    wanted = set(interests or [])
    out = []
    for canonical, variants in _TERM_GROUPS:
        if canonical not in wanted:
            continue
        out.append(canonical)
        out.extend(variants)
    return [_norm_text(v).strip() for v in out if str(v).strip()]


def _album_tags(client, album_id):
    """用客户端补查本子详情，返回标签文本列表；不支持/失败返回 None。"""
    fn = None
    for name in ('get_album_detail', 'album_detail', 'get_album',
                 'query_album', 'get_album_detail_by_id'):
        candidate = getattr(client, name, None)
        if callable(candidate):
            fn = candidate
            break
    if fn is None:
        return None
    try:
        album = fn(str(album_id))
    except TypeError:
        return None
    except Exception:
        return None
    if album is None:
        return None
    if isinstance(album, dict):
        tags = album.get('tags') or album.get('tag_list')
    else:
        tags = getattr(album, 'tags', None)
        if tags is None:
            tags = getattr(album, 'tag_list', None)
        if callable(tags):
            try:
                tags = tags()
            except Exception:
                tags = None
    if not tags:
        return []
    if not isinstance(tags, (list, tuple)):
        tags = [tags]
    return [t for t in (_tag_text(x) for x in tags) if t]


def _enrich_top_candidates(client, ranked, plan, interests, exclude_variants):
    """给排名靠前的候选补查标签，并按兴趣/冲突标签加权或剔除。"""
    variants = _interest_variants(interests)
    conflicts = [_norm_text(v).strip()
                 for v in (exclude_variants or []) if str(v).strip()]
    if not variants and not conflicts:
        return False
    fetched = 0
    changed = False
    for item in ranked[:16]:
        if fetched >= _ENRICH_LIMIT:
            break
        tags = item.get('tags') or []
        tag_sourced = 'tag' in (item.get('_stypes') or [])
        # 标签搜索已经确认过兴趣标签，不必再为它发详情请求；
        # 只有「站内标题命中、又没有标签」的候选才需要补查。
        if not tags and not tag_sourced:
            new_tags = _album_tags(client, item.get('id'))
            if new_tags is None:
                continue
            fetched += 1
            tags = new_tags
            item['tags'] = tags
            changed = True
        tag_text = _norm_text(' '.join(str(t) for t in tags))
        title_text = _norm_text(item.get('title'))
        if conflicts and any(v in tag_text or v in title_text
                             for v in conflicts):
            item['_excluded'] = True
            continue
        if variants:
            if tag_sourced or any(v in tag_text for v in variants):
                item['_score'] += 0.8
                item['_tag_verified'] = True
            else:
                # 只是标题命中、标签不支持这个兴趣：保留但降到后面
                item['_score'] -= 0.4
    plan['enriched_count'] = fetched
    return changed


def ai_search(client, query, page=1, max_tag_queries=4):
    """执行 AI 语义搜索，返回 (entries, total, page_count, plan)。

    entries 已按相关性排序并去重；执行中单个查询失败不会中断整体。
    """
    page = max(1, int(page or 1))
    plan = plan_queries(query, max_tag_queries=max_tag_queries)
    merged = {}
    order = 0
    total = 0
    page_count = 0
    errors = []

    for spec in plan.get('queries') or []:
        try:
            entries, q_total, q_pages = _run_query(client, spec, page)
        except Exception as exc:
            errors.append('{}: {}'.format(spec.get('term'), exc))
            continue
        try:
            total = max(total, int(q_total or 0))
        except Exception:
            pass
        try:
            page_count = max(page_count, int(q_pages or 0))
        except Exception:
            pass
        weight = float(spec.get('weight') or 1.0)
        for rank, entry in enumerate(entries):
            aid = entry['id']
            item = merged.get(aid)
            if item is None:
                item = dict(entry)
                item['_score'] = 0.0
                item['_order'] = order
                item['_queries'] = []
                item['_stypes'] = []
                order += 1
                merged[aid] = item
            # Reciprocal Rank Fusion：每个查询各自的第一名都会有可观分数，
            # 不会被权重更高的主查询的前 80 条完全淹没。
            # 这正是「两个关键词连写时只看到其中一个词的本子」的修复点：
            # 「纯爱」与「NTR」两个查询的头部结果都能进前列。
            item['_score'] += weight * (1.0 / (rank + 8.0))
            item['_queries'].append(spec.get('term'))
            if spec.get('stype') not in item['_stypes']:
                item['_stypes'].append(spec.get('stype'))
            if not item.get('tags') and entry.get('tags'):
                item['tags'] = entry['tags']

    # 冲突标签二次过滤：站内查询已经用 `-NTR` 排除了大部分，
    # 这里再按标题/标签兜底（例如标题里同时写「纯爱NTR」的作品）。
    exclude_variants = [_norm_text(v).strip()
                        for v in (plan.get('exclude_variants') or []) if str(v).strip()]
    excluded_count = 0
    if exclude_variants:
        for aid, item in list(merged.items()):
            haystack = _norm_text(' '.join([
                str(item.get('title') or ''),
                ' '.join(item.get('tags') or []),
            ]))
            if any(v in haystack for v in exclude_variants):
                del merged[aid]
                excluded_count += 1
    plan['excluded_count'] = excluded_count

    # 兴趣词 / 分词在标题、标签中的命中加成
    keywords = []
    for term in list(plan.get('interests') or []) + list(plan.get('tokens') or []):
        term = _norm_text(term).strip()
        if term and term not in keywords:
            keywords.append(term)

    for item in merged.values():
        title = _norm_text(item.get('title'))
        tag_text = _norm_text(' '.join(item.get('tags') or []))
        for term in keywords:
            if term and term in title:
                item['_score'] += 0.5
            if term and term in tag_text:
                item['_score'] += 0.35
        # 多查询同时命中的条目略微加权，减少偶然匹配
        item['_score'] += 0.02 * max(0, len(item.get('_queries') or []) - 1)

    ranked = sorted(merged.values(),
                    key=lambda e: (-e.get('_score', 0.0), e.get('_order', 0)))

    # 标题命中 ≠ 标签匹配：对靠前的少量候选补查详情标签，
    # 命中兴趣标签的加权，命中冲突标签的直接剔除。
    if ranked and (plan.get('interests') or exclude_variants):
        try:
            _enrich_top_candidates(
                client, ranked, plan,
                plan.get('interests') or [], exclude_variants)
        except Exception:
            plan['enriched_count'] = 0
        dropped = [e for e in ranked if e.get('_excluded')]
        if dropped:
            plan['excluded_count'] = plan.get('excluded_count', 0) + len(dropped)
            ranked = [e for e in ranked if not e.get('_excluded')]
            ranked.sort(key=lambda e: (-e.get('_score', 0.0),
                                       e.get('_order', 0)))

    plan['keywords'] = keywords
    plan['errors'] = errors
    return ranked, total, page_count, plan
