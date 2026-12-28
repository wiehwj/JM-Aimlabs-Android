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
  发现、下载、阅读与管理，一处完成。<br>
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
      发现推荐、最新更新、每周必看、连载、热门标签、作者、分类、年份与月份筛选，
      快速定位想读的内容。
    </td>
    <td width="50%" valign="top">
      <strong>⬇️ 可控下载与本地保存</strong><br>
      整本、批量与单章任务，支持暂停、继续、取消清理、进度反馈与失败续传；
      保存后无需联网即可阅读。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>📚 书架与内置阅读</strong><br>
      本地书架、收藏、历史和阅读进度集中管理；整卡打开，重新进入时继续上次阅读位置。
    </td>
    <td width="50%" valign="top">
      <strong>💛 详情页贴心交互</strong><br>
      长按封面单独保存；点赞与收藏采用果冻反馈，长按卡片调整推荐偏好。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>📦 多格式与元数据</strong><br>
      图片文件夹、PDF、ZIP、长图导出，支持中文简繁转换，并可选写入
      ComicInfo.xml 与 Calibre metadata.opf。
    </td>
    <td width="50%" valign="top">
      <strong>☁️ 云端账号与同步</strong><br>
      云收藏夹、云历史、追更、收藏标签、签到日历，以及点赞与评论互动。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>🌙 墨巷夜读界面</strong><br>
      深墨青、暖纸与松烟绿的深色主题；统一返回箭头、胶囊控件与克制的动效反馈。
    </td>
    <td width="50%" valign="top">
      <strong>🛡️ 隐私与本地保护</strong><br>
      支持启动密码、恢复密钥、Android Keystore 会话保护，以及受限 WebView
      与本地文件访问。
    </td>
  </tr>
</table>

## 界面与交互设计

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>墨巷夜读</strong><br>
      以深墨青、暖纸正文和松烟绿操作色构成深色主题，降低纯白刺眼感，
      适合夜间长时间使用。
    </td>
    <td width="50%" valign="top">
      <strong>统一的控件语言</strong><br>
      搜索与状态使用胶囊形控件，返回只保留居中箭头，卡片整块可点，
      辅助操作收进长按菜单。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>反馈跟随操作</strong><br>
      页面切换、弹层、下载进度与点赞收藏都使用短促反馈，
      让状态变化清楚可见又不过度打扰。
    </td>
    <td width="50%" valign="top">
      <strong>减少动态效果</strong><br>
      开启系统或应用内的减少动态效果后，过渡和弹性反馈会降级为
      颜色、填充与透明度变化。
    </td>
  </tr>
</table>

## 4.1.0 下载体验

点击下载后，反馈会汇入固定底部导航，以彩虹进度和柔和呼吸光提示任务状态。
下载期间再次点击可暂停，并可向上取消当前任务；继续下载后恢复原任务，
取消则会清理本次已经生成的文件。

## 保存格式与元数据

- 图片文件夹：保留原始章节结构，方便浏览、迁移和继续处理。
- PDF：整本连续阅读。
- ZIP：归档保存。
- 长图：连续长页浏览。
- `ComicInfo.xml`：兼容 Komga、Kavita、Mihon 等阅读管理工具。
- `metadata.opf`：兼容 Calibre。

## 隐私与本地保护

- 应用不包含统计、广告或第三方遥测 SDK。
- 登录会话由 Android Keystore 保护的 AES-GCM 存储。
- 支持启动密码与恢复密钥；密码、Cookie 和 JWT 不写入普通配置或活动日志。
- 文件删除和本地资源访问均做 canonical path 校验。
- WebView 的外部导航、文件访问和迁移范围均有限制。
- 安全问题请通过 GitHub 私密漏洞报告提交，详见 [SECURITY.md](SECURITY.md)。

## 下载与安装

1. 在 Android 设备打开 [GitHub Releases](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)。
2. 在最新版本的 **Assets** 中下载 APK。
3. 按系统提示允许安装未知应用并完成安装。

当前版本面向 **Android 7.0+、arm64**。APK 已包含运行所需依赖，不需要设备连接
电脑，也不需要另行安装 Python、Java 或 Android SDK。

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

## 开发与许可

源码构建和测试见 [DEVELOPING.md](DEVELOPING.md)，Android 架构说明见
[android/README.md](android/README.md)。

项目代码采用 [MIT License](LICENSE)。第三方组件许可见
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
