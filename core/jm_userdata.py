# -*- coding: utf-8 -*-
"""
jm_userdata —— 收藏与阅读进度的本地持久化内核。

功能
----
* 收藏：记录本子 ID、标题、作者、标签、封面与收藏时间；支持增删查与切换。
* 阅读进度：按阅读场景（local / online）记录页码、总页数、章节、显示模式，
  重新打开时可直接恢复到上次位置。
* 桌面版与 Android 版共用本模块；数据保存在单个 JSON 文件中，由调用方传入路径。

设计要点
--------
* 原子写入：先写临时文件再 os.replace，进程中断不会留下半个 JSON。
* 多线程安全：下载线程 / 封面线程 / UI 线程可能同时读写，按 store_path 加锁。
* 容错：文件损坏或字段缺失时自动退化为空结构，不影响启动。
* 不依赖 jmcomic、tkinter 或 Android 运行时。
"""

import json
import os
import threading
import time

__all__ = ['JmUserData', 'progress_key']

_LOCKS = {}
_LOCKS_GUARD = threading.Lock()

# 允许写入进度的场景前缀；未知前缀按原样保存，便于以后扩展
PROGRESS_PREFIXES = ('local:', 'online:')


def _lock_for(path):
    key = os.path.abspath(path)
    with _LOCKS_GUARD:
        lock = _LOCKS.get(key)
        if lock is None:
            lock = _LOCKS[key] = threading.RLock()
        return lock


def progress_key(scope, album_id):
    """生成阅读进度键：scope ∈ {local, online}。"""
    scope = str(scope or 'local').strip().lower()
    if scope not in ('local', 'online'):
        scope = 'local'
    return '{}:{}'.format(scope, str(album_id or '').strip())


