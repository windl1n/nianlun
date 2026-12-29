# 年轮开发进度

> 截至 2026 年 12 月 16 日的开发记录。下方的完成状态、路径和待办以当时环境为准。当前维护流程见[开发文档](../docs/README.md)。

**2026 年 12 月 16 日**　使用者确认试用版 P0（Android 真机、七牛云 S3、Google Drive）已完成，P1（日常使用、手机 PWA）持续验证中。正式签名的安装测试包已在使用者手机上安装成功。新包名下的 Google 授权和正式站点仍需单独验证。首发安排见[发布准备](../docs/development/release.md)。

| 阶段 | 开发状态 | 当时列出的外部实测项 |
| --- | --- | --- |
| 一 · 可靠记录 | Web 加 Android 模拟器强停冷启动、系统文件互导通过 | Android 真机断网、强停、跨端文件 |
| 二 · 日常使用 | 浏览器对账和旧格式迁移通过，模拟器多遍进度、偏好恢复通过 | 一周试用反馈、Android 真机 |
| 三 · 首版 | Web 覆盖 26 个场景，Android 模拟器已交叉验证。Windows PWA 安装通过，已备手动工作流 | 实体设备、手机安装式 PWA、安装后升级、授权后的实际分发 |
| 四 · Drive | 双端授权与同步已实现，模拟服务对账通过 | 专用测试账户、同一 Cloud 项目两端 OAuth、双端实测 |
| 0.5.0 · Nix 与 S3 | Nix 本机网页、运行时 Google 配置、MinIO 双向同步、流水搜索与历史补记通过 | 托管 S3、真实 Google 授权和 Android 实机 |
| 0.5.1 · 同步方式与凭据 | [自动与手动同步、本机加密保存、覆盖升级](acceptance/0.5.1.md)通过 | 原手机安装器、真实 Google 授权、七牛签名读写 |
| 0.5.2 · 周表进度与主题 | [手机进度、完成活动、滚轮、主题、默认筛选与顶栏状态](acceptance/0.5.2.md) | 手机实际触感、安装器更新、已授权账号与私有桶 |

## 0.5.1 · 减少 Google Drive 重复授权（2026-12-14）

