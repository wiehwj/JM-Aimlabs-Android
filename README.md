<p align="center">
  <img src="docs/assets/banner.svg" alt="JM-Aimlabs for Android" width="100%">
</p>

<p align="center">
  <img alt="Android 7.0+" src="https://img.shields.io/badge/Android-7.0%2B-8FCAAE?style=flat-square&logo=android&logoColor=white">
  <img alt="arm64" src="https://img.shields.io/badge/ABI-arm64-173326?style=flat-square">
  <img alt="Kotlin" src="https://img.shields.io/badge/Kotlin-WebView-7C3AED?style=flat-square&logo=kotlin&logoColor=white">
  <img alt="Python" src="https://img.shields.io/badge/Python-Chaquopy-3776AB?style=flat-square&logo=python&logoColor=white">
  <img alt="License" src="https://img.shields.io/github/license/wiehwj/JM-Aimlabs-Android?style=flat-square&color=8FCAAE">
</p>

<h1 align="center">JM-Aimlabs for Android</h1>

<p align="center">
  发现、阅读、收藏与本地保存，一处完成。<br>
  为 Android 打造的深色漫画阅读与下载客户端。
</p>

<p align="center">
  <a href="https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest"><img alt="下载最新 APK" src="https://img.shields.io/badge/下载最新_APK-8FCAAE?style=for-the-badge&logo=android&logoColor=10231A"></a>
  <a href="https://github.com/hect0x7/JMComic-Crawler-Python"><img alt="上游项目" src="https://img.shields.io/badge/上游项目-JMComic--Crawler--Python-30363D?style=for-the-badge&logo=github"></a>
</p>

> [!IMPORTANT]
> 在 [GitHub Releases](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)
> 下载 Android APK 后即可安装使用。本仓库的 Releases 仅提供 Android APK。

JM-Aimlabs 是一款 Android 漫画阅读、收藏与本地保存客户端。界面采用 Kotlin +
WebView，业务内核使用 Chaquopy Python，并基于
[JMComic-Crawler-Python](https://github.com/hect0x7/JMComic-Crawler-Python)
的 `jmcomic` 实现。

> [!WARNING]
> 本项目不附带、托管或分发任何漫画内容。使用时必须遵守所在地法律、版权要求及
> 目标网站服务条款。项目仅供个人学习和技术研究，不得用于传播违法或侵权内容。

## 核心体验

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>🔎 发现与精准筛选</strong><br>
      热门榜单、每周推荐、标签、作者、分类、年份与月份筛选，快速找到想读的内容。
    </td>
    <td width="50%" valign="top">
      <strong>⬇️ 整本下载与本地保存</strong><br>
      支持整本、批量与单章任务，保留进度和失败续传；保存后无需联网即可阅读。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>📚 书架与阅读进度</strong><br>
      本地书架、收藏和历史记录集中管理，重新打开时继续上次阅读位置。
    </td>
    <td width="50%" valign="top">
      <strong>📦 多种保存格式</strong><br>
      图片文件夹、PDF、ZIP、长图或组合导出，支持中文简繁转换。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>☁️ 云端账号与同步</strong><br>
      云收藏夹、云历史、追更、收藏标签、签到日历以及点赞与评论互动。
    </td>
    <td width="50%" valign="top">
      <strong>🛡️ 隐私与本地保护</strong><br>
      Android Keystore 会话加密、启动密码、恢复密钥与受限 WebView 文件访问。
    </td>
  </tr>
</table>

详情页的两枚圆形互动按钮采用果冻反馈：点赞爱心为红色、本地收藏为黄色。
按下时圆钮横向压扁，松手用弹簧曲线回弹并轻微抖动；成功后图标变为实心并放大
回弹，外圈扩散一道细环，八颗小粒子沿圆周散开后淡出。开启“减少动态效果”时
只保留颜色与填充变化，不播放弹性动画。

## 界面预览

<p align="center">
  <sub>以下截图使用测试数据，真实运行效果以发布 APK 为准。</sub>
</p>

<table>
  <tr>
    <td align="center" width="25%">
      <img src="docs/assets/screenshots/home.png" width="210" alt="首页"><br>
      <sub><b>首页与快捷入口</b></sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/assets/screenshots/download.png" width="210" alt="下载任务"><br>
      <sub><b>整本与批量任务</b></sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/assets/screenshots/comments.png" width="210" alt="评论面板"><br>
      <sub><b>评论区与互动</b></sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/assets/screenshots/settings.png" width="210" alt="下载设置"><br>
      <sub><b>下载与账号设置</b></sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/screenshots/detail-jelly.png" width="210" alt="红色果冻爱心与黄色果冻收藏">
  <br>
  <sub><b>红色果冻爱心 / 黄色果冻收藏</b></sub>
</p>

## 下载与安装

1. 在 Android 设备打开 [GitHub Releases](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)。
2. 在最新版本的 **Assets** 中下载 APK。
3. 按系统提示允许安装未知应用并完成安装。

当前版本面向 **Android 7.0+、arm64**。APK 已包含运行所需依赖，不需要另行安装
Python、Java 或 Android SDK。

## 项目结构

```text
JM-Aimlabs-Android/
├── android/       Android 工程、Kotlin 壳、WebView UI、Python 桥接和构建入口
├── core/          搜索、阅读、账号、书架、推荐与下载的共享业务内核
├── tests/         Python 回归测试与 Edge / Android 冒烟脚本
├── tools/         Android wheel 与依赖锁定生成工具
├── docs/          项目结构说明、仓库横幅和界面截图
└── .github/       GitHub Actions 持续集成
```

完整说明见 [项目结构说明](docs/PROJECT_STRUCTURE.md)，包括各目录职责、Android
调用链、常见修改位置，以及源码与构建产物的边界。

## 项目来源与致谢

本项目基于 [hect0x7/JMComic-Crawler-Python](https://github.com/hect0x7/JMComic-Crawler-Python)
及其中的 `jmcomic` 项目，并使用了该项目的 MIT 许可代码。

本仓库是在原项目基础上维护的 Android 适配版本，并非原项目的官方 Android
客户端。感谢 `hect0x7` 及原项目贡献者。

## 隐私与安全

- 应用不包含统计、广告或第三方遥测 SDK。
- 登录会话由 Android Keystore 保护的 AES-GCM 存储。
- 密码、Cookie 和 JWT 不会写入普通配置或活动日志。
- 文件删除和本地资源访问均做 canonical path 校验。
- 安全问题请通过 GitHub 私密漏洞报告提交，详见 [SECURITY.md](SECURITY.md)。

## 开发与许可

源码构建和测试见 [DEVELOPING.md](DEVELOPING.md)，Android 架构说明见
[android/README.md](android/README.md)。

项目代码采用 [MIT License](LICENSE)。第三方组件许可见
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
