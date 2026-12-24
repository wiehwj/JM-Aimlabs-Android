# JM-Aimlabs for Android

[![Latest Android release](https://img.shields.io/github/v/release/wiehwj/JM-Aimlabs-Android?label=Android%20APK)](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)

**[前往 GitHub Releases 直接下载最新 Android APK](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)**

> Releases 仅提供 Android APK，不提供 Windows 或桌面版本。

JM-Aimlabs 是一个 Android 阅读、收藏与下载客户端，采用 Kotlin + WebView
界面、Chaquopy Python 业务内核和 jmcomic 同步客户端。

> 18+ / 内容声明：本项目不附带、托管或分发任何漫画内容。使用时必须遵守所在地
> 法律、版权要求及目标网站服务条款。项目仅供个人学习和技术研究，不得用于传播
> 违法或侵权内容。

## 项目来源与致谢

本项目的业务能力基于 [hect0x7/JMComic-Crawler-Python](https://github.com/hect0x7/JMComic-Crawler-Python)
及其中的 `jmcomic` 项目，并使用了该项目的 MIT 许可代码。原项目仓库：

<https://github.com/hect0x7/JMComic-Crawler-Python>

本仓库是在原项目基础上维护的 Android 适配版本，并非原项目的官方 Android
客户端。感谢 `hect0x7` 及原项目贡献者。

## 功能

- 发现页、最新更新、每周必看、每周连载、官方热门标签和完整搜索筛选。
- 日/周/月榜、本子详情、相关推荐、在线阅读与章节缓存。
- 整本/批量/单章下载、图片级进度、取消、失败继续和进程中断后的任务恢复。
- 图片文件夹、PDF、ZIP、长图和 PDF+ZIP 保存格式，支持中文简繁转换。
- 本地书架、收藏、观看历史和阅读进度；支持旧版 Android 数据迁移。
- 云端账号登录、个人资料、签到日历与补签、云收藏夹、云历史、追更、收藏标签、
  点赞以及发表/回复/删除评论。
- 启动密码、恢复密钥、Android Keystore 会话存储、CSP、WebView 入口白名单和
  离线依赖哈希锁定。

## 安装使用

普通用户无需下载源码、安装开发工具或自行构建：

1. 在 Android 设备上打开
   [GitHub Releases](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)。
2. 在最新版本的 Assets 中点击 APK 下载。
3. 打开下载好的 APK，按系统提示允许“安装未知应用”并完成安装。

APK 已包含运行所需的 Python、Kotlin、WebView 界面和全部依赖。当前版本要求
Android 7.0+，支持 arm64 设备。

## 开发者

从源码构建和运行测试的方法见 [DEVELOPING.md](DEVELOPING.md)。更详细的 Android
架构、协议与排错说明见 [android/README.md](android/README.md)。

## 隐私与安全

- 应用不包含统计、广告或第三方遥测 SDK。
- 登录会话由 Android Keystore 保护的 AES-GCM 存储；密码、Cookie 和 JWT
  不会写入普通配置或活动日志。
- 下载根目录固定在应用专属目录；文件删除和本地资源访问均做 canonical path
  校验。
- 报告安全问题请使用 GitHub 私密漏洞报告，详见 [SECURITY.md](SECURITY.md)。

## 许可

本项目代码采用 [MIT License](LICENSE)。随项目分发的第三方组件和 Android
wheel 保留各自许可证，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
以及 APK 内的 `licenses/` 与 Python `dist-info` 文件。
