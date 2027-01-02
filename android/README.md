# JM-Aimlabs · Android 版

> 本仓库是独立的 Android 客户端，不包含桌面端实现或 Windows 成品。应用采用：
> **UI 用 WebView（HTML/CSS/JS，墨巷夜读主题：底部导航 + 排行榜 + 独立日志页 + 内置阅读器） + 业务逻辑复用 Python（jmcomic）**。

---

## 为什么选「Chaquopy + WebView」

| 方案 | UI 工作量 | Python 复用 | 结论 |
|---|---|---|---|
| **Chaquopy + WebView** ✅ | HTML/CSS/JS 界面 | `core/jm_service.py` 原样复用 | **本方案** |
| Kivy / Buildozer | 全写 Kivy | 复用 | 构建链踩坑多 |
| Chaquopy + Compose | 原生 UI 全写 | 复用 | 工作量最大 |

架构（单进程）：

```
┌──────────────────────── Android App ─────────────────────────┐
│  MainActivity (Kotlin)                                       │
│    ├── WebView  ⇄  assets/index.html + style.css + app.js     │
│    │        JS ──Android.call(json)──▶ Kotlin                 │
│    │        JS ◀──window.jmOnEvent─── Kotlin                  │
│    ├── DownloadService   前台服务，下载期间保活                 │
│    ├── ImageDecodeBridge BitmapFactory 解码（兜底 Pillow 缺 WebP）│
│    └── Chaquopy ──▶ android_bridge.py ──▶ jm_service.py        │
│                                              │                │
│                                         jmcomic 2.7.17        │
└───────────────────────────────────────────────────────────────┘
```

**`core/jm_service.py` 是平台无关的业务内核**，
没有逻辑重复。Android 通过 `chaquopy.sourceSets.srcDir("../../core")` 引入。

---

## 目录结构

```
android/
├── build_apk.bat / build_apk.ps1   一键构建（自动装工具链）
├── settings.gradle / build.gradle / gradle.properties
├── local.properties                ← 构建时生成（sdk.dir）
├── chaquopy-wheels/                本地 wheel（见下文「三个硬坑」）
│   ├── curl_cffi-0.16.3-py3-none-any.whl
│   └── img2pdf-0.6.3-py3-none-any.whl
└── app/
    ├── build.gradle                Chaquopy 配置 + pip 依赖
    ├── proguard-rules.pro
    └── src/main/
        ├── AndroidManifest.xml
        ├── java/com/jmcomic/gui/
        │   ├── MainActivity.kt           WebView + JS 桥
        │   ├── PyEmitter.kt              Python → Kotlin 回调出口
        │   ├── ImageDecodeBridge.kt      BitmapFactory 解码桥
        │   └── DownloadService.kt        前台服务（下载保活）
        ├── python/
        │   └── android_bridge.py         JSON 协议桥
        ├── assets/                       WebView UI
        │   ├── index.html
        │   ├── style.css
        │   └── app.js
        └── res/
            ├── drawable/ic_launcher.xml
            └── values/{colors,strings,themes}.xml
```

---

## 构建

### 前置

- Windows + PowerShell 5.1+
- 网络能访问 `dl.google.com` / `services.gradle.org`（已配国内镜像）/ `mavenCentral` / `chaquo.com`
- 磁盘约 **2.5 GB**（JDK + SDK + Gradle + 依赖）

### 一键构建

```bat
cd /d <checkout>\android
build_apk.bat
```

参数：

```bat
build_apk.bat           :: 默认构建 arm64-v8a release 包
build_apk.bat x86_64    :: 只出模拟器版
build_apk.bat clean     :: 先 clean
```

脚本会自动（已存在的跳过，全部放在 `android/.toolchain/`，删掉即可完全清理）：

1. 下载 **Temurin JDK 17** → `.toolchain/jdk17`
2. 下载 **Android cmdline-tools** → `.toolchain/android-sdk`
3. `sdkmanager` 装 `platform-tools` / `platforms;android-34` / `build-tools;34.0.0`（自动接受许可）
4. 下载 **Gradle 8.7**（腾讯/华为镜像优先，官方兜底）
5. 生成 `local.properties`
6. `gradle assembleRelease`（正式包不可调试；预览调试包可手动执行 `gradle assembleDebug`）

产物：

```
android/app/build/outputs/apk/release/app-release.apk
```

安装到手机（开启 USB 调试）：

