# -*- coding: utf-8 -*-
"""
jm_progress —— 把 jmcomic 的「图片级」下载回调转成进度事件。

背景
----
jmcomic.download_album() 支持传入自定义 downloader 类：

    download_album(album_id, option=option, downloader=MyDownloader)

它会在下载过程中回调 before_album / before_photo / after_image / after_album。
本模块派生一个 JmDownloader 子类，把这些回调折算成：

    on_progress({
        'phase':       'album' | 'photo' | 'image' | 'album_done',
        'album_id':    '123456',
        'title':       '...',
        'done':        12,          # 本子内已完成的图片数
        'total':       234,         # 本子总图片数（album.page_count）
        'photo_index': 3,           # 当前章节序号（从 1 开始）
        'photo_count': 10,
        'photo_id':    '...',
        'photo_title': '...',
    })

注意
----
* on_progress 在 jmcomic 的**工作线程**里被调用（图片并发可达 30），
  所以计数用锁保护、事件做节流；回调实现必须自己保证线程安全。
* 桌面 GUI 与 Android 共用本模块，这里不导入 tkinter / java。
* 旧版 jmcomic 若不支持自定义 downloader，工厂返回 None，
  调用方退化为原来的「整本完成才更新」，不会报错。
"""

import os
import threading
import time

__all__ = ['make_progress_downloader', 'call_with_supported_kwargs']

# 事件节流：0.12s 一次 ≈ 8 次/秒，足够顺滑又不会刷爆 UI 事件队列
DEFAULT_THROTTLE = 0.12


def _import_jm_downloader():
    """兼容不同 jmcomic 版本的导入路径；失败返回 None。"""
    try:
        from jmcomic import JmDownloader
        return JmDownloader
    except Exception:
        pass
    try:
        from jmcomic.jm_downloader import JmDownloader
        return JmDownloader
    except Exception:
        return None


def _is_compatible_downloader(cls):
    """检查父类是否具备我们依赖的回调签名。

    极旧版本若回调参数不同，继承后 super() 调用会抛 TypeError，
    与其下载到一半炸掉，不如直接返回 False（调用方退化为整本进度）。
    """
    import inspect

    expected = (
        ('__init__', 1),
        ('before_album', 1),
        ('before_photo', 1),
        ('before_image', 2),
        ('after_image', 2),
        ('after_album', 1),
    )
    for name, nargs in expected:
        fn = getattr(cls, name, None)
        if not callable(fn):
            return False
        try:
            params = list(inspect.signature(fn).parameters.values())
        except Exception:
            continue
        if any(p.kind in (p.VAR_POSITIONAL, p.VAR_KEYWORD) for p in params):
            continue
        positional = [p for p in params
                      if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)]
        # 未绑定方法包含 self
        if len(positional) < nargs + 1:
            return False
    return True


