# JM-Aimlabs Android Agent 工作说明

本文件适用于 `D:\JM\JM-Aimlabs-Android`，对应 GitHub 仓库
`wiehwj/JM-Aimlabs-Android`。不要与同级的
`D:\JM\JMComic-Crawler-Python` 混用；涉及本项目的修改、验证、提交和对话总结都
必须在本仓库完成。

## 项目目录分工

- `D:\JM\JM-Aimlabs-Android`：JM-Aimlabs Android 的正式项目；正式功能、文档、
  首页展示、构建与发布均以本目录和 `wiehwj/JM-Aimlabs-Android` 为准。
- `D:\JM\JMComic-Crawler-Python`：测试、实验和 Agent AI 沟通目录，不是 Android
  正式项目，也不是正式发版目录。
- 除非用户明确要求，不得把正式项目任务写入沟通目录，也不得用沟通目录中的测试
  产物替代本仓库的正式修改。

## 强制协作规则

1. **每轮更新对话总结。** 对话结束前，把用户的新要求、已确认决策、实际修改、
   验证结果、提交信息和未完成事项补充到本文“对话总结日志”。不得记录令牌、密码、
   Cookie、密钥或其他敏感凭据。
2. **修改后提交并推送。** 完成代码或受版本控制的文档修改后，检查
   `git status --short` 与 `git diff`，只逐文件暂存本次任务相关内容，用明确的
   `git commit -m "..."` 提交，并推送到 `origin/main`。
3. **禁止使用 `git add .`。** 不暂存、覆盖、格式化或提交其他 Agent 的未完成改动；
   当前仓库的 `preview/` 是本机未跟踪目录，除非用户明确要求，不得删除或提交。
4. **公开仓库边界。** 不提交签名密钥、口令、会话、APK、构建缓存、工具链、
   `android/signing/local.properties` 或用户数据。
5. **确认项目身份。** 修改前先核对仓库根目录与 `git remote -v`，不要在
   `JMComic-Crawler-Python` 或其他项目中执行本项目任务。

## 产品与架构

- 本项目是独立 Android 客户端，不包含桌面端或 Windows 成品。
- UI 使用 Android WebView（HTML/CSS/JavaScript），原生壳使用 Kotlin，
  业务层通过 Chaquopy 运行 Python。
- `core/` 是不依赖 UI 的共享业务内核；Android 通过
  `android/app/src/main/python/android_bridge.py` 将 JSON action/event 转为
  业务调用。
- 页面到原生的主链路是
  `app.js → Android.call(json) → MainActivity → android_bridge.py → core/`；
  返回链路是 Python 事件经 `PyEmitter` 调用 `window.jmOnEvent(json)`。

## 项目入口

- 仓库首页：`README.md`
- 项目结构：`docs/PROJECT_STRUCTURE.md`
- 开发者构建与验证：`DEVELOPING.md`
- Android 架构与排错：`android/README.md`
- 签名说明：`android/signing/README.md`
- GitHub Actions：`.github/workflows/ci.yml`

## 验证

文档修改至少检查相对链接和 `git diff --check`。涉及代码时根据修改范围至少运行：

```powershell
python -m unittest discover -s tests -p "test_*.py" -v
node --check android/app/src/main/assets/app.js
```

涉及 Android 构建、依赖、资源或签名时，按 `DEVELOPING.md` 重新构建并核对包名、
版本与签名。不要依赖测试替代真实构建验证。

## 对话总结日志

### 2026-12-24：纠正项目目录并补充文件结构介绍

- 用户要求把项目文件结构介绍上传到 GitHub 仓库主页。
- 首次处理时误用了会话默认目录 `D:\JM\JMComic-Crawler-Python`，因此相关提交没有
  出现在本项目，也未写入正确项目的 `AGENTS.md`。用户明确指出正确项目是
  `D:\JM\JM-Aimlabs-Android`。
- 已核对正确项目：GitHub 远程为 `wiehwj/JM-Aimlabs-Android`；此前仓库根目录没有
  `AGENTS.md`，本文件为本次新增。工作区已有未跟踪的 `preview/`，本次未触碰。
- 已新增 `docs/PROJECT_STRUCTURE.md`，说明目录总览、Kotlin/WebView/Python 分层、
  Android 调用链、测试工具、常见修改位置及不进入 Git 的内容。
- 已在根目录 `README.md` 增加“项目结构”章节和完整说明链接，使 GitHub 首页可直接
  看到项目组成。
- 验证：README 与项目结构文档的本地 Markdown 链接全部可解析；
  `git diff --check` 通过。本次没有修改应用代码，因此未运行代码回归或 Android
  构建。
- 提交：`1cac95b`（`docs: add Android project structure guide to homepage`）；
  本文件的建立和本条总结单独提交。
- 误提交清理：已在 `D:\JM\JMComic-Crawler-Python` 使用普通 revert 撤销
  `b7962d6`、`0ade36b`、`119facc` 三个提交，对应回退提交为 `c14f688`、
  `65175c0`、`750a659`；随后以 `5f86a36` 记录本次纠正并推送。该仓库内另一份
  未提交技术说明未被触碰。本项目结构文档与对话日志只保留在
  `JM-Aimlabs-Android`。
- 未完成事项：无。

### 2026-12-24：确认正式项目与测试沟通目录

- 用户明确确认：本目录 `D:\JM\JM-Aimlabs-Android` 是项目的正式版；
  `D:\JM\JMComic-Crawler-Python` 是测试和与 Agent AI 沟通的地方。
- 已在本文件顶部新增“项目目录分工”，明确本仓库承担正式功能、文档、首页、
  构建和发布，测试沟通目录不能作为正式项目替代。
- 本轮只更新协作说明；没有修改应用代码，也没有触碰未跟踪的 `preview/`。
- 提交：本条总结单独提交并推送到 `origin/main`。