```bat
.toolchain\android-sdk\platform-tools\adb.exe install -r app\build\outputs\apk\release\app-release.apk
```

> 公仓库不保存签名私钥。构建前按 `android/signing/README.md` 把 release
> keystore 放在仓库外，并通过被忽略的 `signing/local.properties` 或
> `JM_ANDROID_SIGNING_*` 环境变量注入。丢失同一签名身份后无法覆盖安装。

**改了 Python 或前端资源后**：直接重跑 `build_apk.bat` 即可（增量构建通常 20~60 秒）。

---

## 三个硬坑（都已解决）

### 1. `curl_cffi` 在 Android 上不存在 —— 用占位包

两个问题叠在一起：

- **`import jmcomic` 会直接失败**：`jmcomic/__init__.py` 模块级导入 `jm_async_client`，
  后者**模块级**执行 `from curl_cffi.requests import AsyncSession`；
- **pip 会去编译 curl_cffi 并失败**：pip 解析传递依赖，`jmcomic` 硬依赖 `curl-cffi`，
  而 Chaquopy 仓库里没有它、也没有 Android wheel。

**解决**：`tools/make_android_wheels.py` 生成纯 Python 占位包
`curl_cffi-0.16.3`，名字/版本与真包一致（满足 pip），提供
`curl_cffi.requests`（满足导入），并标记 `__is_stub__ = True`。jmcomic 2.7.17
会向传输层传入 `discard_cookies`、`impersonate` 等 curl 专用参数；占位
`Session` 与顶层请求函数会安全忽略这些参数并设置默认超时，继续由标准
`requests` 完成 HTTP(S) 请求。

### 2. `requests` 后端的 cookies 类型坑 —— jmfix postman

jmcomic 在 `JmApiClient.ensure_have_cookies()` 里执行：

```python
self['cookies'] = dict(resp.cookies)      # 普通 dict
```

`AbstractSessionPostman.__setitem__` 会 setattr 到 `session.cookies`。
curl_cffi 的 session 接受 dict，但 **`requests.Session.cookies` 必须是 `RequestsCookieJar`**
→ 后续请求炸出：

```
AttributeError: 'dict' object has no attribute 'extract_cookies'
```

**解决**：旧版 jmcomic 使用
`core/jm_service.py::register_fixed_requests_postman()` 注册的
`requests-session-jmfix`（赋 dict 时自动转 cookiejar）。jmcomic 2.7.17 则
直接使用其内置 `jmcomic.common.Postmans`；Android 占位传输会兼容这些调用。
两者都**不修改 jmcomic 源码**。

后端选择（`auto_postman_type()`）：

| 环境 | 选中后端 |
|---|---|
| 有真实 curl_cffi（PC 测试环境） | `curl_cffi` |
| Android + jmcomic 2.7.17 占位包 | `curl_cffi_session`（实际由 requests 执行） |
| 旧版 jmcomic + Android 占位包 | `requests-session-jmfix` |

### 3. 图片是 WebP，而 Chaquopy 的 Pillow 没有 WebP 解码器

**症状**：下载一本直接失败，日志里是

```
UnidentifiedImageError('cannot identify image file <_io.BytesIO object at ...>')
```

**原因**：禁漫的图就是 WebP（实测头 12 字节 `RIFF` + `WEBP`）。
而 Chaquopy 的 Pillow 没编 WebP —— APK 里它的原生模块只有

```
PIL/_imaging.so  _imagingft.so  _imagingmath.so  _imagingmorph.so  _imagingtk.so
原生库只有: libfreetype.so  libjpeg_chaquopy.so  libyaml-0.so
```

**缺少 `PIL/_webp.so`**。

而 jmcomic 的解密算法（禁漫图片按行分段打乱后再重排）必须拿到**真实像素**：

```python
w, h = img_src.size
img_decode = Image.new("RGB", (w, h))
img_decode.paste(img_src.crop(...), ...)
img_decode.save(path)
```

所以「跳过 PIL」根本做不到，只能想办法让它能打开 WebP。

**解决**：Android 系统自带的 `BitmapFactory` 原生支持 WebP。
用 Chaquopy 调它取像素，再组装回 `PIL.Image` 交给 jmcomic：

```
webp bytes ──PIL 打不开──▶ ImageDecodeBridge.decodeToRaw()   (Kotlin / BitmapFactory)
                                          │  返回 [w(4)][h(4)][RGB...]
                                          ▼
                              PIL.Image.frombytes("RGB", (w,h), ...)
                                          ▼
                          jmcomic 的 crop / paste / save 正常工作
```

