# JM-Aimlabs Android 项目结构

本仓库是独立的 Android 客户端，不包含 Windows 或桌面端实现。应用采用
**Kotlin + WebView + Chaquopy**：Kotlin 提供 Android 生命周期与系统能力，
WebView 承载界面，Python 复用 `core/` 中的业务内核。

## 目录总览

```text
JM-Aimlabs-Android/
├── android/                         Android 工程与构建入口
│   ├── build_apk.bat / .ps1         一键构建脚本
│   ├── requirements-android-*.txt   各 ABI 的 Python 依赖锁定
│   ├── chaquopy-wheels/             Chaquopy 使用的本地 wheel
│   ├── signing/                     签名说明与配置模板
│   └── app/
│       ├── build.gradle             Android、Chaquopy 与依赖配置
│       └── src/main/
│           ├── assets/              WebView UI：HTML、CSS、JavaScript
│           ├── java/.../gui/        Kotlin 宿主、桥接与系统服务
│           ├── python/              Android 专用 Python 桥接层
│           ├── res/                 图标、颜色、主题与文件访问规则
│           └── AndroidManifest.xml
├── core/                            平台无关的业务内核
├── tests/                           Python 回归与 WebView 冒烟脚本
├── tools/                           wheel 与依赖锁定生成工具
├── docs/                            架构说明与仓库展示资源
├── .github/workflows/ci.yml         源码、Python 与 JavaScript 检查
├── README.md                        仓库主页
├── DEVELOPING.md                    开发者构建与验证入口
└── SECURITY.md                      安全说明
```

## Android 工程

`android/app/src/main/` 是 Android 客户端的主要源码目录：

| 路径 | 职责 |
| --- | --- |
| `assets/index.html` | WebView 单页应用骨架 |
| `assets/style.css` | 界面主题、布局、动效与响应式规则 |
| `assets/app.js` | 页面状态、交互以及原生请求和事件分发 |
| `java/com/jmcomic/gui/MainActivity.kt` | WebView 宿主与 `Android.call(json)` 入口 |
| `java/com/jmcomic/gui/PyEmitter.kt` | Python 向 WebView 回推事件的桥 |
| `java/com/jmcomic/gui/DownloadService.kt` | 下载期间保活的前台服务 |
| `java/com/jmcomic/gui/ImageDecodeBridge.kt` | 使用系统能力解码 WebP 的桥接 |
| `java/com/jmcomic/gui/AppLock.kt` | 应用启动锁相关能力 |
| `java/com/jmcomic/gui/SessionVault.kt` | 基于 Android Keystore 的会话与 API Key 安全存储 |
| `python/android_bridge.py` | 持有业务内核并转换 JSON action/event 的协议层 |
| `res/` | 应用图标、颜色、主题、字符串与文件访问配置 |

构建脚本会准备固定版本的 JDK、Android 工具、Gradle 和 Python 运行时。工具链、
构建缓存与 APK 都属于本机生成内容，不进入 Git。

## 共享业务内核

`core/` 不依赖 Tkinter、WebView 或 Android UI 对象：

| 文件 | 职责 |
| --- | --- |
| `jm_service.py` | 搜索、发现、详情、评论、下载、图片解码与 jmcomic 适配 |
| `jm_auth.py` | 登录状态、会话保存与安全存储适配 |
| `jm_library.py` | 已下载内容、书架记录与本地文件管理 |
| `jm_userdata.py` | 收藏、历史与阅读进度等本地数据 |
| `jm_progress.py` | 图片级下载进度和兼容回调 |
| `jm_recommend.py` | 推荐去重、封面哈希与每日轮换 |
| `jm_pagination.py` | 分页状态与边界处理 |
| `jm_ai_search.py` | 本地自然语言语义检索 |
| `jm_ai_agent.py` | 可选兼容接口模型的多轮只读检索与详情校验 |

平台差异通过参数和回调注入。通用搜索、下载、账号、书架或推荐逻辑应优先修改
`core/`，不要复制到 WebView 或 Kotlin 层。

## Android 调用链

```text
WebView 页面（index.html / style.css / app.js）
        │
        │ Android.call(json)
        ▼
MainActivity（Kotlin）
        │ Chaquopy
        ▼
android_bridge.py（action / event 协议）
        │
        ▼
core/*（JmService 等共享业务内核）
        │
        ▼
jmcomic + 网络 / 本地存储

返回方向：
Python 事件 → PyEmitter → window.jmOnEvent(json) → app.js 更新界面
```

页面不直接操作 Python 对象，协议层不承载业务规则，业务能力集中在 `core/` 中。

## 测试与工具

### `tests/`

- `test_*.py`：Python 单元测试、桥接协议、账号、迁移、发现筛选和安全回归；
- `edge_*_smoke.mjs`：使用 headless Edge 验证 WebView 页面与交互；
- `android_emulator_smoke.mjs`：Android 模拟器桥接冒烟脚本。

### `tools/`

- `make_android_wheels.py`：生成 Android/Chaquopy 所需的本地 wheel；
- `update_android_dependency_locks.py`：更新各 ABI 的 Python 依赖锁定；
- `licenses/`：随工具和依赖使用的许可文本。

### `docs/`

`docs/assets/` 保存仓库横幅与界面截图，`docs/releases/` 保存版本更新说明，
本文件说明源码组织。构建步骤与依赖注入
见 [`DEVELOPING.md`](../DEVELOPING.md)，Android 架构和排错见
[`android/README.md`](../android/README.md)。

## 常见修改位置

| 目标 | 主要文件 |
| --- | --- |
| 修改页面、布局或交互动效 | `android/app/src/main/assets/` |
| 修改 Android 生命周期或系统能力 | `android/app/src/main/java/com/jmcomic/gui/` |
| 新增或调整 action/event | `android/app/src/main/python/android_bridge.py` |
| 修改搜索、详情、下载、账号等业务 | `core/` |
| 添加 Python 回归 | `tests/test_*.py` |
| 添加 WebView 页面冒烟 | `tests/edge_*_smoke.mjs` |
| 调整 Android 构建和依赖 | `android/app/build.gradle`、`android/requirements-android-*.txt` |
| 更新用户或开发者说明 | `README.md`、`DEVELOPING.md`、`android/README.md` |
| 更新仓库横幅和截图 | `docs/assets/` |

## 不进入 Git 的内容

以下内容由构建或本机环境生成：

- `android/app/build/`、`android/build/`、`release/`、`dist/`、`build/`；
- `android/.gradle/`、`android/.toolchain/`；
- `android/local.properties`、`android/signing/local.properties`；
- Android 签名密钥、APK、Python 缓存和日志。

公开仓库只保存可追踪源码、锁定依赖、测试与文档。签名私钥、APK 和用户数据不得
提交到 GitHub。

## 常用命令

在仓库根目录运行：

```powershell
# Python 回归
python -m unittest discover -s tests -p "test_*.py" -v

# JavaScript 语法检查
node --check android/app/src/main/assets/app.js

# 构建 arm64 Android APK
powershell -NoProfile -ExecutionPolicy Bypass -File android\build_apk.ps1 -Abi arm64
```

完整的签名配置、构建参数和排错说明见 [`DEVELOPING.md`](../DEVELOPING.md)。