class JmUserData(object):
    """收藏 + 阅读进度数据。"""

    VERSION = 3
    HISTORY_LIMIT = 300

    def __init__(self, store_path):
        self.store_path = os.path.abspath(store_path)
        self._lock = _lock_for(self.store_path)

    # ------------------------------------------------------------------
    # 存储
    # ------------------------------------------------------------------
    @staticmethod
    def _empty():
        return {'version': JmUserData.VERSION, 'favorites': {}, 'progress': {},
                'interests': {}, 'searches': [], 'history': {}}

    def _read(self):
        try:
            with open(self.store_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if not isinstance(data, dict):
                return self._empty()
            if not isinstance(data.get('favorites'), dict):
                data['favorites'] = {}
            if not isinstance(data.get('progress'), dict):
                data['progress'] = {}
            if not isinstance(data.get('interests'), dict):
                data['interests'] = {}
            if not isinstance(data.get('searches'), list):
                data['searches'] = []
            if not isinstance(data.get('history'), dict):
                data['history'] = {}
            return data
        except Exception:
            return self._empty()

    def _write(self, data):
        parent = os.path.dirname(self.store_path)
        if parent and not os.path.isdir(parent):
            os.makedirs(parent, exist_ok=True)
        tmp = '{}.{}.tmp'.format(self.store_path, os.getpid())
        try:
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.store_path)
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except Exception:
                    pass

    # ------------------------------------------------------------------
    # 收藏
    # ------------------------------------------------------------------
    @staticmethod
    def _clean_authors(value):
        if value is None:
            return []
        if isinstance(value, str):
            value = [value]
        if not isinstance(value, (list, tuple)):
            return []
        out, seen = [], set()
        for item in value:
            text = str(item or '').strip()
            if text and text not in seen:
                seen.add(text)
                out.append(text)
        return out

    @staticmethod
    def _clean_tags(value):
        return JmUserData._clean_authors(value)

    def favorites(self):
        """返回收藏条目列表（按收藏时间倒序）。"""
        with self._lock:
            data = self._read()
            items = []
            for entry in (data.get('favorites') or {}).values():
                if not isinstance(entry, dict):
                    continue
                item = dict(entry)
                item['id'] = str(item.get('id') or '')
                item['authors'] = self._clean_authors(item.get('authors'))
                item['tags'] = self._clean_tags(item.get('tags'))
                try:
                    item['added_at'] = float(item.get('added_at') or 0)
                except Exception:
                    item['added_at'] = 0.0
                item['date_text'] = self._format_time(item['added_at'])
                items.append(item)
            items.sort(key=lambda e: e.get('added_at') or 0, reverse=True)
            return items

    def is_favorite(self, album_id):
        aid = str(album_id or '').strip()
        if not aid:
            return False
        with self._lock:
            return aid in (self._read().get('favorites') or {})

    def get_favorite(self, album_id):
        aid = str(album_id or '').strip()
        if not aid:
            return None
        with self._lock:
            entry = (self._read().get('favorites') or {}).get(aid)
            return dict(entry) if isinstance(entry, dict) else None

    def _apply_favorite(self, data, aid, title='', authors=None,
                        tags=None, cover=''):
        """在调用方已持有锁的 data 上写入收藏，返回新条目。"""
        now = time.time()
        favorites = data.setdefault('favorites', {})
        old = favorites.get(aid) if isinstance(favorites.get(aid), dict) else {}
        entry = dict(old)
        entry['id'] = aid
        entry['title'] = str(title or old.get('title') or '').strip() or ('JM' + aid)
        new_authors = self._clean_authors(authors)
        if new_authors:
            entry['authors'] = new_authors
        else:
            entry['authors'] = self._clean_authors(old.get('authors'))
        new_tags = self._clean_tags(tags)
        if new_tags:
            entry['tags'] = new_tags
        else:
            entry['tags'] = self._clean_tags(old.get('tags'))
        entry['cover'] = str(cover or old.get('cover') or '')
        entry['added_at'] = float(old.get('added_at') or now)
        entry['updated_at'] = now
        favorites[aid] = entry
        data['version'] = self.VERSION
        return entry

    def add_favorite(self, album_id, title='', authors=None, tags=None,
                     cover=''):
        """新增/更新收藏。已存在时保留原 added_at，只更新非空元数据。"""
        aid = str(album_id or '').strip()
        if not aid:
            return None
        with self._lock:
            data = self._read()
            entry = self._apply_favorite(
                data, aid, title=title, authors=authors, tags=tags, cover=cover)
            self._write(data)
            return dict(entry)

    def remove_favorite(self, album_id):
        aid = str(album_id or '').strip()
        if not aid:
            return False
        with self._lock:
            data = self._read()
            favorites = data.setdefault('favorites', {})
            if aid not in favorites:
                return False
            favorites.pop(aid, None)
            data['version'] = self.VERSION
            self._write(data)
            return True

    def toggle_favorite(self, album_id, title='', authors=None, tags=None,
                        cover=''):
        """切换收藏状态，返回切换后是否已收藏。"""
        aid = str(album_id or '').strip()
        if not aid:
            return False
        with self._lock:
            data = self._read()
            favorites = data.setdefault('favorites', {})
            if aid in favorites:
                favorites.pop(aid, None)
                data['version'] = self.VERSION
                self._write(data)
                return False
            self._apply_favorite(
                data, aid, title=title, authors=authors, tags=tags, cover=cover)
            self._write(data)
            return True

    # ------------------------------------------------------------------
    # 感兴趣 / 不感兴趣（推荐信号）
    # ------------------------------------------------------------------
    @staticmethod
    def _clean_interest_state(state):
        state = str(state or '').strip().lower()
        if state in ('like', 'liked', 'interest', 'yes', '1', 'true'):
            return 'like'
        if state in ('dislike', 'disliked', 'no', '-1'):
            return 'dislike'
        return ''

    def set_interest(self, album_id, state, title='', tags=None,
                     authors=None, reasons=None, avoid_tags=None):
        """记录对某本子的兴趣：like / dislike / 空（清除）。返回最终状态。"""
        aid = str(album_id or '').strip()
        if not aid:
            return ''
        state = self._clean_interest_state(state)
        with self._lock:
            data = self._read()
            interests = data.setdefault('interests', {})
            if not state:
                interests.pop(aid, None)
            else:
                old = interests.get(aid)
                old = old if isinstance(old, dict) else {}
                entry = {
                    'id': aid,
                    'state': state,
                    'title': str(title or old.get('title') or '').strip(),
                    'tags': self._clean_tags(tags) or self._clean_tags(
                        old.get('tags')),
                    'authors': self._clean_authors(authors) or \
                        self._clean_authors(old.get('authors')),
                    'reasons': self._clean_tags(reasons) if reasons is not None
                    else self._clean_tags(old.get('reasons')),
                    'avoid_tags': self._clean_tags(avoid_tags)
                    if avoid_tags is not None
                    else self._clean_tags(old.get('avoid_tags')),
                    'updated_at': time.time(),
                }
                interests[aid] = entry
            data['version'] = self.VERSION
            self._write(data)
            return state

    def get_interest(self, album_id):
        aid = str(album_id or '').strip()
        if not aid:
            return ''
        with self._lock:
            entry = (self._read().get('interests') or {}).get(aid)
            if not isinstance(entry, dict):
                return ''
            return self._clean_interest_state(entry.get('state'))

    def interests(self, state=None):
        """返回兴趣条目列表（按更新时间倒序）；state 可过滤 like/dislike。"""
        wanted = self._clean_interest_state(state) if state else ''
        with self._lock:
            entries = (self._read().get('interests') or {}).values()
            out = []
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                item = dict(entry)
                item['id'] = str(item.get('id') or '')
                item['state'] = self._clean_interest_state(item.get('state'))
                if not item['state']:
                    continue
                if wanted and item['state'] != wanted:
                    continue
                item['tags'] = self._clean_tags(item.get('tags'))
                item['authors'] = self._clean_authors(item.get('authors'))
                item['reasons'] = self._clean_tags(item.get('reasons'))
                item['avoid_tags'] = self._clean_tags(item.get('avoid_tags'))
                try:
                    item['updated_at'] = float(item.get('updated_at') or 0)
                except Exception:
                    item['updated_at'] = 0.0
                out.append(item)
            out.sort(key=lambda e: e.get('updated_at') or 0, reverse=True)
            return out

    def disliked_ids(self):
        return {e['id'] for e in self.interests('dislike') if e.get('id')}

    def remove_avoid_tag(self, tag):
        """从所有不感兴趣记录中移除一个标签，返回受影响记录数。"""
        wanted = str(tag or '').strip()
        if not wanted:
            return 0
        wanted_key = wanted.lower()
        changed = 0
        with self._lock:
            data = self._read()
            for entry in (data.get('interests') or {}).values():
                if not isinstance(entry, dict):
                    continue
                if self._clean_interest_state(entry.get('state')) != 'dislike':
                    continue
                old_tags = self._clean_tags(entry.get('avoid_tags'))
                new_tags = [value for value in old_tags
                            if value.lower() != wanted_key]
                if new_tags != old_tags:
                    entry['avoid_tags'] = new_tags
                    entry['updated_at'] = time.time()
                    changed += 1
            if changed:
                data['version'] = self.VERSION
                self._write(data)
        return changed

    def clear_avoid_tags(self):
        """清空所有不感兴趣记录里的屏蔽标签，返回受影响记录数。"""
        changed = 0
        with self._lock:
            data = self._read()
            for entry in (data.get('interests') or {}).values():
                if not isinstance(entry, dict):
                    continue
                if self._clean_interest_state(entry.get('state')) != 'dislike':
                    continue
                if self._clean_tags(entry.get('avoid_tags')):
                    entry['avoid_tags'] = []
                    entry['updated_at'] = time.time()
                    changed += 1
            if changed:
                data['version'] = self.VERSION
                self._write(data)
        return changed

    # ------------------------------------------------------------------
    # 搜索历史（热门搜索之外的「最近搜索」）
    # ------------------------------------------------------------------
    def search_history(self, limit=12):
        with self._lock:
            items = self._read().get('searches') or []
            out = []
            for term in items:
                text = str(term or '').strip()
                if text and text not in out:
                    out.append(text)
                if len(out) >= max(1, int(limit or 12)):
                    break
            return out

    def add_search_history(self, term, limit=12):
        """记录搜索词：去重、最新在前、最多保留 limit 条。"""
        term = str(term or '').strip()
        if not term:
            return self.search_history(limit)
        with self._lock:
            data = self._read()
            items = [str(x).strip() for x in (data.get('searches') or [])
                     if str(x or '').strip()]
            items = [x for x in items if x != term]
            items.insert(0, term)
            data['searches'] = items[:max(1, int(limit or 12))]
            data['version'] = self.VERSION
            self._write(data)
            return list(data['searches'])

    def clear_search_history(self):
        with self._lock:
            data = self._read()
            data['searches'] = []
            data['version'] = self.VERSION
            self._write(data)

    # ------------------------------------------------------------------
    # 观看记录（打开详情或开始阅读时写入，不等同于推荐曝光）
    # ------------------------------------------------------------------
    def record_history(self, album_id, title='', authors=None, tags=None,
                       cover='', source=''):
        """按本子 ID 新增或刷新观看记录；空元数据保留旧值。"""
        aid = str(album_id or '').strip()
        if not aid:
            return None
        now = time.time()
        with self._lock:
            data = self._read()
            history = data.setdefault('history', {})
            old = history.get(aid) if isinstance(history.get(aid), dict) else {}
            entry = {
                'id': aid,
                'title': str(title or old.get('title') or '').strip(),
                'authors': self._clean_authors(authors) or
                self._clean_authors(old.get('authors')),
                'tags': self._clean_tags(tags) or
                self._clean_tags(old.get('tags')),
                'cover': str(cover or old.get('cover') or '').strip(),
                'source': str(source or old.get('source') or '').strip(),
                'viewed_at': now,
            }
            history[aid] = entry
            if len(history) > self.HISTORY_LIMIT:
                ordered = sorted(
                    history.items(),
                    key=lambda pair: float(
                        pair[1].get('viewed_at') or 0
                        if isinstance(pair[1], dict) else 0),
                    reverse=True,
                )
                data['history'] = dict(ordered[:self.HISTORY_LIMIT])
                history = data['history']
            data['version'] = self.VERSION
            self._write(data)
            return dict(entry)

    def history(self, limit=None):
        """按最近观看时间倒序返回记录副本。"""
        try:
            wanted = None if limit is None else max(0, int(limit))
        except Exception:
            wanted = None
        if wanted == 0:
            return []
        with self._lock:
            entries = (self._read().get('history') or {}).values()
            out = []
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                aid = str(entry.get('id') or '').strip()
                if not aid:
                    continue
                try:
                    viewed_at = float(entry.get('viewed_at') or 0)
                except Exception:
                    viewed_at = 0.0
                out.append({
                    'id': aid,
                    'title': str(entry.get('title') or '').strip(),
                    'authors': self._clean_authors(entry.get('authors')),
                    'tags': self._clean_tags(entry.get('tags')),
                    'cover': str(entry.get('cover') or '').strip(),
                    'source': str(entry.get('source') or '').strip(),
                    'viewed_at': viewed_at,
                })
            out.sort(key=lambda item: item.get('viewed_at') or 0, reverse=True)
            return out if wanted is None else out[:wanted]

    def remove_history(self, album_id):
        aid = str(album_id or '').strip()
        if not aid:
            return False
        with self._lock:
            data = self._read()
            history = data.setdefault('history', {})
            if aid not in history:
                return False
            history.pop(aid, None)
            data['version'] = self.VERSION
            self._write(data)
            return True

    def clear_history(self):
        """只清空观看记录，不改收藏、进度、兴趣或搜索历史。"""
        with self._lock:
            data = self._read()
            count = len(data.get('history') or {})
            data['history'] = {}
            data['version'] = self.VERSION
            self._write(data)
            return count

    # ------------------------------------------------------------------
    # 阅读进度
    # ------------------------------------------------------------------
    @staticmethod
    def _safe_int(value, default=0):
        try:
            return int(value)
        except Exception:
            return default

    def get_progress(self, key):
        """返回进度 dict；没有记录时返回 None。"""
        key = str(key or '').strip()
        if not key:
            return None
        with self._lock:
            entry = (self._read().get('progress') or {}).get(key)
            if not isinstance(entry, dict):
                return None
            item = dict(entry)
            item['key'] = key
            return item

    def set_progress(self, key, index=0, total=0, chapter=0,
                     chapter_total=0, title='', mode='paged', **extra):
        """写入阅读进度。

        :param key:    progress_key('local'|'online', album_id)
        :param index:  当前页（从 0 开始）
        :param total:  当前可翻页总数
        :param chapter: 当前章节序号（在线阅读，从 0 开始）
        :param mode:   paged / scroll
        """
        key = str(key or '').strip()
        if not key:
            return None
        index = max(0, self._safe_int(index))
        total = max(0, self._safe_int(total))
        chapter = max(0, self._safe_int(chapter))
        chapter_total = max(0, self._safe_int(chapter_total))
        if total and index >= total:
            index = total - 1
        album_id = key.split(':', 1)[1] if ':' in key else key
        entry = {
            'key': key,
            'album_id': album_id,
            'index': index,
            'total': total,
            'chapter': chapter,
            'chapter_total': chapter_total,
            'title': str(title or ''),
            'mode': str(mode or 'paged'),
            'completed': bool(total and index >= total - 1),
            'updated_at': time.time(),
        }
        # 仅保存 JSON 可序列化的附加字段（例如 scrollRatio）
        for k, v in (extra or {}).items():
            if isinstance(k, str) and (isinstance(v, (str, int, float, bool))
                                       or v is None):
                entry[k] = v
        with self._lock:
            data = self._read()
            data.setdefault('progress', {})[key] = entry
            data['version'] = self.VERSION
            self._write(data)
            return dict(entry)

    def clear_progress(self, key):
        key = str(key or '').strip()
        if not key:
            return False
        with self._lock:
            data = self._read()
            progress = data.setdefault('progress', {})
            if key not in progress:
                return False
            progress.pop(key, None)
            data['version'] = self.VERSION
            self._write(data)
            return True

    def progress_map(self):
        """返回所有进度的浅拷贝。"""
        with self._lock:
            data = self._read()
            return {str(k): dict(v) for k, v in (data.get('progress') or {}).items()
                    if isinstance(v, dict)}

    # ------------------------------------------------------------------
    @staticmethod
    def _format_time(ts):
        try:
            return time.strftime('%Y-%m-%d %H:%M', time.localtime(float(ts)))
        except Exception:
            return ''
