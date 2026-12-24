# 开发者说明

普通用户不需要阅读本文件。直接在
[Releases](https://github.com/wiehwj/JM-Aimlabs-Android/releases/latest)
下载 Android APK 即可安装使用。

本文档面向需要修改源码、重新构建或运行测试的开发者。构建脚本运行在开发机上，
产物只有 Android APK，不提供 Windows 或桌面应用。

## 构建 Android APK

仓库不提交签名密钥、APK、构建缓存或本机工具链。

1. 准备一个新的 Android release keystore，放在仓库目录之外。
2. 复制 `android/signing/local.properties.example` 为被忽略的
   `android/signing/local.properties`，填写 keystore 绝对路径、口令和 alias。
3. 执行：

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
响应式布局检查。

## 项目结构

```text
android/      Android 工程、Kotlin 壳、WebView UI、Python 桥接和依赖锁
core/         与平台无关的阅读、账号、书架、推荐和下载业务内核
tests/        Python 回归与 Edge 交互烟测
tools/        Android wheel 与依赖锁生成工具
```

Android 架构、协议和排错说明见 [android/README.md](android/README.md)。