实现在 `core/jm_service.py::install_android_image_codec()`，
它包一层 `JmImageTool.open_image`：**PIL 打得开就用 PIL，打不开才走平台解码**。
PC 测试环境探测不到 Android 桥接类，**不打补丁、行为完全不变**。

> 顺带：`.webp` 也不能作为**输出**格式 —— Android 的 Pillow 同样没有 WebP 编码器。
> 所以 Android 版「图片格式」去掉了 `.webp`，存量配置若为 `.webp` 会自动回落 `.jpg`。

---

## 保存格式支持情况

| 格式 | Android | 说明 |
|---|---|---|
| `folder` 图片文件夹 | ✅ | |
| `pdf` 保存为 PDF | ✅ | 见下方「PDF 用重打包的 img2pdf」 |
| `zip` 打包为 ZIP | ✅ | |
| `long` 长图 | ✅ | Pillow 有 Android 包 |
| `pdf+zip` | ✅ | |
| 7z / 加密压缩包 | ❌ | 依赖 py7zr / pyzipper / psutil，无 Android 原生包；GUI 用不到 |

### PDF 用重打包的 img2pdf

官方 `img2pdf` 的 METADATA 声明 `Requires-Dist: pikepdf`，而 pikepdf 没有 Android 原生包
→ pip 会去编译并失败。

**但 pikepdf 在运行时是可选的**，img2pdf 源码里就是：

```python
try:
    import pikepdf
    have_pikepdf = True
except ImportError:
    have_pikepdf = False
```

缺失时它自动使用内置 `internal` 引擎（jmcomic 的注释也写明
「img2pdf 总是需要；pikepdf 仅在加密 pdf 时需要」）。

所以 `tools/make_android_wheels.py` 把本机装好的 `img2pdf.py`
按 Android 的实际情况**重写依赖声明**（只留 Pillow）打成 wheel，
**img2pdf 源码一行未改**。

> 注意：`img2pdf` 是 LGPL-3.0 授权的第三方库，仅为你自己的应用打包使用即可。

---

## Android 平台约束

### 下载目录与迁移

默认使用应用专属外部目录，无需额外存储权限：

```
/storage/emulated/0/Android/data/com.jmcomic.gui/files/JMComic
```

「下载设置 → 选择目录」允许用户改选本机文件夹，并持久化到原生设置与 Python 配置：

* Android 11+ 通过系统页面授予“所有文件访问”后使用 `ACTION_OPEN_DOCUMENT_TREE`；
* 可选择“迁移并切换”或“仅切换”；活动下载、旧新目录互相包含会被拒绝；
* 迁移包含下载内容、封面和阅读缓存，先检查空间并逐文件校验，失败时回滚，
  中断后可在下次启动继续收尾；成功后同步改写书架中的绝对路径。

从书架点击「下载目录」会先显示应用内确认层。当前目录在应用专属路径时，确认后会
把内容迁移到公共 `Download/JMComic`，获得权限后直接启动系统 DocumentsUI 并定位到
该目录；设备没有可用目录界面时才回退到应用内全屏目录浏览器。公共目录后续可直接
进入系统文件管理器。

旧版数据仍可在「下载设置 → 旧版数据迁移」中处理：

* **从系统目录导入旧数据**：通过 `ACTION_OPEN_DOCUMENT_TREE` 选择原数据目录，
  原生层把文件合并复制到当前下载目录；目标已存在且大小相同的文件会跳过，不删除
  源文件；
* **扫描当前目录并重建书架**：递归扫描当前下载目录，识别 `[JM车号]` PDF/ZIP、
  图片文件夹、旧版无车号图片目录和 `.online/<本子ID>` 阅读缓存，并重建书架索引；
* Android 11+ 不允许新包直接读取旧安装包的私有外部目录，因此工具使用系统目录
  选择器或当前目录扫描，不要求旧包与新包使用同一路径。若 DocumentsUI 不显示旧包的
  `Android/data/...`，需先用支持该目录的文件管理器把旧 `JMComic` 文件夹复制到
  “下载”等公共目录，再从 App 内选择。

### 下载保活

`DownloadService` 是前台服务，下载期间挂常驻通知，避免 App 被系统回收；
下载期间同时持有 `PARTIAL_WAKE_LOCK`，熄屏后下载线程也能继续跑。
（Android 13+ 首次点下载会弹通知权限，允许即可。）

