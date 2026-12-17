# 初期开发与验收约定

> 开工时的历史资料。现行说明见[参与开发](../CONTRIBUTING.md)。

## 已决定的范围

- 以 [v0.6 需求](requirements-v0.6.md) 和 [原型](prototype/index.html) 为准。保留快速粗粒度记录、主观有效度、活动进度与四种时间视图。页面顺序为记录、活动、年轮、设置。手机通过齿轮进入设置。
- 第一批支持 Android 与 Web。离线能用，不要求注册账号。完整导出和恢复独立于网盘同步。之后优先 Google Drive，iOS、WebDAV 和 Git 同步留待后续。
- 面向个人和其他使用者提供静态 Web 应用。即使没有 Google 账号，也能使用本地记录。用户数据留在各自设备上，只有用户主动启用同步才访问其网盘。
- 技术起点建议采用 Vue 3、TypeScript、Vite、PWA 与 Capacitor。Web 用 IndexedDB，Android 用 SQLite。先验证插件与运行环境的兼容性，统一统计计算和数据读写接口。技术选择可以根据实测调整。

## 从这里开工

1. 检查当前工作目录、现有 Git 仓库及变更。若选定的项目目录尚未纳入版本管理，初始化本地 Git。保留原型作为可对照的样本。建立正式应用的工程、测试和构建命令。
2. 选择相互兼容的 Node、Capacitor 和 Android 工具链，优先使用项目隔离的运行环境。工具版本及验证命令写入项目文档。采用 Capacitor 9 时按[官方环境要求](https://capacitorjs.com/docs/getting-started/environment-setup)准备 Node.js 24 或更新版本及 Android 工具。
3. 将下面的进度表作为初始记录。每次更新填写已完成的功能、可复现的验证命令与结果、尚未通过的项目、下一件具体工作。跨阶段可连续推进。在等待外部输入时继续做独立工作。
4. 先保存可恢复的数据，再迁移界面。开发过程中使用虚构样本和独立测试库，避免改动已有的个人手记。保留原型 JSON 导入能力，兼容旧数据中的有效度、进度、仅有月份的补录、统计组合和显示偏好。

## 四阶段进度

实际进展、验证命令与下一步持续记录在 [开发进度](development-log.md)。下表保留开工时的验收基线。

| 阶段 | 初始状态 | 完成依据 |
| --- | --- | --- |
| 一 · 可靠记录 | 待开发 | Android 测试包与 Web 试用构建，断网重开、两端恢复和三个已知问题的复测记录 |
| 二 · 日常使用 | 待开发 | 分类与活动、状态和搜索、进度与重开、有效度、历史补录、月轮和记录偏好通过对账 |
| 三 · 完整首版 | 待开发 | 四种视图、统计组合、设置、离线更新和跨平台验收，具备 Pages 发布和 APK 分发准备 |
| 四 · Google Drive | 待开发 | 测试账号下 Web 和 Android 实际授权与同步，离线新增、冲突、删除和中断恢复逐项通过 |

### 一 · 断网也能可靠记一笔

先做「新建练琴 → 两次各记 20 分钟 → 关闭并重开 → 周矩阵累计 40 分钟 → 导出 → 在另一端的空白库恢复」。Android 检查强制停止后的冷启动，Web 检查首次联网加载后的离线重开。给记录、分类和活动使用稳定标识，区分归属日与修改时间，预留修改版本及删除信息。

用原型的 [问题复现脚本](prototype/tests/known-issues.cjs) 作为案例来源，把以下期望写成正式应用的自动化测试。

- 新开录入框时跨午夜自动更新日期和周次。用户明确选择的补记日期保持不变。
- 写入失败时保留草稿并提供重试，成功后再显示「已记录」。重试不重复。
- 两个标签页各自新增的记录都能保存。并发修改同一笔记录时明确处理冲突。
- 导入前校验、展示预览并备份当前数据。损坏文件不会覆盖手记。演示数据与个人数据分离。

### 二 · 验证日常记录

保留基础单位和按活动覆盖。活动默认显示进行中，搜索时能跨状态查找。补录旧进度不冲掉较新位置，单独改进度不产生 0 分钟流水。用练琴五笔 90 分钟、两集动画 40 分钟验证七笔共 130 分钟。另加仅知月份的 40 分钟，月合计变为 170 分钟，逐日合计仍为 130 分钟。

提供可供一周试用的版本。个人体验反馈另行记录，开发可以同时推进第三阶段。

### 三 · 完整首版及发布准备

页签依次为月轮、十二月轮、年轮、历年。核对有效时长与原始参考线、跨年周、闰日、空日期、分类和单项活动的去重、临时筛选与已保存的组合、各项统计偏好。逐条比对需求第 8 节。测试手机窄屏、桌面、触摸、键盘、深浅主题与真实 Android 设备。

- 按默认项目网址 `https://<账号>.github.io/nianlun/` 验证子路径。让静态资源、应用清单、启动路径、路由刷新和离线缓存均在正确范围内工作。仓库名可配置。
- 先在本机模拟子路径，核对更新后数据库不会被重置。准备只上传 Web 构建产物的 GitHub Actions 工作流。安装包另走 GitHub Releases，保留版本号、校验值和更新说明。
- 正式启用发布前确认仓库归属与可见性、软件许可、Android 包名和长期签名方案。准备发布配置不等于授权对外发布。避免把密钥和用户资料混入静态文件、仓库、构建日志或公开下载。
- [GitHub Pages 发布方式](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)与 [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) 分别承载网页和安装包。

### 四 · 可选的网盘同步

按[Google 凭据说明](https://developers.google.com/workspace/guides/create-credentials)配置同一 Google Cloud 项目的 Web 和 Android OAuth 客户端，启用 Drive API。Web 使用实际站点来源，Android 使用确定的包名和签名证书指纹。优先评估 [drive.appdata](https://developers.google.com/workspace/drive/api/guides/appdata) 权限，保留用户能直接拿到的本地 JSON 备份。

- 先用模拟存储验证双向合并，再用专用测试账号在真实两端验证。覆盖离线新增、同笔冲突、重复同步、删除、断网重试、授权失效和断开关联。不同账号的数据应隔离。
- 纯静态 Web 版优先支持主动同步及授权有效时的前台同步。按 [Google Web 令牌说明](https://developers.google.com/identity/oauth2/web/guides/use-token-model)，授权过期后引导用户重新授权。网页关闭期间的持续后台同步需要另行设计。
- 向公众提供 Google 登录前，检查 OAuth 受众、测试用户、隐私说明、站点域名及[可能适用的品牌验证](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification)。不开启 Google Drive 也可正常使用 Web 和 Android。
- 未具备外部账号授权或真机时，完成接口、模拟测试和接入说明，并分别标明已验证和待实测的内容。模拟通过不能代替跨端实测。
