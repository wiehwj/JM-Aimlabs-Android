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

## 构建

仓库不提交签名密钥、APK、构建缓存或本机工具链。

1. 准备一个新的 Android release keystore，放在仓库目录之外。
2. 复制 `android/signing/local.properties.example` 为被忽略的
   `android/signing/local.properties`，填写 keystore 绝对路径、口令和 alias。
3. 在 Windows PowerShell 中执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File android\build_apk.ps1 -Abi arm64
```

构建脚本会下载并校验固定版本的 JDK、Android 工具、Gradle 和 Python 运行时，
然后执行 release 构建。ARM64 产物位于：

```text
android/app/build/outputs/apk/release/app-release.apk
```

模拟器可改用 `-Abi x86_64`。CI 或保护分支构建应使用以下环境变量代替本地文件：

- `JM_ANDROID_SIGNING_STORE`
- `JM_ANDROID_SIGNING_STORE_PASSWORD`
- `JM_ANDROID_SIGNING_KEY_ALIAS`
- `JM_ANDROID_SIGNING_KEY_PASSWORD`

## 验证

```powershell
python -m pip install -r requirements-ci.txt
python -m unittest discover -s tests -p "test_*.py" -v
node --check android/app/src/main/assets/app.js
```

`tests/edge_*_smoke.mjs` 使用本机 Microsoft Edge 的 DevTools 协议做界面交互和
响应式布局检查；Windows CI 可运行源码测试和 JavaScript 语法检查。

## 项目结构

```text
android/      Android 工程、Kotlin 壳、WebView UI、Python 桥接和依赖锁
core/         与平台无关的阅读、账号、书架、推荐和下载业务内核
tests/        Python 回归与 Edge 交互烟测
tools/        Android wheel 与依赖锁生成工具
```

更详细的 Android 架构、协议与排错说明见 [android/README.md](android/README.md)。

## 隐私与安全

- 应用不包含统计、广告或第三方遥测 SDK。
- 登录会话由 Android Keystore 保护的 AES-GCM 存储；密码、Cookie 和 JWT
  不会写入普通配置或活动日志。
- 下载根目录固定在应用专属目录；文件删除和本地资源访问均做 canonical path
  校验。
- 报告安全问题请使用 GitHub 私密漏洞报告，详见 [SECURITY.md](SECURITY.md)。

## 许可

本项目代码采用 [MIT License](LICENSE)。随项目构建的第三方组件和 Android
wheel 保留各自许可证，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
以及 APK 内的 `licenses/` 与 Python `dist-info` 文件。