### 导出后清理原图

「下载设置」里勾选 **导出后删除图片文件夹**（默认开启）后：

* 图片仍会先下载（PDF/ZIP/长图必须先有图才能合成）；
* 导出成功后由 jmcomic 插件 + `core/jm_progress.py` 一起删除原图与空章节目录，
  只保留 `[JM车号]标题.pdf/.zip/.png`；
* `pdf+zip` 会等两种格式都导出完再删，不会出现 ZIP 缺图。

### 下载反馈、暂停与本地复用

* 下载反馈显示在固定底部导航：进度沿导航胶囊推进，并以柔和呼吸光提示运行状态；
* 下载期间可在搜索/下载入口暂停，向上弹出的红色取消按钮可结束当前任务；
* 暂停后可继续原任务；取消只清理本次新增的图片、导出文件和元数据，
  保留下载前已经存在的文件；
* 在线阅读已缓存的图片会优先复用本地图片，再继续生成 PDF、ZIP、封面和元数据，
  不会因为点击下载而从头重下；
* 「下载设置」可分别控制封面文件、`ComicInfo.xml` 与 `metadata.opf`；
  「长按详情封面下载封面」默认开启，关闭后移除详情封面的长按目标。

### 我的书架

* 下载成功后自动记录到 `jmcomic_library.json`（与配置同目录）；
* 旧版文件可通过上述迁移工具递归导入；`.online` 缓存也会成为可打开的书架条目，
  同一车号的 PDF 与 `.online` 缓存自动合并，无车号但标题与 PDF 相同的图片目录也
  会合并到同一本；
* 书架页可查看已下载本子、封面、格式、页数、占用空间；
* 普通模式不再显示右侧大小不一的“观看 / 打开 / 导出文件 / 删除”按钮；
  点击整张本子卡片直接打开，长按约半秒弹出底部操作面板，再选择导出或删除；
* 图片文件夹、ZIP 与 PDF 都在 App 内阅读。PDF 由 Kotlin `PdfRenderer`
  渲染到 `.pdfcache`，渲染过程可取消；取消后停止后续页、清理临时目录，
  并忽略迟到的“已打开”结果；
* **删除**：二次确认后删除该本子的所有文件/文件夹，并同步书架。
  所有删除都限制在下载目录内部（canonical path 校验）。

### 书架整理与存储工具

- 书架支持按书名、作者、标签和 JM 号搜索，按未读、在读、已读完、已收藏、
  格式筛选，以及按最近添加、最近阅读、标题、大小和进度排序；
- 后端会合并下载记录、收藏/历史标签、作者和本地/在线阅读状态，批量全选只作用于
  当前筛选结果；
- 存储分析分别统计图片、PDF、ZIP、其他文件、封面和四类阅读缓存，并列出未被书架
  引用的缓存与 SHA-256 完全相同的重复文件；
- 候选默认不勾选，清理前二次确认并重新扫描。重复文件至少保留一份，书架引用路径
  禁止删除，下载任务进行中拒绝清理；JavaScript 只传候选 ID，不传任意文件路径。

### 内置阅读器

- 支持单页/双页、从左到右/从右到左；双页按两页一组恢复、跳转和保存完成进度；
- RTL 同步作用于双页视觉排列、点击区与滑动手势；
- 支持跟随系统、锁定竖屏和锁定横屏，以及 5%–100% 阅读亮度；
- 音量上键上一页、音量下键下一页，可独立关闭；
- `JsApi.setReaderSession()` 只覆盖当前窗口的亮度和方向，退出阅读器后恢复系统状态；
  阅读器偏好持久化到 Python 配置。

### 图片级下载进度

`core/jm_progress.py` 派生一个 `JmDownloader` 子类，通过
`download_album(..., downloader=...)` 接管 `before_album` / `after_image` /
`after_album` 回调，把下载进度按**图片张数**上报（默认 0.12s 节流）。
Android 构建和源码测试共用同一份实现：

* 单本：进度条量程 0~100，随图片推进；
* 批量：每个本子占 100 格，`(本子序号-1)*100 + 本子百分比`；
* 旧版 jmcomic 不支持自定义 downloader 时自动退化为「整本完成才更新」。

### 首次启动较慢

Chaquopy 首次运行要解压 Python 运行时和依赖，通常 2-5 秒。