原先网页最多 55 分钟、Android 固定 45 分钟的限制已取消。详见[两端的恢复流程](https://github.com/windl1n/nianlun/blob/a0b6f2ec683bf13dd915c6fb761b15366e162562/docs/Google-Drive.md#用户如何控制同步)。

- [x] Android 在同步遇到令牌失效或自动模式下重启时，优先通过 [AuthorizationClient](https://developer.android.com/identity/authorization) 获取已有授权，避免每次都强制选账号。仅在系统要求交互时提示用户操作。
- [x] 网页和 GitHub Pages 沿用 [Google 网页令牌模式](https://developers.google.com/identity/oauth2/web/guides/use-token-model)。过期时保留待同步状态，让用户一次点击发起续期，避免重复选账号。客户端不保存刷新令牌或客户端密钥。
- [ ] 使用真实测试账号验收过期、刷新或重启、撤权、换账号、主动断开和离线补传。恢复前先校验账号归属，账号不符时禁止读写手记。主动断开后不自动重连，失败时保留本地记录，重试不产生重复记录。

## 检查点 0 · 2026-12-13

- 已读 START、README、需求、计划与原型。初始本地提交 `579d811`，未设远程。原型保持独立。
- `npm ci --prefix reference`、`npm run --prefix reference check`、`npm test --prefix reference` 在本机 Chrome 通过，覆盖原型 8 组测试。
- `npm run --prefix reference reproduce` 观察到跨周仍归旧日、失败后仍报成功、两个标签页写入只剩最后一笔。正式端尚未复测。
- 项目隔离环境使用 Node 24.24.0，并计划安装 Android SDK。
- 下一步先实现版本化实体、导入校验、IndexedDB 和原生 SQLite 事务，完成空白手记记录闭环。

## 检查点 1 · 本地数据层

- 建立 Vue 3、TypeScript、Vite、Capacitor 9 工程。隔离 Node 24.24.0、npm 11.21.3、Android 平台 37.0、Build Tools 36/37、Gradle 9.8.2。测试包名暂用 `app.nianlun.trial`。
- `. ./scripts/env.ps1` 后 `npm run build` 通过。当前只含数据层启动入口，还没有可试用界面。`npm test` 6/6 通过，包含模拟 IndexedDB 并发、故障、回滚、撤销和 v1→v2 迁移。迁移测试发现并修复旧来源内部标识问题。
- Android 已实现 SQLite 事务与系统文件导出。Gradle 依赖解析通过。首轮 Android 单测因 IDE 的 JBR 缺 jlink 未进入测试，正在改用完整的隔离 JDK。未连接 ADB 设备。
- 下一步重跑 SQLite 测试，迁移记录页与弹窗，使用真实浏览器 IndexedDB 和离线缓存复测。

## 检查点 2 · 阶段一可自动执行的验收

- 基于数据层提交 `0b1b156`。Vue 界面已接入记录、分类、活动、滚轮、周矩阵、连续流水、修改、撤销、导入预览、本机副本、示例隔离与 PWA 缓存。绘图与状态功能同步迁入，筛选面板及系统对账留给后续检查点。
- `. ./scripts/env.ps1` 后 `npm run build`、`npm test`（6 个单测）和 `npm run test:e2e -- reliability`（6 个 Chrome 用例）通过。包含真实 IndexedDB、模拟跨周时间和写入异常、并发标签页、离线关页新开和两份浏览器资料之间转移 40 分钟。浏览器断网由 Playwright 控制。
- `npm run android:debug` 生成 0.1.0 调试 APK。API 37、Corretto 21.0.13.1、Gradle 9.8.2。SDK Build Tools 37 `apksigner verify --verbose` 验签通过。Robolectric API 35 原生 SQLite 两用例通过，包括过期写入、重开与回滚。解决了 JBR 缺少 jlink、模拟测试缓存路径过长和绘图模块导入遗漏。
- `adb devices -l` 未见设备。Android 断网强停、输入法、返回键、系统文件选择及实际双端互导未验收，已通知。未推送、未发布。
- 下一步用七笔 130 分钟与月度补录 40 分钟完成日常对账和交互复测。

## 检查点 3 · 阶段二日常对账

- 基于 `104779b`。活动状态、搜索、分类创建及改名、按活动覆盖单位、跨月沿用、进度修正、重新开始、月补录与月轮接入完毕。
- `npm test` 11/11，`npm run test:e2e -- daily legacy` 6/6。七笔 130 分钟，练琴 90、两集 40，后补第 7 集仍在第 8 集。加月补录后月 170、逐日和周 130。独立 Chrome 也从原型实际下载完整 v1 文件，在正式库恢复，转出 v2 后逐条比较一致。
- [一周体验与真机表](../docs/development/field-testing.md) 留待实际填写，未把模拟测试计为试用。
- 下一步核对九项偏好、统计筛选、四视图、26 项验收、离线更新和发布准备。

## 检查点 4 · 阶段三统计、交互与离线更新

- 以 `c6a2baa` 为起点，接入跨分类与单项的筛选、组合管理、九项统计显示偏好。修复「未分类」改名后再建默认活动会覆盖原分类的边界问题。
- `npm run build` 后，`npm run test:e2e -- filters preferences` 4/4、`-- rings` 5/5、`-- offline surfaces` 11/11。检查实际 SVG 的满刻度、半格、跨年周、闰日、星轨角度与删除空值。两个子路径均通过测试站点模拟换版、离线路由、保留 IndexedDB 与继续写入测试。
- Chrome 7 个宽度（320–1440）和深浅主题自动检查，人工看了窄屏首屏、示例、录入与月轮。触摸模拟跨 39 天，首批 10 天，后续无重复。设置环境变量 `NIANLUN_REVIEW=1` 可输出 `artifacts/review` 截图。未将浏览器触摸当作 Android 实机。宿主未提供可用硬件加速，Android 模拟器 37 软件模式启动失败，继续排查。
- 下一步完成 Android Lint、打包与手动发布配置，补齐首版验收表，再进入 Drive。

## 检查点 5 · WebView 与 Android 35 模拟器交叉验证

- 使用模拟器 37、AOSP 35 x86_64、WebView 124，命名 `nianlun_qa`。详见 `tests/android`，仅允许该名称与专用模拟端口。测试截图在本地 `artifacts/avd`，不随包或 Git 分发。
- 修复旧版 WebView 将固定导航放到长页底部的布局问题。保留容器查询，改成内部滚动。修复缺少读取网络状态权限导致无默认网络时 WebView 仍报告在线。清除模板共享路径和占位图，加入 Android 自动备份排除配置。Lint 修复后通过，剩余依赖和生成资源提示待复查。未签名 Release 构建通过。
- `npm run build`、`npm run test:e2e` 32 项通过，`npm run android:debug` 通过。`node tests/android/record.mjs` 通过飞行模式、无默认网络、两次 20 分钟、SQLite 强停冷开、系统键盘显示、返回、四图总量和滚动。键盘为模拟器英文布局，中文为自动填入，未验证中文输入法。
- `node tests/android/transfer.mjs` 使用系统 DocumentsUI 保存和打开文件。模拟器 40 分钟导入全新 Chrome，网页补 10 分钟、有效度 0.8 和偏好再传回。重新导出的实体、版本一致，恢复导入前副本回到 40。已修正测试脚本曾误取同目录旧导出的问题。仅为 Android 模拟器与 Chrome，真机仍待验。
- 下一步本地检查静态发布目录、工作流和 APK 版本一致性，维护验收记录，再做 Drive。

## 检查点 6 · 阶段三本地验收与发布准备

- 参考 [26 项矩阵](acceptance/matrix.md)、[发布准备](../docs/development/release.md)、[更新说明](../CHANGELOG.md)。0.3.0 统一由 package.json 定版本。新增第三方声明、静态白名单与离线散列校验。GitHub Actions 仅手动触发，使用固定提交版本。尚未运行 GitHub Actions，无远程和外部发布。
- `npm run check` 通过 11 单测、32 浏览器用例。`npm run android:candidate` 通过，未签名候选 APK 的 SHA-256 开头为 `041a6544`，调试 APK 为 `4c478340`。Debug 和 Release Lint 均报告 0 错误、2 警告（Gradle 可更新、生成的 Cordova config.xml 静态未引用）。另有 Gradle 弃用提示。两个动作文件通过 `actionlint 1.7.12` 静态检查。
- 模拟器升级试用包 0.1.0 → 0.3.0 后保留 40 分钟。增加旧格式多遍进度、修正、组合、月补、有效度、显示偏好往返，实体逐项一致。无真机或 Google 授权，继续做独立可验证部分。
- 下一步先做矢量版本合并测试，再接入 Google Drive 双端授权与前台同步。

## 检查点 7 · 阶段四合并内核

- 基于 `96bfbd5`。实现按实体的版本向量、每个安装实例独立写自己的云文件、先本地事务再上传、断开保留归属、显式冲突决策及同名消歧。文件导入轮换写入实例并断开当前关联，保留账号限制。此时还没有连接真实 Drive。
- `npm run typecheck` 和 `npm test` 22 项通过。其中 11 个模拟同步测试覆盖两端并发、三端选择、时钟、删除与旧文件、重开轮次、名称重复、错误账号、响应丢失、取消和同步期间继续写入。图标工具 sharp 升级到 0.35.6 后 `npm run icons` 成功，`npm audit` 返回 0 条。
- 下一步接入 Drive API、授权提示与 Android 原生 Google Identity，并在模拟接口和实际端上分开验证。

## 检查点 8 · 阶段四接口与模拟验证

- 基于 `3c173fb`。Google Identity Web Token Client 和 Android Play 服务 AuthorizationClient 22.0.0 已接入，授权前不读云文件，账号确认、前台同步、网络恢复、冲突选择、断开与重新授权在设置中操作。Drive v3 appDataFolder 读写支持分页、会话内版本缓存和大小分流。
- [Drive 接入和真实环境检查](https://github.com/windl1n/nianlun/blob/a0b6f2ec683bf13dd915c6fb761b15366e162562/docs/Google-Drive.md)。`npm test` 34/34，`npm run test:e2e -- drive` 4/4。模拟器与 Chrome 运行 `node tests/android/cloud.mjs` 和 `node tests/android/no-play.mjs`。SQLite 和 IndexedDB 两端用模拟服务得到 40 → 80 → 40，处理冲突、删除和断开冷重启，没有 Play 服务也可继续记录。真实账号和真机仍待验。
- 下一步检查边界与模拟器交互覆盖，整理 README，统一升至 0.4.0 试用版本，完整重建并复查。

## 检查点 9 · 离线更新与双端交互

- 基于 `6de5881`。独立 Android 测试包只使用 `app.nianlun.trial.uitest`。运行 `npm run android:ui` 后 `npm run test:avd:ui`。原 19 个用例已分批通过。WebView 冷启动后去掉测试器多余的立即重载，改用 CDP 发送触摸事件。另跑 `npm run test:avd:reload` 重载 20 次，周合计不变。未在真机验证。增加启动读取过慢时安全重新打开的入口。
- 自动合并默认分类的创建时刻差异、筛选顺序差异，保留改名冲突。长名称加序号时不截断完整字符。36 项单测通过。首轮 `npm run check` 包含 39 个浏览器用例。扩展精确对账后 `npm run test:e2e -- daily` 6 项通过，核对 60 × 0.8 + 30 × 1.2 + 40 以及两笔 20 的修改与撤销。
- 新版资源逐项校验 SHA-256，验证完整性后才就绪。补充浏览器安装入口、另一标签草稿、混合版本回退、资源缺失检测与修复。`npm run build` 后 `npm run test:e2e -- offline` 4 项通过。Chrome 在 Windows 沙箱长临时路径报 CacheStorage.open 内部错误，短路径下 `npm run test:install` 通过，收到可信事件，未实际安装。
- 下一步追踪 `.tools/matrix10.log` 的 20 项模拟器回归，复审同步冲突与原生构建，整理版本、说明与交付物。

## 检查点 10 · 完整性、长时间记录与原生交互

- 基于 `dba8d42`。模拟器 `npm run test:avd:ui` 20 项通过，覆盖三活动精确对账、两笔练琴 40/36 改为 30/26 和撤销。更新 [验收矩阵](acceptance/matrix.md)。新增的滚轮手势和十年数据用例在模拟器分组通过。十年样本导出 7,305 笔，旧记录和所有版本逐项相等。
- 两端新增备份文件和同步内容校验、UTF-8 严格解码、受损文件拒绝及旧文件提示。细化同一活动不同遍的冲突选择。 `npm run check` 通过 37 项单测和 44 个浏览器用例。另把 7,304 笔大样本和矮横屏加入回归，已分别通过。待合并总跑。
- `npm run test:avd:display` 在模拟器深色 130% 字号、横竖屏转换后复核 8 个画面，未提交草稿保留。修复矮横屏保存按钮难以触达。测试后已恢复系统设置。
- 构建自动检查 APK 版本、权限、文件对齐、静态资源和调试签名。`npm run android:candidate` 0 错误，2 条 Lint 提示。调试证书只签临时副本，压缩版强停启动读取 40 分钟、进入图表与设置通过。0.3.0 名称的本地中间产物在开发期间重建过，请按新的版本号和校验文件试用。
- 下一步统一版本至 0.4.0，核对干净源码构建、跨端文件和同步模拟回归。没有真机或 Google 真实测试凭据，不能标为通过。

## 检查点 11 · 0.4.0 与跨浏览器问题定位

- 基于 `26feebf`。版本码 4，构建检查额外排除工程命令。更新 [使用说明](../README.md)、[工程与验证](../docs/development/testing.md) 和本机 Web 归档命令。调整前 `npm run check` 通过 37 项单测与 46 条 Chrome 用例，`npm run test:install` 在独立资料中收到可信的安装事件。未在系统实际安装。两份手动工作流经 actionlint 1.7.12 检查。
- 模拟器覆盖升级到 0.4.0，试用包 `npm run test:avd` 通过。旧版保留 40 分钟，系统文件互导及恢复一致。一次模拟同步断开后的启动超过 8 秒，稍后自行恢复。单独重跑通过。UiAutomation 进程多次采集失败后改用独立画面对比。用 `npm run test:avd:cold` 核对 20 次模拟器进程重启。事后复核发现前 10 次误比对了加载画面，结果作废。后 10 次备注、时长及断开状态不变。见检查点 14 的修正和重跑。
- 扩展 Firefox 和 WebKit。发现 WebKit 在首次安装时已暴露控制器，修正了误提示更新。Playwright 路由在 WebKit 受控页面未能隔离 Google 授权脚本。该轮使用空白资料和虚构客户端，出现授权页请求，没有登录、授权或上传。现改用回环地址模拟服务，测试站点另设限制外部脚本与网络的策略。WebKit 子集 `npm run test:engines -- --project=webkit drive offline legacy scale` 中 4 项登录与同步模拟、4 项离线、1 项跨月通过，旧版和大样本导入仍超时。
- 下一步调整 Web 本地批量写入。Windows 版 Playwright WebKit 逐条写 200 笔约 3 秒，批次内 Promise 并发仍慢。工作区 `src/storage/indexed.ts` 尚在试验。待核验旧库、回滚与全部浏览器和 Android 包，重新校验 0.4.0 产物。真实 Drive、实体设备和外部发布仍未验收。

## 检查点 12 · 网页存储升级和大手记

- 基于 `19ecf8d`。IndexedDB 2 按稳定键分组，保存旧版账号归属、修订、手记和恢复副本。JSON 格式仍是 2。见 [升级测试准备](../docs/development/testing.md#从-030-升级)。旧库第七组写入中断后可重开并重试，已验证独立事务回滚、同组多窗口编辑、删除与条数检查。旧程序不能打开升级后的数据库。
- 在 Windows Playwright WebKit，旧式 2,600 笔手记和十年 7,304 笔样本均通过。修复只产生 input 事件的日期控件，提示统计偏好已提交，网页在本机写入未完成时向浏览器请求关闭警告。浏览器和操作系统可能忽略警告，请在显示成功后再关闭。
- 限定 Vitest 到 `tests/unit`，避免扫描本机归档。Zod 使用不试探动态执行的解释模式。Chrome `npm run check` 通过 40 项单测和 47 个浏览器用例，`npm run test:install` 可信提示通过。用 `96bfbd5` 真实历史 Web 构建跑 `npm run test:upgrade`，同源界面升级后断网 40 → 60，原有实体与版本未变。Firefox 与 WebKit 迁移和模拟 Drive 共 10 条通过。Windows SDK 安装命令已更新，工作流经 actionlint 复查。
- 下一步核对 `.tools/final6-engines.log` 和 `.tools/final6-matrix.log`，再运行独立压缩版、空白录入和跨端文件复测。API 35 SwiftShader 模拟器 2 次点击超过 8 秒，一帧有约 8.5 秒耗在发出绘制命令至交换缓冲之间。需复测硬件渲染。已申请下载同一 SDK 下的 API 37.0 AOSP 模拟镜像。待从本提交的干净源码重构建并更新最终试用文件。仍无外部授权账号和真机。

## 检查点 13 · Android 首次读取与跨系统打包

- 基于 `fe72724`。Windows 的 Playwright Firefox 和 WebKit 共 90 项通过。干净源码归档的 `npm ci`、`npm run check`、安装事件、历史升级、候选和调试构建通过。对比发现 Git 在归档时将图标 SVG 转为 CRLF，导致安装包内的图标和网页缓存摘要不一致。固定相关文件换行，待重新逐项比对。
- 同一 API 35 模拟器在原超时限制下 `npm run test:avd:ui` 23 项通过，空白离线强停与深色 130% 旋转也通过。随后调试工具连续重载 WebView 曾停在打开中，同一页面另发读取在 3 ms 返回，点重新打开有原 40 分钟。该场景与 Android 进程冷启动分开统计。
- 调整原生首次读取的回调顺序，首次请求仍未返回时，3.5 秒后仅用原初始化标识补读一次。写操作不自动重发，明确错误保留。类型检查和 `npm test` 42 项通过。重建 `npm run android:ui` 后在 API 35 运行 `npm run test:avd:reload`，20 次正常重载最慢 326 ms，额外注入一次回调丢失，约 4 秒自动恢复，未发起写入。
- 下一步核对 `.tools/hardware7-matrix.log` 及 `.tools/final7-*.log`，完成最新包的试用、重启、跨端和压缩版复核，切到已隔离创建的 AOSP API 37 模拟器复测。重新从本次 Git 归档构建并逐文件核对，保留外部待验项。

## 检查点 14 · 独立安装与进程冷启动

- 基于 `279b5a4`。在本机 Windows 经过单独授权，使用 Chrome 158 和隔离资料测试真实 PWA 安装。已定位根目录应用标识与项目路径冲突，清单改用构建时的绝对路径，自动检查改读 Chrome 解析的 `Page.getAppId`。先试验的两个请求未能安装，后续一次注册成功但默认进入标签页，完整重跑在临时应用中选择独立窗口后通过。关浏览器和服务器，离线重开后 20 → 40，再开保留两笔。注册和临时资料已清理。没有操作个人浏览器资料或公开站点。
- `npm run test:restart` 用真实的独立进程和停止的本地站点。Chrome、Playwright Firefox、WebKit 分别通过首次加载和两次断服重开。Firefox 导航自动发现新版本时会先显示立即更新，测试改为同时识别两种入口，离线子集连续 3 轮 12 条通过。修正 PWA 标识后 `npm run check` 通过 42 个单测、47 个 Chrome 用例和 `npm run test:install`。
- 纠正检查点 11。旧的前 10 张参考图实际是打开中，已作废。强停基准图必须包含日期、文字、40 分钟单元格，检验旧加载图三个计数都为 0。当前 API 35 和 37 均通过新的 20 次强停测试、系统文件往返和模拟网盘 40 → 80 → 40。API 35 的完整 23 项界面、深色大字横竖屏、空白强停、重载、回调丢失与压缩版通过。深色测试改为先停止独立包再调整系统设置，避免 AOSP 同时重建界面丢失启动等待信号。
- API 37（1080 × 2220、440 dpi、WebView 145）看到系统时钟紧贴图标。实测 WebView 顶部安全距离 24 CSS px，图标上缘 10 px。下一步修正页面安全区域并复核新 APK，重新跑三个浏览器和干净构建。专用端口 5077 当前为 `nianlun_qa37`，需在测试进程设 `NIANLUN_AVD_API=37`。未获真实账号和实体机，保留验收空项。

## 检查点 15 · 安全区和小屏首屏

- 基于 `c3fa158`。去掉全屏覆盖视口选项，由原生插件统一预留系统栏。API 37 的 392 × 807 页面变为 392 × 735，上下栏不再遮挡标志和导航。实测空白飞行模式新录、系统键盘、强停、130% 字号深色、横竖屏和 20 次重载通过，额外截留的回调由一次自动补读恢复。新增系统栏与控件边界检查。
- 保留居中悬浮加号，手机首次使用减少重复入口，矮屏提示和示例入口分列两侧，流水末尾文字靠左。新用例逐项检查七种手机尺寸，另做截图复审。更新 [复测方法](../docs/development/testing.md)。此前经授权的 Windows 安装检查针对 `c3fa158`。后续仅调整了视口与空白页布局，未再次注册系统应用。
- 当前 `npm run check` 42 个单测、48 个 Chrome 用例通过。安装提示、独立进程断服重启与 `96bfbd5` 历史升级通过。重新运行 `./scripts/web/archive.ps1`、`npm run android:candidate`、`npm run android:debug` 成功。后续核对 `.tools/s11-37-matrix.log` 和 `.tools/s11-engines.log`，用最新 APK 在两台模拟器复验，导出本次源码到独立目录比对产物。仍未在实体机、真实 OAuth 和生产站点上验证。

## 检查点 16 · 交叉复验与视觉对照

- 应用源码为 `ffc69d4`。由该提交导出独立目录，从 `npm ci` 开始验证 `npm run check`、安装提示、断服重开、历史升级、两种 Android 构建和网页打包。相同本机环境、同一调试证书下，新旧目录的 Web ZIP 和两个 APK 分别逐字节相同。
- WebKit 遇到一次系统随机分配的受限端口 6666，测试服务改在本机动态高端口监听。更新后的 `npm run test:e2e` 48 项、`npm run test:engines -- --workers=2` 92 项通过。三种引擎均再做了一次断服后独立启动两轮。安装条件、未注册状态和历史升级通过，未重复系统安装。早期 WebKit 请求公开授权页的情况和隔离改动见 [同步说明](https://github.com/windl1n/nianlun/blob/a0b6f2ec683bf13dd915c6fb761b15366e162562/docs/Google-Drive.md)。
- 新增 `npm run review`，检查 86 张新截图与尺寸，生成 `artifacts/review/index.html`。逐次加载 70 种页面与宽度组合，另查 16 个原图入口，在 320 和 1410 像素视口复看对照页。
- API 37 已复验离线空白录入、文件往返、无 Play 服务、模拟同步、深色横竖屏、重载、压缩构建。第一次 23 项界面中，跨月测试有一次等待 20 分钟按钮超时，未查明具体原因。相关用例重跑 6 次通过，加上失败截图与状态采集后全套 23 项通过。一次冷启动测试中 ADB 截屏等待超时 15 秒，该轮不计。独立重跑 20 次进程切换和校验均通过。
- 下一步在专用 `nianlun_qa` AOSP 35 再跑调试包及独立包，复核本地清单和校验值。原型保持独立。尚无实体设备和真实 OAuth 测试条件，没有远程操作。

## 检查点 17 · 试用入口、矮窗口与跨窗口导入

- 基于 `00a924d`。原预览命令在本机先监听 IPv6 回环地址，Chrome 连接失败。Vite 改为只绑定 IPv4 回环且预览端口固定，`npm run preview` 后仍使用 `http://localhost:4173/nianlun/`。已解压前一版 Web ZIP 复验访问与断网刷新，增加 `npm run test:preview`。无脚本对照页也出现了第三方请求，应用源码和静态包没有对应引用。
- 补充真实 IndexedDB 跨窗口导入测试。确认另一处新增后旧预览不能覆盖、导入后旧草稿不能混写、在事务最后一步故障后重开仍可完整恢复当前库及副本。
- `ffc69d4` 在 API 35 完成覆盖安装、系统文件互导、模拟同步、20 次强停、压缩版及 23 个界面用例。复看横屏截图发现中间的周表格子被加号遮挡，还有一张录入图截在旋转过渡帧，后者作废。手机竖屏给加号及底栏留出空间，640 px 以内且高度不超过 520 px 的窗口改用顶部「记一笔」。调整 35 的强停截图裁剪位置，仍覆盖整个周表的记录和总计。
- 新版 `npm run check` 42 项单测和 53 个 Chrome 场景通过。Firefox 和 WebKit 的布局、导入子集共 30 项通过。新增滚动停稳后的点击检查，显式等待滚动事件再检查加号。重新运行 `npm run review` 生成 91 张图，70 种选项和 21 个单独图入口通过。API 35 新版独立包的空白离线录入、大字深色、横竖屏点击及 20 次重载通过。横屏图右半区按钮颜色占比 4.99%，旧过渡帧为 0。已复看新图。
- 下一步核对 `.tools/s14-*.log`，全量跑浏览器和两台模拟器的新包复验，按本次提交重建并核对三份产物。正式发布、真机与真实 Drive 仍未实测。

## 检查点 18 · 归档核对与手机触摸复验

- 应用提交 `73dfd2b`。从本地 Git 独立导出，依次跑 `npm ci`、`npm run check`、预览、安装提示、断服重开、0.3.0 网页升级、Web 归档以及两种 Android 构建。在相同构建环境使用同一调试证书，两个 APK 和 Web ZIP 对比 SHA-256 及内部每个条目均一致。修正网页打包脚本改变调用端 Android 环境变量的问题，验证两种 Node 路径下输出一致。见 [验收和摘要](acceptance/0.4.0.md)。
- 除默认路径，另验 `/`、`/my-journal/`、`/trials/nianlun.v4/` 下的安装标识、离线补记和路由刷新。未重复注册 Windows 系统应用。Chrome 53 项、Firefox 和 WebKit 共 102 项通过。另验本机视觉对照页 70 种组合和 21 张单独原图的解码。
- API 35 试用包的断网、系统文件、模拟同步、无 Play 服务、20 次强停和压缩副本通过。独立包重载与大字横竖屏复验通过。首次界面复验 22/23，滑动脚本起点落在底栏。改为先验证起点属于可见流水，检查滚动距离、按钮隐藏和恢复，Chrome 和 API 35 各连续通过 3 次。该轮空手记边界用例用时 51.7 秒，前后有系统和应用绘制延迟，单独复测 3 次通过。更新后的 `npm run test:avd:ui` 全套 23 项均通过。
- 正在单独整理虚构备份、64 MiB 浏览器导入检查。接续最新工作区后复测 Chrome，并在 `nianlun_qa37` 上复跑当前包。没有实体设备、真实 OAuth 或 GitHub 执行结果。仓库保持本地。

## 检查点 19 · 本地试用交付

- 基于 `4c265a2`，本次仅改文档、测试和开发工具。应用仍对应 `73dfd2b`，三份安装或静态文件的大小和 SHA-256 已重新核对。查看 [本地验收与校验值](acceptance/0.4.0.md)、[试用步骤](../README.md) 和 [隐私说明草案](../docs/guide/privacy.md)。两份手动工作流通过 actionlint 1.7.12。未配置 Git 远程地址，未发布。
- `node scripts/qa/samples.mjs` 从 3 个真实浏览器场景保存 4 份虚构样本到 `artifacts/samples/`。`node tests/pwa/samples.mjs --limits` 逐份在空白 Chrome 资料里离线恢复，核对周月、有效度和原型年总量，导出后逐项核对版本。空格填充 JSON 正好 64 MiB 时可以导入，多 1 字节被拒绝，恢复副本保留。详见 [复现说明](../docs/development/testing.md#恢复样本与导入上限)。
- `npm run typecheck` 和 Prettier 检查通过。`npm test` 42 项、`npm run test:e2e -- --workers=2` 53 项通过。新 PowerShell 忘记设浏览器路径时 102 项未启动，现有环境脚本会识别本地缓存并保留显式设置。Windows 沙箱又有 51 项 Firefox 新建页面失败，改短临时目录仍复现，原因未定。沙箱外临时资料 `npm run test:engines -- --workers=2` 共 102 项通过。复核日志在 `.tools/s16-*.log` 和 `.tools/s18-engines.log`。
- API 37 已通过 23 项 UI，普通调试包的离线与文件互导、模拟同步、无 Play 服务、20 次强停、压缩包临时调试副本和独立测试包的空白录入、大字深色与旋转、20 次重载均通过。另测首次回调丢失，4,106 ms 后自动补读恢复。人工复看横屏截图。已还原临时设置、退出两台模拟器并关闭空闲的 5077 专用 ADB 服务。之前授权的 Windows 独立安装验证已清理，未再次安装。
- 恢复工作时先看本页首表。无外部条件时，本地验证范围已完成。具备专用实体设备后按 [真机记录表](../docs/development/field-testing.md) 验证并收集七天反馈。真实同步还需同一项目的 Web 和 Android OAuth、Drive API、Play 服务与测试账号，按 [Google Drive 实测清单](https://github.com/windl1n/nianlun/blob/a0b6f2ec683bf13dd915c6fb761b15366e162562/docs/Google-Drive.md) 记录结果。正式签名、许可和对外发布须另行确认。

## 检查点 20 · 全历史差异检查

- `1a47d23` 当前树的 `git fsck --full`、14 份 Markdown 的 97 处本地链接、3 个构建文件的校验值和 4 份恢复样本均已核对。对初始提交运行 `git diff --check 579d811` 发现 Android 工程模板遗留一处空行尾随空格。已去掉该处空格。与 `73dfd2b` 对比，应用代码未变，Android 目录按行尾空格忽略后完全一致。
- 在现有目录重复 `npm run android:candidate`、`npm run android:debug`，两份输出与已实测文件摘要相同。Gradle 复用了既有任务结果。继续从本次提交单独导出 `.tools/c20src`，从零生成构建目录再核对文件，保持外部验收项待实测。

## 检查点 21 · 最终源码复核

- 可从本地提交 `a7347e7` 重建本轮试用文件。重新导出到独立的 `.tools/c20src`，执行 `npm ci`、`npm run check`、`npm run test:preview`、`./scripts/web/archive.ps1`、`npm run android:candidate`、`npm run android:debug`、`node scripts/qa/samples.mjs` 和 `node tests/pwa/samples.mjs --limits`，全部通过。候选包的 215 个 Gradle 任务均重新执行，SQLite 2 项通过。两份 Lint 报告各 0 错误、1 个生成配置未引用警告。日志见 `.tools/c20src-*.log`。
- 三份构建的 SHA-256 分别与已验文件一致。逐项核对两种 APK 与两端静态资源，差异为零。原型自 `579d811` 未改动。见 [本地验收报告](acceptance/0.4.0.md) 和检查点 19 的真机、账号、七日试用与发布前待办。未获取外部验收结果，未推送或发布。

## 检查点 22 · 2026-12-13 手机加号与底栏

- 应用提交 `4123e03`。390 × 844 复现 0.4.0 的加号与底栏重叠 21 像素，三个入口高度不齐。0.4.1 恢复原型的 54 像素直径、14 像素间隔和 65 像素底栏，另计底部安全区。移除记录页裁切和中间入口的单独偏移，列表末尾留出可滚动的空间。保留矮窗口顶部录入，调整极窄空白页。
- `npm run build`、`npm test`、`npm run test:e2e -- --workers=2`、`npm run test:engines -- --workers=2` 通过。单测 42 项、Chrome 54 项、Firefox 和 WebKit 共 102 项。另跑 `npm run review`，生成 91 张截图，复查手机与桌面预览和两台模拟器截图。内置浏览器已通过应用内更新，确认离线资源就绪，留下记录页手机预览。本机服务仍用 [4173 入口](http://localhost:4173/nianlun/)，停止后可按 [README](../README.md#开始使用) 重新启动。
- `npm run test:upgrade` 与 `npm run test:upgrade -- .tools/c20src/dist 0.4.0` 均通过。0.4.0 升级实测含带记录的手机窗口，离线刷新后加号间距保持 14 像素。`npm run test:restart` 和 `npm run test:install` 通过，本版仅检查安装条件，未重新注册到系统。
- `./scripts/web/archive.ps1`、`npm run android:candidate`、`npm run android:debug`、`npm run android:ui` 通过。专用 API 35 和 37 模拟器分别执行 `npm run test:avd:ui -- --grep 手指翻阅`、`npm run test:avd:fresh`、`npm run test:avd:display`。普通试用包从 0.4.0 覆盖升级后运行 `node tests/android/record.mjs`，两台均保留原有 40 分钟，强停离线重开通过。本轮只复验相关 Android 场景。两台已退出，空闲的 5077 专用 ADB 服务已关闭。
- [0.4.1 试用文件与核验结果](acceptance/0.4.1.md)，日志在 `.tools/fab-*.log`。下一步在实体手机和安装式 PWA 上检查手势区、滚动补记和离线更新，仍需一周反馈与真实 Google 账号联调。当前工作区已有上游跟踪配置，本轮只保留本地提交，未推送或发布。

## 检查点 23 · 2026-12-14 Nix、Google Drive、S3 和日常记录

- 基于 `fc3970f`。在项目目录执行 `nix run .` 打开[年轮](http://localhost:4173/nianlun/)。[同步直达](http://localhost:4173/nianlun/#/settings/sync) 可设置公开 Google Web 客户端 ID 或连接私有 S3 桶。加入确认前备份、重连提示和可复制的 CORS 配置。
- 周表月份可跳转日期，历史周支持补记。流水支持跨年、多词、日期和月度补录检索。小屏撤销提示移入顶栏。
- [0.5.0 验收方法与结果](acceptance/0.5.0.md) 包含 flake、三种浏览器引擎、旧版离线升级、恢复边界和真实 MinIO 测试。下一步在具备测试账号与实体设备后按 [Google Drive](https://github.com/windl1n/nianlun/blob/a0b6f2ec683bf13dd915c6fb761b15366e162562/docs/Google-Drive.md)、[S3](../docs/guide/s3.md) 和[真机清单](../docs/development/field-testing.md) 补充外部验证。

## 检查点 24 · 2026-12-14 Google 一键授权

- 网页默认使用年轮的公开 OAuth Web 客户端。首次点「连接 Google Drive」即可打开授权窗口。保留自定义 ID、构建覆盖和合并前的账号确认。Android 继续使用原生授权。
- `nix develop -c npm run check` 与 `nix develop .#engines -c npm run test:engines` 通过。58 项单测，Chromium 64 项，Firefox 与 WebKit 各 61 项。三种引擎在空白资料中均打开真实 Google 登录页并成功取消。未提交账号，网盘读写使用模拟服务。本机 PWA 从前一份 0.5.0 更新后保留手记。
- `nix develop .#android` 提供 JDK 21。已同步 Android 网页资源。本机新建了调试证书，Gradle 的 `validateSigningDebug` 和 `signingReport` 均通过。未配置正式签名。

## 检查点 25 · 2026-12-14 Android 试用包

- 已用 [Nix Android 环境](../docs/development/testing.md#linux-与-nix) 构建[本机签名 APK](acceptance/0.5.0.md#android-试用包)，SQLite 两项单测和验签通过。使用相同调试密钥独立离线构建，文件逐字节一致。
- 专用 AOSP 37 模拟器从同签名 0.4.1 覆盖升级，已安装文件、SQLite 行和元数据核对通过。同步测试改用飞行模式并关闭 Wi-Fi，避免系统回退到蜂窝网络。模拟 Drive 与本机 MinIO 双端验证均通过。

## 检查点 26 · 2026-12-14 七牛云跨域排查

- [七牛云配置与排查](../docs/guide/s3.md#七牛云-kodo)补充了 S3 空间名、区域和请求头的填法。S3 设置页识别七牛端点后可分别复制来源和逐行排列的允许请求头。Nix 预览、58 项单测、Chromium 同步用例 12 项及 Firefox、WebKit 跨域用例各 3 项通过。
- 七牛华北端点最初返回 `403 AccessForbidden`。同一来源和 GET 方法省去请求头列表后返回 200，单独加入三个必需签名头中的任意一个都会被拒绝。调整「允许 Headers」后，带 `If-Match` 的更新预检短暂返回 403，随后复测通过。
- 从 `http://localhost:4173` 复测列目录、新建和更新，分别覆盖普通凭据和带临时令牌的请求头组合。最终 6 项 OPTIONS 均返回 200，允许的来源、方法和请求头均匹配。未发送凭据或访问对象。签名校验、实际读写权限和条件写入仍待实测。

## 检查点 27 · 2026-12-14 同步方式与覆盖升级

- [0.5.1 本地验收](acceptance/0.5.1.md)记录本机网页、试用 APK、校验值和验证范围。两端支持独立设置自动或手动同步。手动模式保留凭据，不自动发起网络同步或重试。
- S3 在确认后加密保存凭据，断开和导入保留，删除后重开不再使用。模拟器已验证从 0.5.0 原地升级及下一次升级的密文和手记保留。Google Drive 保持短期授权，网页简化再次授权，Android 先尝试静默续期。

## 检查点 28 · 2026-12-15 周表进度与主题

- 基于 `4d0752c`。小屏周表在活动名下显示位置，有总量时附细线，跟随所选日期和修正记录。流水同时保留位置和备注。备注旁可标记完成，记录和活动在同一次事务中保存、撤销。
- 调整滚轮的惯性、拖动和吸附。设置新增晴岚、暖陶、松林主题和进入活动页时的默认筛选。旧版手记可沿用，网页数据库与备份版本未变。
- 右上角可查看同步与版本。网页可检查更新，Android 显示覆盖安装说明。打开网页状态面板会重新读取本地状态，处理其他标签页的通知遗漏，手动同步仍需用户触发。
- [0.5.2 本地验收](acceptance/0.5.2.md)记录构建产物、校验和、覆盖升级及跨浏览器测试结果。

## 检查点 29 · 2026-12-16 Android 正式包名

- 确定 `io.github.windl1n.nianlun` 和安装测试所用的长期签名。保留原试用包与 UI 测试包的安装标识。计划开源并使用 GitHub Pages 默认地址，尚未部署或对外发布。
- `npm test` 通过 61 项。`npm run android:candidate` 通过类型检查、SQLite 两项测试、R8 和包名校验。Debug 与 Release Lint 各 0 错误、2 警告（Gradle 版本和生成的 XML）。专用 AOSP 37 模拟器上 `npm run test:avd:minified` 通过，三种包独立安装，试用版仍有两笔共 40 分钟。
- 仅在隔离副本中临时使用版本码 10。试用版从 9 覆盖升级后 SQLite 文件校验值一致。另一台模拟器从正式签名的安装测试包 9 升到同签名的 10，核对两次安装文件的 SHA-256，应用 UID 不变，断网冷启动保留「暖陶」主题。仓库仍为 0.5.2（9）。
