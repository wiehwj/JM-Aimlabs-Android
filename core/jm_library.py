# -*- coding: utf-8 -*-
"""
jm_library —— 已下载本子的「书架」内核。

功能
----
* 记录每次下载成功的本子（ID、标题、作者、页数、格式、文件路径、时间）
* 列出书架（自动剔除磁盘上已经不存在的条目）
* 一键观看时提供图片文件列表
* 一键删除本子对应的文件/文件夹

设计要点
--------
* 数据保存在一个 JSON 文件里（默认与 GUI 配置同目录），由调用方传入路径；
  桌面版和 Android 版共用本模块。
* 只记录/删除 **下载目录内部** 的路径，避免配置被手工改坏后误删其它文件。
* 多线程安全：下载线程写、UI 线程读；按 store_path 使用模块级锁。
* 不依赖 jmcomic，也不依赖 tkinter / java。
"""

import json
import os
import re
import shutil
import threading
import time

__all__ = ['JmLibrary', 'IMAGE_EXTS', 'format_size']

IMAGE_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp')

_EXPORT_EXTS = ('.pdf', '.zip', '.png', '.jpg', '.jpeg', '.webp')

# 同一个 store 文件可能被多个 JmLibrary 实例操作（下载线程 / UI 线程）
_LOCKS = {}
_LOCKS_GUARD = threading.Lock()


def _lock_for(path):
    key = os.path.abspath(path)
    with _LOCKS_GUARD:
        lock = _LOCKS.get(key)
        if lock is None:
            lock = _LOCKS[key] = threading.RLock()
        return lock


def format_size(num):
    """把字节数格式化成人类可读文本。"""
    try:
        num = float(num)
    except Exception:
        return '—'
    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
        if num < 1024 or unit == 'TB':
            if unit == 'B':
                return '{} B'.format(int(num))
            return '{:.1f} {}'.format(num, unit)
        num /= 1024.0