### 初始化失败时不再「黑盒」

`android_bridge.init()` 与 `MainActivity` 都会把**真实异常 + traceback**
通过 `window.jmOnEvent({kind:"fatal"})` 推到 App 内的【运行日志】，
不需要连 adb 就能看到原因。

### 个人页与云端账号管理

- 底部固定项现在是「发现」与「个人」；旧配置里的 `settings` 会在解析时无损映射为 `profile`，
  不会丢掉前三个自定义标签。设置页从个人页右上角进入，并提供返回个人页的按钮。
- 账号登录表单只在个人页出现，设置页保留入口说明；登录、刷新会话、退出登录继续复用
  `authStatus` / `authLogin` / `authRefresh` / `authLogout`。
- 个人页使用服务端协议展示资料、每日签到、云收藏（含收藏夹管理）、云端观看历史、
  系列追更和收藏标签。详情页以在线阅读为唯一宽主按钮，云点赞、本地收藏、下载和
  评论收敛为四个圆形图标按钮；云收藏、追更、感兴趣和整本下载放进“更多操作”底部面板。
  云点赞按服务端 `detail.liked` 初始化并支持点赞/取消点赞；评论按需在底部面板
  打开，标题在左、刷新圆钮在关闭 X 左侧同一行；上方评论列表独立滚动，下方固定
  紧凑输入栏。评论卡不再有文字“回复”按钮：点击他人评论整卡或聚焦后按
  Enter/Space 会回复该作者（嵌套回复回复其自身作者），取消/清空回复目标后恢复；
  未登录点击他人评论会进入个人页登录。自己的评论右下角是纯图标垃圾桶（40px
  视觉、44px 命中区），确认“是否删除这条评论？”后才请求；失败保留草稿、剧透、
  回复目标并给出友好提示；返回键先关面板再离开详情。
- 详情页点赞爱心与本地收藏采用果冻（Jelly Like）反馈：按下时圆钮横向压扁，
  松手按弹簧曲线回弹并轻微抖动；成功后爱心变为实心红色、收藏书签变为实心黄色，
  图标放大回弹，外圈扩散细环与八颗粒子后淡出。减少动态效果时只切换颜色与填充。
- 七处内部页返回入口统一为极简左箭头：常态无底色、无边框、无阴影或文字标注，
  仍保留 44px 触控区与可访问名称；按下时只出现轻水渍与配色反馈。
- 首页五个快捷入口（本子之神、下载、书架、排行、全部）为紧凑居中的纯图标玻璃
  圆钮，底部留白 24px（约 24–28px 内容间隔）；页头只留标题与右上角刷新圆钮，
  刷新与 header 右边保持约 16px 内缩，随首页滚动上移并在顶部安全区吸附，横向
  位置不变。六个圆钮统一使用现有 `--jm-glass-*` 半透明填充、模糊、高光和阴影，
  图标子节点不创建模糊；名称保存在 `aria-label` 与 `title`；底部导航的可见文字
  保持原样。
- 每个云端读写各自防重入；筛选或会话变化会使迟到响应失效，写操作完成后重新读取服务端
  列表，不在前端猜测新收藏夹 ID。服务端标题、昵称、评论和标签一律用文本节点渲染。
- 所有 `cloudError` 及评论加载错误先经统一友好映射；502/503/504、
  `ResponseUnexpectedException`、重试耗尽、Connection/Timeout 和服务暂不可用
  只显示“服务暂时不可用，请稍后重试”或评论专用提示，不把域名、请求路径、
  重试次数、异常类名带进 toast、日志或可见文案。

### 本子之神与可选模型 Agent

- 未配置模型时使用本地严格检索；配置 OpenAI Chat Completions 兼容地址、模型和
  API Key 后，由模型多轮调用站内/标签搜索、详情核验并提交排序；
- 模型只有只读搜索与公开详情工具；后端会按标题和详情标签再次执行硬性排除；
- API Key 单独保存在 Android Keystore，只用于模型请求，不进入普通配置、日志或
  WebView 配置事件；模型 API 禁止重定向，避免凭据被转发；
- 设置页可读取兼容接口的模型列表并安全清除 Key；未保存或配置不完整时自动回退本地检索。

### 签到日历、单章下载、相关推荐与续传

