# -*- coding: utf-8 -*-
"""客户端分页状态。

页码只代表已经成功渲染的那一页；请求期间保持旧状态，失败时也不会
把页码推进到尚未加载成功的页面。
"""


class PageState(object):
    """保存一个结果列表的分页边界，供桌面端搜索与排行榜共用。"""

    def __init__(self):
        self.current_page = 1
        self.page_count = 0
        self.has_items = False
        self.loading = False
        self.key = None

    @staticmethod
    def _positive_int(value, default=1):
        try:
            return max(1, int(value or default))
        except (TypeError, ValueError):
            return max(1, int(default))

    @staticmethod
    def _page_count(value):
        try:
            return max(0, int(value or 0))
        except (TypeError, ValueError):
            return 0

    def begin_request(self):
        """标记请求在途；在结果返回前不改当前页。"""
        self.loading = True

    def fail_request(self):
        """请求失败时只解除加载锁，保留上一次成功渲染的分页状态。"""
        self.loading = False

    def apply(self, page, page_count, item_count, key=None):
        """应用一次成功响应。"""
        self.current_page = self._positive_int(page)
        self.page_count = self._page_count(page_count)
        self.has_items = bool(item_count)
        self.loading = False
        if key is not None:
            self.key = key

    def mark_last_page(self):
        """把当前成功页记为末页。

        用于站点缺少 pageCount、却把越界页重复折叠到上一页的兼容场景。
        """
        self.loading = False
        if self.current_page > 0:
            self.page_count = self.current_page

    def page_for_request(self, entered_page, key):
        """计算表单/手动输入的合法目标页。

        查询条件变化时永远从第 1 页开始；同一条件且总页数已知时，手动
        输入的越界页码收敛到最后一页。
        """
        page = self._positive_int(entered_page)
        if self.key is None or key != self.key:
            return 1
        if self.page_count > 0:
            page = min(page, self.page_count)
        return page

    def can_prev(self):
        return (not self.loading and self.key is not None
                and self.current_page > 1)

    def can_next(self):
        if self.loading or self.key is None or not self.has_items:
            return False
        return self.page_count <= 0 or self.current_page < self.page_count

    def prev_target(self):
        if not self.can_prev():
            return None
        return self.current_page - 1

    def next_target(self):
        if not self.can_next():
            return None
        return self.current_page + 1

    def is_last_page(self):
        return self.page_count > 0 and self.current_page >= self.page_count