class JmLibrary(object):
    """书架数据 + 文件操作。"""

    VERSION = 1

    def __init__(self, download_root, store_path):
        """
        :param download_root: 下载目录（删除操作只允许发生在这个目录内）
        :param store_path:    书架 JSON 文件路径
        """
        self.download_root = os.path.abspath(download_root or '.')
        self.store_path = os.path.abspath(store_path)
        self._lock = _lock_for(self.store_path)

    def set_download_root(self, download_root, rewrite_from=None):
        """切换下载根目录；迁移文件后同步改写书架中记录的绝对路径。"""
        new_root = os.path.abspath(download_root or '.')
        old_root = os.path.abspath(rewrite_from) if rewrite_from else ''
        old_roots = [old_root]
        try:
            resolved_old_root = os.path.realpath(old_root)
            if os.path.normcase(resolved_old_root) != os.path.normcase(old_root):
                old_roots.append(resolved_old_root)
        except Exception:
            pass
        with self._lock:
            self.download_root = new_root
            if not old_root or old_root == new_root:
                return
            data = self._read()

            def rewrite(value):
                if isinstance(value, list):
                    return [rewrite(item) for item in value]
                if isinstance(value, dict):
                    return {key: rewrite(item) for key, item in value.items()}
                if not isinstance(value, str):
                    return value
                candidates = [value]
                try:
                    resolved_value = os.path.realpath(
                        os.path.abspath(value))
                    if resolved_value != value:
                        candidates.append(resolved_value)
                except Exception:
                    pass
                relative = None
                for candidate in candidates:
                    for base in old_roots:
                        try:
                            current = os.path.relpath(candidate, base)
                        except Exception:
                            continue
                        if current != os.pardir and not current.startswith(
                                os.pardir + os.sep):
                            relative = current
                            break
                    if relative is not None:
                        break
                if relative is None:
                    return value
                return os.path.join(new_root, relative)

            data['albums'] = rewrite(data.get('albums') or {})
            self._write(data)

    # ------------------------------------------------------------------
    # 存储
    # ------------------------------------------------------------------
    def _empty(self):
        return {'version': self.VERSION, 'albums': {}}

    def _read(self):
        try:
            with open(self.store_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if isinstance(data, dict) and isinstance(data.get('albums'), dict):
                return data
        except Exception:
            pass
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
    # 路径安全
    # ------------------------------------------------------------------
    def _is_within_root(self, path):
        try:
            root = os.path.realpath(self.download_root)
            p = os.path.realpath(path)
        except Exception:
            return False
        if p == root:
            return False          # 下载根目录本身永远不允许删除
        return p.startswith(root + os.sep)

    def _safe_existing(self, path):
        return bool(path) and self._is_within_root(path) and os.path.exists(path)

    @staticmethod
    def _walk_images(directory):
        out = []
        try:
            for dp, dns, fns in os.walk(directory):
                dns.sort()
                for fn in sorted(fns):
                    if fn.lower().endswith(IMAGE_EXTS):
                        out.append(os.path.join(dp, fn))
        except Exception:
            return []
        return out

    # ------------------------------------------------------------------
    # 查询
    # ------------------------------------------------------------------
    def entries(self, prune=True):
        """返回书架条目列表（按加入时间倒序）。

        prune=True 时会自动移除磁盘上已经不存在的路径；若某个条目
        所有路径都没了，则移除该条目。
        """
        with self._lock:
            data = self._read()
            albums = data.get('albums') or {}
            changed = False
            if prune:
                for aid in list(albums.keys()):
                    entry = albums.get(aid) or {}
                    paths = [p for p in entry.get('paths') or [] if os.path.exists(p)]
                    if len(paths) != len(entry.get('paths') or []):
                        entry['paths'] = paths
                        # 同步裁剪分类字段
                        entry['export_files'] = [
                            p for p in entry.get('export_files') or [] if os.path.exists(p)
                        ]
                        entry['image_dirs'] = [
                            p for p in entry.get('image_dirs') or [] if os.path.isdir(p)
                        ]
                        changed = True
                    if not paths:
                        albums.pop(aid, None)
                        changed = True
                if changed:
                    data['albums'] = albums
                    self._write(data)
            result = []
            for entry in albums.values():
                item = dict(entry)
                item['size_text'] = format_size(item.get('size'))
                item['date_text'] = self._format_time(item.get('added_at'))
                result.append(item)
            result.sort(key=lambda e: e.get('added_at') or 0, reverse=True)
            return result

    def get(self, album_id):
        aid = str(album_id)
        for entry in self.entries(prune=True):
            if str(entry.get('id')) == aid:
                return entry
        return None

    def image_files(self, album_id):
        """返回条目里所有可观看的图片（绝对路径，按目录/文件名排序）。"""
        entry = self.get(album_id)
        if not entry:
            return []
        files = []
        for d in entry.get('image_dirs') or []:
            if os.path.isdir(d):
                files.extend(self._walk_images(d))
        if not files:
            # 长图 / 直接导出的单张图片
            for f in entry.get('export_files') or []:
                if f.lower().endswith(IMAGE_EXTS) and os.path.isfile(f):
                    files.append(f)
        # 去重保序
        seen, out = set(), []
        for f in files:
            if f not in seen:
                seen.add(f)
                out.append(f)
        return out

    def primary_file(self, album_id):
        """返回条目的主要导出文件（PDF/ZIP/长图）；没有则返回 None。"""
        entry = self.get(album_id)
        if not entry:
            return None
        files = [f for f in entry.get('export_files') or [] if os.path.isfile(f)]
        if not files:
            return None
        # 优先 PDF / ZIP，其次任意文件
        for ext in ('.pdf', '.zip'):
            for f in files:
                if f.lower().endswith(ext):
                    return f
        return files[0]

    # ------------------------------------------------------------------
    # 记录下载
    # ------------------------------------------------------------------
    def record_download(self, album_id, download_result=None, export_mode='folder',
                        cleanup=False, album=None, photo_dirs=None, title='',
                        authors=None, page_count=0, merge=False, tags=None):
        """记录/更新一个本子的下载结果。

        :param download_result: jmcomic.download_album() 的返回值（2.7+ 为
                                DownloadResult，也可能是旧版的 album 实体）
        :param album:          进度回调捕获的 album 实体（可选，用于元数据）
        :param photo_dirs:     下载过程中记录的章节图片目录（可选）
        :param export_mode:    folder / pdf / zip / long / pdf+zip
        :param cleanup:        导出后是否已删除原图
        :return: 写入的条目
        """
        aid = str(album_id)
        export_mode = (export_mode or 'folder').strip().lower()

        # ---------- 元数据 ----------
        detail = album
        if detail is None and download_result is not None:
            try:
                detail = getattr(download_result, 'album', None)
            except Exception:
                detail = None
            if detail is None and hasattr(download_result, 'id') \
                    and hasattr(download_result, 'name'):
                detail = download_result     # 旧版直接返回 album 实体

        if detail is not None:
            title = title or str(getattr(detail, 'name', '') or '')
            try:
                page_count = int(getattr(detail, 'page_count', 0) or page_count or 0)
            except Exception:
                pass
            if authors is None:
                raw_authors = getattr(detail, 'authors', None) \
                    or getattr(detail, 'author', None)
                if isinstance(raw_authors, (list, tuple)):
                    authors = [str(a) for a in raw_authors if a]
                elif raw_authors:
                    authors = [str(raw_authors)]
        authors = list(authors or [])
        if tags is None and detail is not None:
            tags = getattr(detail, 'tags', None)
        if isinstance(tags, (list, tuple)):
            clean_tags = []
            for tag in tags:
                if isinstance(tag, dict):
                    text = tag.get('name') or tag.get('tag') or \
                        tag.get('title') or ''
                elif isinstance(tag, str):
                    text = tag
                else:
                    text = getattr(tag, 'name', None) or \
                        getattr(tag, 'title', None) or ''
                text = str(text or '').strip()
                if text and text not in clean_tags:
                    clean_tags.append(text)
            tags = clean_tags
        elif tags:
            tags = [str(tags).strip()] if str(tags).strip() else []
        else:
            tags = []

        # ---------- 导出文件 / 图片目录（来自 DownloadResult.manifest） ----------
        export_files = []
        image_files = []
        try:
            manifest = getattr(download_result, 'manifest', None)
        except Exception:
            manifest = None
        if manifest is not None:
            try:
                for _suffix, files in (manifest.export_filepath_dict or {}).items():
                    export_files.extend(files)
            except Exception:
                pass
            try:
                image_files.extend(manifest.image_filepath_list or [])
            except Exception:
                pass

        # 兜底：按默认导出文件名 [JM{id}] 扫描下载目录
        if not export_files:
            try:
                prefix = '[JM{}]'.format(aid)
                for name in os.listdir(self.download_root):
                    if not name.startswith(prefix):
                        continue
                    if os.path.splitext(name)[1].lower() in _EXPORT_EXTS:
                        export_files.append(os.path.join(self.download_root, name))
            except Exception:
                pass

        image_dirs = []
        for f in image_files:
            try:
                d = os.path.dirname(f)
            except Exception:
                continue
            if d:
                image_dirs.append(d)
        for d in photo_dirs or []:
            if d:
                image_dirs.append(d)
        if detail is not None:
            try:
                save_path = getattr(detail, 'save_path', None)
                if save_path and os.path.abspath(save_path) != self.download_root:
                    image_dirs.append(save_path)
            except Exception:
                pass

        # ---------- 归一化：去重 + 只保留下载目录内仍然存在的路径 ----------
        def _dedupe(paths):
            seen, out = set(), []
            for p in paths:
                if not p:
                    continue
                key = os.path.normcase(os.path.abspath(p))
                if key in seen:
                    continue
                seen.add(key)
                out.append(os.path.abspath(p))
            return out

        export_files = [p for p in _dedupe(export_files)
                        if self._safe_existing(p) and os.path.isfile(p)]
        image_dirs = [p for p in _dedupe(image_dirs)
                      if self._safe_existing(p) and os.path.isdir(p)]

        # ---------- 决定书架条目要展示/删除的路径 ----------
        # 导出后被清理掉的目录在上一步已经因为“不存在”被过滤；
        # 还存在的图片目录一律纳入（既能观看，也保证删除时不会留下孤儿文件）。
        if export_mode == 'folder' or not export_files:
            paths = list(image_dirs)
        else:
            paths = list(export_files) + list(image_dirs)

        paths = [p for p in _dedupe(paths) if self._safe_existing(p)]
        if not paths:
            return None

        # ---------- 封面 / 大小 ----------
        cover = ''
        for f in image_files:
            if os.path.isfile(f) and f.lower().endswith(IMAGE_EXTS):
                cover = f
                break
        if not cover:
            for d in image_dirs:
                imgs = self._walk_images(d)
                if imgs:
                    cover = imgs[0]
                    break
        if not cover:
            for f in export_files:
                if f.lower().endswith(IMAGE_EXTS):
                    cover = f
                    break

        size = 0
        for p in paths:
            try:
                if os.path.isdir(p):
                    for dp, _dns, fns in os.walk(p):
                        for fn in fns:
                            try:
                                size += os.path.getsize(os.path.join(dp, fn))
                            except Exception:
                                pass
                else:
                    size += os.path.getsize(p)
            except Exception:
                pass

        now = time.time()
        entry = {
            'id': aid,
            'title': title or '(未知标题)',
            'authors': authors,
            'tags': tags,
            'page_count': int(page_count or 0),
            'export_mode': export_mode,
            'paths': paths,
            'export_files': export_files,
            'image_dirs': image_dirs,
            'cover': cover,
            'size': size,
            'added_at': now,
            'updated_at': now,
        }

        with self._lock:
            data = self._read()
            albums = data.setdefault('albums', {})
            old = albums.get(aid) or {}
            if old and not entry.get('tags'):
                entry['tags'] = list(old.get('tags') or [])
            if merge and old:
                entry['paths'] = [p for p in _dedupe(
                    list(old.get('paths') or []) + list(entry['paths'] or []))
                    if self._safe_existing(p)]
                entry['export_files'] = [p for p in _dedupe(
                    list(old.get('export_files') or [])
                    + list(entry['export_files'] or []))
                    if self._safe_existing(p)]
                entry['image_dirs'] = [p for p in _dedupe(
                    list(old.get('image_dirs') or [])
                    + list(entry['image_dirs'] or []))
                    if self._safe_existing(p)]
                merged_size = 0
                for path in entry['paths']:
                    try:
                        if os.path.isdir(path):
                            for dp, _dns, fns in os.walk(path):
                                for fn in fns:
                                    try:
                                        merged_size += os.path.getsize(
                                            os.path.join(dp, fn))
                                    except Exception:
                                        pass
                        elif os.path.isfile(path):
                            merged_size += os.path.getsize(path)
                    except Exception:
                        pass
                entry['size'] = merged_size
                old_cover = old.get('cover') or ''
                if old_cover and self._safe_existing(old_cover):
                    entry['cover'] = old_cover
                if not entry.get('title') or entry.get('title') == '(未知标题)':
                    entry['title'] = old.get('title') or entry.get('title')
                if not entry.get('authors'):
                    entry['authors'] = list(old.get('authors') or [])
                if not entry.get('tags'):
                    entry['tags'] = list(old.get('tags') or [])
            if old.get('added_at'):
                entry['added_at'] = old['added_at']
            albums[aid] = entry
            data['version'] = self.VERSION
            self._write(data)
        return entry

    # ------------------------------------------------------------------
    # 旧下载导入
    # ------------------------------------------------------------------
    @staticmethod
    def _dir_stats(directory):
        """一次遍历返回 ``(总大小, 第一张图片路径, 图片数量)``。"""
        total = 0
        first = ''
        image_count = 0
        try:
            for dp, dns, fns in os.walk(directory):
                dns.sort()
                for fn in sorted(fns):
                    p = os.path.join(dp, fn)
                    try:
                        total += os.path.getsize(p)
                    except Exception:
                        pass
                    if not first and fn.lower().endswith(IMAGE_EXTS):
                        first = p
                    if fn.lower().endswith(IMAGE_EXTS):
                        image_count += 1
        except Exception:
            pass
        return total, first, image_count

    def import_legacy(self):
        """递归迁移下载目录中已有、但尚未登记到书架的旧数据。

        支持：

        * 任意层级下的 ``[JM123456]标题.pdf/.zip/.png``；
        * 任意层级下的 ``[JM123456]标题`` 图片文件夹；
        * 下载根目录（以及复制进来的 JMComic 包装目录）下的旧图片文件夹；
        * ``.online/<本子ID>/...`` 在线阅读缓存。

        同一本子的 PDF 与在线缓存会合并为一个书架条目。方法幂等，并把统计
        返回给界面：``imported / updated / online / total``。
        """
        stats = {'imported': 0, 'updated': 0, 'online': 0, 'total': 0}
        with self._lock:
            data = self._read()
            albums = data.setdefault('albums', {})
            covered = set()
            changed = False
            now = time.time()

            def real_key(path):
                try:
                    return os.path.normcase(os.path.realpath(path))
                except Exception:
                    return ''

            def add_path(entry, field, path):
                values = entry.setdefault(field, [])
                if path not in values:
                    values.append(path)
                    return True
                return False

            def safe_mtime(path):
                try:
                    return float(os.path.getmtime(path))
                except Exception:
                    return now

            for entry in albums.values():
                for path in entry.get('paths') or []:
                    key = real_key(path)
                    if key:
                        covered.add(key)

            def merge_export(full, name, match, ext, now):
                nonlocal changed
                key = real_key(full)
                if not key or key in covered or not self._is_within_root(full):
                    return
                aid = match.group(1)
                mode = 'pdf' if ext == '.pdf' else (
                    'zip' if ext == '.zip' else 'long')
                try:
                    size = os.path.getsize(full)
                except Exception:
                    size = 0
                entry = albums.get(aid)
                if entry is not None:
                    touched = False
                    touched |= add_path(entry, 'paths', full)
                    touched |= add_path(entry, 'export_files', full)
                    if touched:
                        entry['size'] = int(entry.get('size') or 0) + size
                        entry['export_mode'] = mode
                        entry['updated_at'] = now
                        stats['updated'] += 1
                        changed = True
                    covered.add(key)
                    return

                title = os.path.splitext(name[len(match.group(0)):])[0] \
                    or ('JM' + aid)
                albums[aid] = {
                    'id': aid,
                    'title': title,
                    'authors': [],
                    'tags': [],
                    'page_count': 0,
                    'export_mode': mode,
                    'paths': [full],
                    'export_files': [full],
                    'image_dirs': [],
                    'cover': full if ext in IMAGE_EXTS else '',
                    'size': size,
                    'added_at': safe_mtime(full),
                    'updated_at': now,
                    'legacy': True,
                }
                covered.add(key)
                stats['imported'] += 1
                changed = True

            def merge_image_dir(full, aid, title, legacy, now,
                                online_cache=False):
                nonlocal changed
                key = real_key(full)
                if not key or key in covered or not self._is_within_root(full):
                    return
                size, cover, page_count = self._dir_stats(full)
                if not cover:
                    return
                entry = albums.get(aid)
                if entry is not None:
                    touched = False
                    touched |= add_path(entry, 'image_dirs', full)
                    touched |= add_path(entry, 'paths', full)
                    if touched:
                        entry['size'] = int(entry.get('size') or 0) + size
                        if not entry.get('cover'):
                            entry['cover'] = cover
                        # PDF 条目的 page_count 是整本页数，不能用只缓存了一部分
                        # 的在线图片数覆盖，否则阅读器会误以为缓存已经完整。
                        if not entry.get('export_files'):
                            entry['page_count'] = max(
                                int(entry.get('page_count') or 0), page_count)
                        if online_cache:
                            entry['online_cache'] = True
                        entry['updated_at'] = now
                        stats['updated'] += 1
                        changed = True
                    covered.add(key)
                    return

                added_at = safe_mtime(full)
                albums[aid] = {
                    'id': aid,
                    'title': title,
                    'authors': [],
                    'tags': [],
                    'page_count': page_count,
                    'export_mode': 'folder',
                    'paths': [full],
                    'export_files': [],
                    'image_dirs': [full],
                    'cover': cover,
                    'size': size,
                    'added_at': added_at,
                    'updated_at': now,
                    'legacy': legacy,
                    'online_cache': bool(online_cache),
                }
                covered.add(key)
                stats['imported'] += 1
                changed = True

            if not os.path.isdir(self.download_root):
                stats['total'] = len(albums)
                return stats

            # 1) 导出文件可以在任意层级（支持把旧 JMComic 整个拖进新目录）。
            try:
                for dp, dns, fns in os.walk(self.download_root):
                    dns[:] = sorted(
                        d for d in dns
                        if not d.startswith('.') or d == '.online')
                    if os.path.basename(dp) == '.online':
                        dns[:] = []
                        continue
                    for name in sorted(fns):
                        match = re.match(r'\[JM(\d+)\]', name)
                        if not match:
                            continue
                        ext = os.path.splitext(name)[1].lower()
                        if ext in _EXPORT_EXTS:
                            merge_export(
                                os.path.join(dp, name), name, match, ext, now)
            except Exception:
                pass

            # 2) 带 [JM车号] 的图片目录可以在任意层级；遇到即停止向下，
            #    避免把章节子目录重复登记成多本书。
            try:
                for dp, dns, fns in os.walk(self.download_root):
                    dns[:] = sorted(
                        d for d in dns
                        if not d.startswith('.') or d == '.online')
                    if dp == self.download_root:
                        continue
                    if os.path.basename(dp) == '.online':
                        dns[:] = []
                        continue
                    name = os.path.basename(dp)
                    match = re.search(r'\[JM(\d+)\]', name)
                    if not match:
                        continue
                    aid = match.group(1)
                    title = re.sub(r'\[JM\d+\]', '', name).strip(' -_') \
                        or ('JM' + aid)
                    merge_image_dir(dp, aid, title, False, now)
                    dns[:] = []
            except Exception:
                pass

            # 3) 旧版无车号图片目录：扫描下载根及其直接包装目录。
            scan_roots = [self.download_root]
            try:
                for name in sorted(os.listdir(self.download_root)):
                    if name.startswith('.'):
                        continue
                    full = os.path.join(self.download_root, name)
                    if not os.path.isdir(full):
                        continue
                    looks_wrapped = name.lower().startswith('jmcomic') or any(
                        os.path.exists(os.path.join(full, marker))
                        for marker in ('.covers', '.online'))
                    if looks_wrapped:
                        scan_roots.append(full)
            except Exception:
                pass

            for scan_root in scan_roots:
                try:
                    children = sorted(os.listdir(scan_root))
                except Exception:
                    continue
                for name in children:
                    if name.startswith('.') or '[JM' in name:
                        continue
                    full = os.path.join(scan_root, name)
                    if not os.path.isdir(full):
                        continue
                    key = real_key(full)
                    if not key:
                        continue
                    legacy_id = 'legacy:' + name
                    duplicate = albums.get(legacy_id)
                    if key in covered and duplicate is None:
                        continue
                    # 包装目录（例如旧版 JMComic）不是书本本身。
                    contains_jm_child = False
                    try:
                        for child in os.listdir(full):
                            if re.search(r'\[JM\d+\]', child):
                                contains_jm_child = True
                                break
                    except Exception:
                        pass
                    if contains_jm_child:
                        continue
                    norm_name = ' '.join(name.split()).lower()
                    title_matches = [
                        aid for aid, entry in albums.items()
                        if entry.get('export_files') and
                        ' '.join(str(entry.get('title') or '').split()).lower()
                        == norm_name
                    ]
                    if len(title_matches) == 1:
                        target_id = title_matches[0]
                        if duplicate is not None:
                            for path in duplicate.get('paths') or []:
                                covered.discard(real_key(path))
                        merge_image_dir(
                            full, target_id, name, False, now)
                        if real_key(full) in covered:
                            albums.pop(legacy_id, None)
                            changed = True
                    else:
                        merge_image_dir(
                            full, legacy_id, name, True, now)

            # 4) 在线阅读缓存：.online/<albumId>/...；有同 ID 下载时合并。
            online_roots = []
            try:
                for dp, dns, _fns in os.walk(self.download_root):
                    if os.path.basename(dp) == '.online':
                        dns[:] = []
                        continue
                    if '.online' in dns:
                        online_roots.append(os.path.join(dp, '.online'))
                    dns[:] = sorted(
                        d for d in dns
                        if not d.startswith('.') or d == '.online')
            except Exception:
                pass

            seen_online_roots = set()
            for online_root in online_roots:
                online_key = real_key(online_root)
                if online_key in seen_online_roots:
                    continue
                seen_online_roots.add(online_key)
                try:
                    boxes = sorted(os.listdir(online_root))
                except Exception:
                    continue
                for name in boxes:
                    if name.startswith('.'):
                        continue
                    aid_match = re.match(r'^(\d+)$', name)
                    if not aid_match:
                        continue
                    full = os.path.join(online_root, name)
                    if not os.path.isdir(full):
                        continue
                    if not self._walk_images(full):
                        continue
                    stats['online'] += 1
                    merge_image_dir(
                        full, aid_match.group(1),
                        '在线缓存 JM' + aid_match.group(1),
                        True, now, online_cache=True)

            if changed:
                data['version'] = self.VERSION
                self._write(data)
            stats['total'] = len(albums)
        return stats

    # ------------------------------------------------------------------
    # 删除
    # ------------------------------------------------------------------
    def _remove_entry_files(self, entry):
        """删除条目引用的文件，但不修改书架索引。

        返回 ``(removed, failures)``。已不存在的路径视为已清理成功，
        这样用户手动移走文件后仍能从书架移除条目。
        """
        removed = 0
        failures = []
        for p in entry.get('paths') or []:
            if not self._is_within_root(p):
                failures.append('{}（路径不在下载目录内）'.format(p))
                continue
            if not os.path.exists(p):
                continue
            try:
                if os.path.isdir(p):
                    shutil.rmtree(p)
                elif os.path.isfile(p):
                    os.remove(p)
                else:
                    continue
                removed += 1
            except Exception as e:
                failures.append('{}（{}）'.format(p, e))
        return removed, failures

    def delete(self, album_id):
        """删除书架条目对应的所有文件/文件夹。返回 (ok, message)。"""
        aid = str(album_id)
        with self._lock:
            data = self._read()
            albums = data.setdefault('albums', {})
            entry = albums.get(aid)
            if not isinstance(entry, dict):
                return False, '书架中没有这个本子'

            removed, failed = self._remove_entry_files(entry)
            if failed:
                return False, (
                    '已删除 {} 项，但有 {} 项删除失败，书架条目已保留：{}'
                    .format(removed, len(failed), '；'.join(failed[:3]))
                )
            albums.pop(aid, None)
            data['version'] = self.VERSION
            self._write(data)

        return True, '已删除本子 {} 的 {} 项文件'.format(aid, removed)

    def delete_many(self, album_ids):
        """批量删除书架条目及其文件。

        与逐个调用 delete() 相比只读写一次 JSON，适合书架「批量管理」。
        返回 (deleted_ids, failures, message)：

        * deleted_ids：文件和书架条目都成功移除的 ID 列表；
        * failures：删除失败的路径/原因文本列表；
        * message：可直接展示给用户的汇总文本。

        文件删除失败的条目会继续保留在书架中，方便修复权限/占用后重试。
        """
        seen = set()
        ids = []
        for aid in album_ids or []:
            key = str(aid or '').strip()
            if key and key not in seen:
                seen.add(key)
                ids.append(key)
        if not ids:
            return [], [], '没有选中任何本子'

        deleted = []
        missing = []
        failures = []
        with self._lock:
            data = self._read()
            albums = data.setdefault('albums', {})
            for aid in ids:
                entry = albums.get(aid)
                if not isinstance(entry, dict):
                    missing.append(aid)
                    continue
                _removed, item_failures = self._remove_entry_files(entry)
                if item_failures:
                    failures.extend(item_failures)
                    continue
                albums.pop(aid, None)
                deleted.append(aid)
            if deleted:
                data['version'] = self.VERSION
                self._write(data)

        parts = []
        if deleted:
            parts.append('已删除 {} 个本子'.format(len(deleted)))
        if missing:
            parts.append('{} 个未在书架中找到'.format(len(missing)))
        if failures:
            parts.append('{} 项文件删除失败'.format(len(failures)))
        message = '，'.join(parts) or '没有可删除的本子'
        if failures:
            message += '：' + '；'.join(failures[:3])
        return deleted, failures, message

    # ------------------------------------------------------------------
    @staticmethod
    def _format_time(ts):
        try:
            return time.strftime('%Y-%m-%d %H:%M', time.localtime(float(ts)))
        except Exception:
            return ''