- 个人页签到卡把服务端 `record/dateArray/dateMiss` 归一成最近 21 天日历，
  带周一至周日表头和日期范围；已签/奖励、今天和过去可补签日期有独立状态。补签必须先二次确认，只传完整
  `YYYY-MM-DD` 给 `cloudCheckin`，补签成功不会把“今天”误标成已签。
- 详情页章节列表为每章提供“下载本章”，调用 `downloadPhoto` 与上游
  `download_photo()`；单章导出同样遵守当前 PDF/ZIP/长图设置，完成后把章节
  路径合并到同本子书架条目，不覆盖该书架已有的其他章节。
- 详情响应读取并净化上游 `related_list`，以横向封面卡展示；封面继续走本地
  缓存与 `jmcomic.local`，点击卡片进入对应详情。
- 下载队列保存在应用私有 `download_task.json`：每项完成后原子更新，已完成项
  不再重放；进程被系统终止后，下次初始化会发出 `downloadStarted(resumed=true)`
  并继续剩余项；下载页会显示紧凑的“已恢复上次任务，剩余 N 项”状态条，且随
  每项处理更新。用户主动取消会删除任务文件，正常退出则保留任务。

---

## 通信协议

### JS → Python

```js
Android.call('{"action":"search","query":"+MANA","type":"site","page":1}')
```

| action | 参数 | 说明 |
|---|---|---|
| `probe` | — | 依赖自检 |
| `getConfig` | — | 读取配置 |
| `setConfig` | `config` | 保存配置 |
| `authStatus` | — | 读取账号登录状态（不返回 Cookie/JWT/密码） |
| `authLogin` | `username`/`password`/`remember`/`savePassword` | 登录并保存安全会话 |
| `authRefresh` | — | 校验登录态；有安全保存的密码时自动续登 |
| `authLogout` | — | 退出登录并清除安全会话 |
| `oracleModelDetect` | `apiBase`/`apiKey`（可选） | 读取兼容接口的可用模型；Key 不进入日志或配置 |
| `oracleApiKeyClear` | — | 清除本子之神安全存储的 API Key |
| `cloudProfile` | — | 当前账号资料；响应已剔除密码、Cookie、JWT、Token 等字段 |
| `cloudDaily` | — | 每日签到活动与日历状态 |
| `cloudCheckin` | `date`（可选，`YYYY-MM-DD`） | 签到/上游支持的补签；不自动重试 |
| `cloudFavorites` | `page`/`folderId`/`orderBy` | 云端收藏夹及本子分页 |
| `cloudFavoriteAdd` | `id`/`folderId` | 加入云端收藏；可同时放入已有文件夹 |
| `cloudFavoriteRemove` | `id`/`folderId` | 取消云端收藏 |
| `cloudFavoriteMove` | `id`/`folderId` | 把已收藏本子移动到具体收藏夹 |
| `cloudFolderCreate` | `name` | 新建收藏夹；不自动重试 |
| `cloudFolderRename` | `folderId`/`name` | 重命名收藏夹 |
| `cloudFolderDelete` | `folderId` | 删除空收藏夹 |
| `cloudWatch` | `page` | 服务端观看历史 |
| `cloudWatchRemove` | `id` | 删除一条服务端观看历史 |
| `cloudTracking` | `page` | 服务端追更列表 |
| `cloudTrackingStatus` | `id` | 查询系列追更状态 |
| `cloudTrackingToggle` | `id` | 切换追更状态；不自动重试 |
| `cloudLike` | `id` | 切换本子点赞状态；结果可能带回 `liked`/`type`；不自动重试 |
| `cloudFavoriteTags` | — | 读取收藏标签 |
| `cloudUpdateFavoriteTags` | `tags`/`tagAction` | 添加或移除收藏标签；`tagAction=add\|remove` |
| `cloudCommentAdd` | `id`/`comment`/`replyTo`/`spoiler` | 发表评论或回复；不自动重试 |
| `cloudCommentDelete` | `commentId`/`albumId` | 删除自己的评论；不自动重试 |
| `search` | `query`/`type`/`page`/`order`/`time`/`category`/`subCategory`/`year`/`month` | 搜索（筛选可选） |
| `latest` | `page` | 最新更新分页列表 |
| `weekCatalog` | — | 每周必看期数与分栏目录 |
| `week` | `categoryId`/`weekType`/`page` | 某一期每周必看列表 |
| `serialization` | `date`/`serType`/`page` | 每周连载更新（日期 0 或 1–7） |
| `hotTags` | — | 官方热门标签 |
| `detail` | `id` | 查详情 |
| `download` | `ids` | 批量下载 |
| `downloadPhoto` | `id`/`photoId`/`title`/`albumTitle` | 单章下载，完成项合并进同本子书架条目 |
| `downloadCover` | `id`/`title` | 把详情页封面另存到下载目录，不写入书架 |
| `pause` | — | 暂停当前下载；保留已产生进度，可继续或取消 |
| `resume` | — | 继续暂停中的下载 |
| `cancel` | — | 取消下载，只清理当前未完成项本次新增的文件 |
| `openDir` | — | 仅把下载目录写进日志 |
| `library` | — | 书架列表，包含作者、标签、格式、大小、收藏状态与阅读进度 |
| `libraryMigrate` | — | 递归扫描当前下载目录与 `.online` 缓存，重建/补全书架索引 |
| `libraryView` | `id`/`seq` | 打开本子（图片/ZIP/PDF 使用 App 内阅读器；`seq` 用于忽略取消后的迟到事件） |
| `libraryOpen` | `id` | 用系统应用打开导出文件（PDF/ZIP） |
| `libraryDelete` | `id` | 删除本子及其文件 |
| `readerProgressGet` / `readerProgressSave` | `id`/`scope`/页码与滚动比例 | 读取或持久化本地、在线阅读进度 |
| `storageReport` | — | 统计下载内容、封面与阅读缓存，并预览重复文件和孤立缓存 |
| `storageCleanup` | `ids` | 只清理本次分析生成的候选 ID；删除前重新扫描并校验 |
| `history` | `limit` | 读取观看记录与合并后的阅读进度 |
| `historyRemove` | `id` | 删除一条观看记录 |
| `historyClear` | — | 只清空观看记录，保留收藏、进度、兴趣与下载 |
| `feed` | `reset`/`seq` | 获取持续发现流；轮换兴趣、榜单、最新、连载与随机源，候选耗尽时自动重建；登录后合并云端画像 |

