# 年轮 · 时间手记

练完琴点一下今天的格子，记下 20 分钟。看动画时写下第 8 集，上周漏记的第 7 集可以后来补上。周末查看每天的投入，月底回顾总量，几年后可以在星轨上对照同一个月。

**0.5.0 本地试用版**　离线记录无需账号。网页可直接连接 Google Drive 或私有 S3 存储桶。支持搜索全部记录、按日期跳转和历史补记。本轮已在 NixOS 本机验证网页、Google 登录弹窗和 MinIO，Google 账号授权与网盘读写仍待实测。

[本轮验收](docs/0.5.0-本地验收.md) · [Google Drive](docs/Google-Drive.md) · [S3](docs/S3.md) · [开发进度](docs/进度.md) · [真机和一周试用表](docs/试用与真机验收.md) · [更新记录](CHANGELOG.md)

## 先试用

**Linux 与 Nix**　在启用了 flakes 和 nix-command 的环境中，进入项目根目录，执行

```sh
nix run .
```

第一次启动会按 [flake.lock](flake.lock) 和 [package-lock.json](package-lock.json) 下载依赖、构建并运行单元测试。无需预先安装 Node、运行 `npm ci` 或配置 Google 账号。看到地址后打开 [本机年轮](http://localhost:4173/nianlun/)。按 Ctrl+C 停止服务。改动源码后重新运行该命令。

**Windows**　在配好 Node.js 24 的 PowerShell 中切到项目根目录。已有工作区隔离工具时可先执行 `. ./scripts/env.ps1`。

```powershell
npm ci
npm run build
npm run preview
```

打开 [本机年轮](http://localhost:4173/nianlun/)。服务只监听本机 IPv4。请一直使用这个链接，终端显示的 `127.0.0.1` 与 `localhost` 在浏览器里有各自的手记。首次加载后在设置里确认「离线资源已就绪」，再试断网。浏览器给出安装入口时可在设置中点「安装应用」。重新打开时保持浏览器资料和端口不变。双击 `dist/index.html` 无法替代本地 HTTP 服务。按 Ctrl+C 可停止预览。

**更新网页**　若仍提示 Google 未配置或显示「准备授权」，先保存草稿，再打开「设置 → 离线与更新 → 检查更新」。看到「立即更新」后点击。保留浏览器的站点数据。

**Android**　[试用 APK](docs/0.5.0-本地验收.md#android-试用包) 适用于 Android 8.0 及以上，包名为 `app.nianlun.trial`。x86_64-linux 可用 [Nix 构建环境](docs/工程与验证.md#linux-与-nix) 打包。[Google Drive 授权](docs/Google-Drive.md) 需要登记应用签名证书的 SHA-1。升级[旧版](docs/0.4.1-本地验收.md)前先导出手记，签名不同时请保留旧版。

**首次体验**　在记录页点「先看看示例手记」。示例使用独立的临时资料，退出即丢弃。在自己的空白手记中点「新建活动，记下第一笔」，输入「练琴」，选 20 分钟并保存。再次点击今天的格子确认时长，记录两次后周表显示 40 分钟。

| 页面 | 常用操作 |
| --- | --- |
| 记录 | 点周表月份跳到指定日期，再点「记一笔」补记。流水旁的放大镜或快捷键 `/` 可跨年份搜索。按 Esc 清空关键词，再按一次收起 |
| 活动 | 分类、跨状态搜索、独立时间单位和有效度、暂停或完成、修正进度、再来一遍 |
| 年轮 | 月轮、十二月轮、年轮、历年。查看原始或有效时长，临时筛选或保存组合 |
| 设置 | 时间单位、九项统计显示偏好、数据备份、示例、更新与可选同步。手机从齿轮进入 |

## 云端同步

打开 [本机同步设置](http://localhost:4173/nianlun/#/settings/sync)，或从「设置」顶部点云朵。示例手记中没有此入口。建议在确认前点「先导出本机备份」。

- **[Google Drive](docs/Google-Drive.md)**　点击「连接 Google Drive」，在 Google 窗口选择账号并授权。回到年轮核对账号，点「确认并同步」。归档源码仅含占位符，请先在「客户端设置」填写自己的 Web 客户端 ID。
- **[S3](docs/S3.md)**　选择「S3」，填入私有桶、区域、专用目录和限权凭据。AWS 可留空服务地址，其他服务填 HTTPS 端点。可从页面复制当前来源的 CORS 规则。点「测试连接」只列出目录，确认后才读写手记。
- 每次只关联一项服务。重新打开网页需再次授权或输入凭据。前台自动合并，冲突由你决定。断开保留两端数据及原账号或目录的绑定。切换服务也会把此前合并的内容同步过去。云端快照含明文备注，请保留独立备份。

## 手记和备份

[数据与隐私说明草案](docs/数据与隐私说明-草案.md) 列出本机保存、备份、可选网盘同步和清理方式。

- 从 0.3.0 更新网页前，请保存各标签页的草稿并导出备份。0.4.0 会升级网页数据库，旧脚本无法打开升级后的库。[升级与回退说明](docs/工程与验证.md#030-网页升级)。
- 网页保存在当前来源的 IndexedDB，Android 保存在应用私有 SQLite。更换浏览器资料或站点来源会看到另一份本机库。清除站点数据或卸载应用可能造成数据丢失。
- 在「设置 → 导出备份」保存 JSON，并在独立空白库试恢复。文件含明文备注和进度，请自行妥善保管，避免放入 Git。校验值帮助发现意外损坏，不提供加密或身份认证。
- 导入会**整库替换**并断开本次关联。先核对预览。设置里只保留最近一次导入前的本机副本。需要合并两端修改时请保留各自的独立备份。不要轮流覆盖导入。
- 支持 [原型 v0.6](reference/index.html) 的 JSON 和早期格式 2。原型导出可能带有示例记录。只有月份的补录只进入相应汇总。

可在独立空白测试库试用 [四份虚构恢复样本](docs/试用与真机验收.md#四份离线恢复样本)。若已有自己的记录，请用应用内的示例手记试览，避免用样本替换个人库。

## 从源码构建

Linux 下 `nix build .` 生成 `result/nianlun/`，`nix flake check` 检查构建与单元测试。`nix build .#web-archive --out-link result-web` 可另存静态网页 ZIP 和 SHA-256 校验文件。开发和浏览器回归使用 flake 的 Node.js 24 与 Chromium。

```sh
nix develop
npm ci
npm run check
npm run dev
```

开发服务器端口和预览服务不同，请使用虚构数据。测试离线行为时请用生产构建。其余平台可选择 [.node-version](.node-version) 指定的版本。以下是 Web 和 Android 的常用验证命令，详见 [工程与验证](docs/工程与验证.md)。

```powershell
npm ci
npm run check
npm run test:preview
npm run test:install
npm run android:debug
npm run android:candidate
```

`npm run review` 可在构建后生成本机视觉对照页 `artifacts/review/index.html`。直接打开该文件就能并排查看手机和桌面截图。

`npm run dev` 用于界面开发。离线与升级请用生产构建加预览服务检查。缺少 Chromium 时执行 `npx playwright install chromium`。Android 命令需要事先安装完整 JDK 和 SDK。Web 工程不依赖 Android SDK。

## 工程资料

| 文件 | 用途 |
| --- | --- |
| [START](START.md) · [开发计划](docs/年轮-首版开发计划.md) | 四阶段基线、验收原则与发布边界 |
| [需求 v0.6](docs/年轮-产品需求-v0.6.md) · [原型说明](reference/README.md) | 交互基线、统计口径、旧版测试及问题复现 |
| [工程与验证](docs/工程与验证.md) | 数据模型、技术选型、工具安装、构建与模拟器复测 |
| [发布准备](docs/发布准备.md) | 手动工作流、产物检查、签名、GitHub Pages 和 GitHub Releases 发布前清单 |

对外发布前须由所有者确认仓库归属与可见性、软件许可、正式应用标识和长期签名方案。本轮仅作本地验证。