def make_progress_downloader(on_progress, throttle=DEFAULT_THROTTLE, capture=None,
                             cleanup_empty_dirs=False, seed_photo_cache=None,
                             pause_gate=None):
    """构造一个带进度回调的 downloader 类。

    :param on_progress: 回调函数，接收 payload dict（见模块文档）
    :param throttle:    两次 image 事件之间的最小间隔（秒）
    :param capture:     可选 dict；下载过程中会写入：
                        ``album``     → before_album 拿到的本子实体
                        ``photo_dirs``→ 每个章节的图片保存目录
                        ``finished``  → after_album 是否执行过
                        供书架记录元数据/删除路径使用。
    :param seed_photo_cache: 可选回调 ``(photo, option, save_dir)``；在章节
                        图片下载前把已有缓存复制到目标路径，供 downloader
                        按文件存在跳过重复下载。
    :param pause_gate:  可选回调；在章节/图片开始前调用，阻塞直到下载恢复或
                        取消；取消后随后的 jmcomic 检查会抛出取消异常。
    :return: downloader 类；当前 jmcomic 不支持时为 None
    """
    if on_progress is None:
        return None

    JmDownloader = _import_jm_downloader()
    if JmDownloader is None or not _is_compatible_downloader(JmDownloader):
        return None

    def _normal_path(value):
        try:
            return os.path.normcase(os.path.realpath(str(value)))
        except Exception:
            return ''

    def _remember_initial_tree(path):
        """Record pre-existing paths so cancellation removes only new artifacts."""
        if capture is None or not path:
            return
        try:
            real_root = os.path.realpath(str(path))
        except Exception:
            real_root = os.path.abspath(str(path))
        root = _normal_path(real_root)
        if not root:
            return
        try:
            roots = capture.setdefault('_cleanup_roots', [])
            seen_roots = capture.setdefault('_cleanup_root_keys', set())
            if root in seen_roots:
                return
            seen_roots.add(root)
            roots.append(real_root)
            known = capture.setdefault('_initial_paths', set())
            if os.path.exists(real_root):
                known.add(root)
            if not os.path.isdir(real_root):
                return
            for current, dirs, files in os.walk(real_root):
                for name in dirs:
                    known.add(_normal_path(os.path.join(current, name)))
                for name in files:
                    known.add(_normal_path(os.path.join(current, name)))
        except Exception:
            pass

    class _ProgressDownloader(JmDownloader):
        def __init__(self, option):
            super(_ProgressDownloader, self).__init__(option)
            self._p_lock = threading.Lock()
            self._p_done = 0
            self._p_total = 0
            self._p_last_emit = 0.0
            self._p_album_id = ''
            self._p_title = ''
            self._p_photo_index = 0
            self._p_photo_count = 0
            self._p_photo_id = ''
            self._p_photo_title = ''
            self._p_seed_photo_cache = seed_photo_cache
            self._p_pause_gate = pause_gate

        def _wait_if_paused(self):
            if callable(self._p_pause_gate):
                try:
                    self._p_pause_gate()
                except Exception:
                    pass

        # ------------------------------------------------------------------
        # 事件发送
        # ------------------------------------------------------------------
        def _emit_progress(self, phase, force=False):
            now = time.time()
            with self._p_lock:
                if not force and now - self._p_last_emit < throttle:
                    return
                self._p_last_emit = now
                done = self._p_done
                if self._p_total > 0:
                    # page_count 与实际图片数偶有出入（缓存/跳过章节）时，
                    # 不让进度超过 100%，避免 UI 出现 120% 之类的怪值。
                    done = min(done, self._p_total)
                payload = {
                    'phase': phase,
                    'album_id': self._p_album_id,
                    'title': self._p_title,
                    'done': done,
                    'total': self._p_total,
                    'photo_index': self._p_photo_index,
                    'photo_count': self._p_photo_count,
                    'photo_id': self._p_photo_id,
                    'photo_title': self._p_photo_title,
                }
            try:
                on_progress(payload)
            except Exception:
                # 进度回调永远不能影响下载本身
                pass

        # ------------------------------------------------------------------
        # jmcomic 回调
        # ------------------------------------------------------------------
        def before_album(self, album):
            self._wait_if_paused()
            if capture is not None:
                # Snapshot every target chapter directory before any worker
                # starts writing. Shared album directories are deduplicated.
                try:
                    for photo in album:
                        target_dir = self.option.dir_rule.decide_image_save_dir(
                            album, photo)
                        _remember_initial_tree(target_dir)
                except Exception:
                    pass
            super(_ProgressDownloader, self).before_album(album)
            if capture is not None:
                try:
                    capture['album'] = album
                    capture['_downloader'] = self
                except Exception:
                    pass
            total = 0
            try:
                total = int(getattr(album, 'page_count', 0) or 0)
            except Exception:
                total = 0
            if total <= 0:
                # page_count 缺失时退而求其次：章节图片数之和
                try:
                    total = sum(len(photo) for photo in album)
                except Exception:
                    total = 0
            with self._p_lock:
                self._p_album_id = str(getattr(album, 'id', '') or '')
                self._p_title = str(getattr(album, 'name', '') or '')
                self._p_total = max(0, total)
                self._p_done = 0
                try:
                    self._p_photo_count = len(album)
                except Exception:
                    self._p_photo_count = 0
            self._emit_progress('album', force=True)

        def before_photo(self, photo):
            self._wait_if_paused()
            album = getattr(photo, 'from_album', None)
            if album is None and capture is not None:
                album = capture.get('album')
            save_dir = ''
            if capture is not None:
                try:
                    save_dir = self.option.dir_rule.decide_image_save_dir(
                        album, photo)
                except Exception:
                    save_dir = getattr(photo, 'save_path', '') or ''
                _remember_initial_tree(save_dir)
            super(_ProgressDownloader, self).before_photo(photo)
            if callable(self._p_seed_photo_cache):
                try:
                    if not save_dir:
                        save_dir = self.option.dir_rule.decide_image_save_dir(
                            album, photo)
                    self._p_seed_photo_cache(photo, self.option, save_dir)
                except Exception:
                    # 缓存复用失败时保持正常网络下载，不阻断任务。
                    pass
            if capture is not None:
                try:
                    capture['_downloader'] = self
                    d = save_dir or getattr(photo, 'save_path', None)
                    if d:
                        capture.setdefault('photo_dirs', []).append(d)
                except Exception:
                    pass
            with self._p_lock:
                self._p_photo_id = str(getattr(photo, 'id', '') or '')
                self._p_photo_title = str(getattr(photo, 'name', '') or '')
                try:
                    self._p_photo_index = int(getattr(photo, 'index', 0) or 0)
                except Exception:
                    self._p_photo_index = 0
                try:
                    self._p_photo_count = len(photo.from_album)
                except Exception:
                    pass
                if self._p_total <= 0:
                    # download_photo() 是单章下载，不会走 before_album；
                    # 用本章图片数作为总进度，在线阅读才能看到 12/25。
                    try:
                        self._p_total = max(0, len(photo))
                    except Exception:
                        pass
            self._emit_progress('photo', force=True)

        def before_image(self, image, img_save_path):
            self._wait_if_paused()
            if capture is not None:
                try:
                    target = _normal_path(img_save_path)
                    if target:
                        paths = capture.setdefault('_image_paths', [])
                        if target not in paths:
                            paths.append(target)
                except Exception:
                    pass
            super(_ProgressDownloader, self).before_image(image, img_save_path)
            if capture is not None:
                # 注意：不能用 photo.save_path —— jmcomic 的 check_photo()
                # 会 photo.__dict__.update(new.__dict__)，把 save_path 重置为 ''。
                # img_save_path 是真正用于落盘的路径，最可靠。
                try:
                    d = os.path.dirname(str(img_save_path))
                    if d:
                        capture.setdefault('photo_dirs', []).append(d)
                except Exception:
                    pass

        def after_image(self, image, img_save_path):
            # 先交给父类：它会记录成功图片、触发取消检查 / 插件。
            # 父类抛异常（例如取消）时不计数。
            super(_ProgressDownloader, self).after_image(image, img_save_path)
            with self._p_lock:
                self._p_done += 1
                finished = self._p_total > 0 and self._p_done >= self._p_total
            # 最后一张图片务必发出去，避免进度条停在 99%
            self._emit_progress('image', force=finished)

        def after_photo(self, photo):
            self._wait_if_paused()
            result = super(_ProgressDownloader, self).after_photo(photo)
            self._wait_if_paused()
            self.raise_if_cancelled()
            return result

        def after_album(self, album):
            self._wait_if_paused()
            super(_ProgressDownloader, self).after_album(album)
            self._wait_if_paused()
            self.raise_if_cancelled()
            if capture is not None:
                capture['finished'] = True
            with self._p_lock:
                # 缓存命中 / 跳过章节等情况下 done 可能小于 total，
                # 收尾时把进度补到 100%（下载本身已经成功结束）。
                if self._p_total > 0:
                    self._p_done = self._p_total
            if cleanup_empty_dirs and capture is not None:
                # 长图导出只删图片、不删目录；这里把空章节目录也收掉。
                # 除了本次真正下载过的目录，导出插件还可能为「被过滤掉的章节」
                # 建了空目录，所以再按 album 计算一遍章节目录，但只删空目录。
                dirs = list(capture.get('photo_dirs') or [])
                album = capture.get('album')
                if album is not None:
                    try:
                        for photo in album:
                            try:
                                d = self.option.dir_rule.decide_image_save_dir(album, photo)
                            except Exception:
                                continue
                            if d:
                                dirs.append(d)
                    except Exception:
                        pass
                seen = set()
                for d in dirs:
                    try:
                        key = os.path.normcase(os.path.abspath(d))
                    except Exception:
                        continue
                    if key in seen:
                        continue
                    seen.add(key)
                    try:
                        for dp, _dns, _fns in os.walk(d, topdown=False):
                            if os.path.isdir(dp) and not os.listdir(dp):
                                os.rmdir(dp)
                    except Exception:
                        pass
            self._emit_progress('album_done', force=True)

    return _ProgressDownloader


# ----------------------------------------------------------------------
# 跨版本的关键字参数裁剪
# ----------------------------------------------------------------------
def _accepted_kwargs(fn, names):
    """返回 fn 实际接受的关键字参数集合。

    旧版 jmcomic 的 download_album 可能没有 downloader / extra 参数。
    签名不可知时保守地全部传入（调用处仍由 try/except 兜底）。
    """
    try:
        import inspect
        params = inspect.signature(fn).parameters
    except Exception:
        return set(names)
    if any(p.kind == p.VAR_KEYWORD for p in params.values()):
        return set(names)
    return {n for n in names if n in params}


def call_with_supported_kwargs(fn, args, kwargs):
    """按 fn 的签名裁剪 kwargs 后调用。

    :return: (返回值, 实际使用的关键字参数集合)
    """
    accepted = _accepted_kwargs(fn, kwargs.keys())
    used = {k: v for k, v in kwargs.items() if k in accepted}
    return fn(*args, **used), set(used)