### Python → JS

统一是 `window.jmOnEvent(json)`，事件类型见
[android_bridge.py 头部注释](app/src/main/python/android_bridge.py)。

---

## 本地验证

Python 回归覆盖桥接协议、下载暂停/取消、封面保存、书架打开、推荐偏好、
账号与安全边界；Edge 冒烟脚本验证页面布局和真实交互：

```powershell
$env:PYTHONDONTWRITEBYTECODE = "1"
python -m unittest discover -s tests -p "test_*.py" -v
node --check android/app/src/main/assets/app.js
Get-ChildItem tests -Filter "*.mjs" | ForEach-Object { node --check $_.FullName }
```

修改界面或交互后，可在安装了 Microsoft Edge 的 Windows 开发机运行
`tests/edge_*_smoke.mjs`。修改 Android Python 依赖后，先运行
`tools/make_android_wheels.py` 或 `tools/update_android_dependency_locks.py`
更新对应产物与锁定文件。

---

## 常见构建问题

### `buildPython` 找不到 Python

Chaquopy 需要构建机上的 Python 3.11（用于编译 `.pyc`）。`build_apk.ps1`
会优先使用 `android/.toolchain/python311`；直接调用 Gradle 时可通过项目属性
显式指定：

```powershell
gradle -p android assembleRelease -Pchaquopy.buildPython="D:\tools\python311\python.exe"
```

### 下载 Maven 依赖失败

`settings.gradle` 默认只使用 Google、Maven Central 与 Gradle Plugin Portal。
受限网络可通过 Gradle init script 配置受信任镜像后重新执行构建。

### cmdline-tools 下载链接 404

Google 的 `commandlinetools-win-<版本>_latest.zip` 文件名会变，
到 <https://developer.android.com/studio#command-line-tools-only> 取最新链接，
替换 `build_apk.ps1` 里的 `$CmdlineUrl`。

### 改了 `android_bridge.py` 里的模块导入

Chaquopy 的 `srcDir("../../core")` 是把 **`core` 目录本身**当 Python 源码根，
所以 APK 里 `jm_service` 是**顶层模块**，**不是** `core.jm_service`。
`android_bridge.py` 已做两种布局的兼容导入，新增模块时注意同样处理。

### 构建成功但 App 里提示 Python 初始化失败

App 的【运行日志】会直接显示 traceback。要看更底层的信息：

```bat
.toolchain\android-sdk\platform-tools\adb.exe logcat -s python.stdout python.stderr JMComicGUI
```
