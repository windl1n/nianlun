# 网页构建与测试

[开发入口](../../CONTRIBUTING.md) · [架构](architecture.md) · [Android](android.md) · [同步验证](sync.md) · [发布](release.md)

## 常用命令

以下命令在仓库根目录执行。使用 Node.js 24 和 npm，版本参考 [.node-version](../../.node-version)。先运行 `npm ci`。网页开发与测试均可使用虚构手记，无需云账号。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run typecheck` | 用 vue-tsc 检查 Vue 与 TypeScript，另用 tsc 检查 JavaScript 图表 |
| `npm test` | 运行 [Vitest 单测](../../tests/unit) |
| `npm run build` | 类型检查、构建网页至 `dist/` 并验证静态文件、许可和离线资源 |
| `npm run preview` | 预览生产构建，地址固定为 [localhost:4173/nianlun/](http://localhost:4173/nianlun/) |
| `npm run check` | 构建、单元测试和 Chromium 端到端回归 |
| `npm run test:e2e -- rings` | 构建后单独运行匹配名称的浏览器用例 |
| `npm run review` | 运行界面回归，在 `artifacts/review/index.html` 对比窄屏、宽屏、横屏、主题和空白手记截图 |

默认基址为 `/nianlun/`。Vite 只监听 IPv4 回环，预览端口被占用时直接退出，以免打开另一份资料库。浏览器回归使用生产构建，请在每次源码改动后重新构建。测试默认走独立的本机动态端口，个人手记不参与测试。

## 浏览器和 PWA

缺少 Chromium 时运行 `npx playwright install chromium`。可用 `CHROME_BIN` 覆盖浏览器路径，Windows 默认尝试本机 Chrome。额外引擎可运行 `npx playwright install firefox webkit`，或在 Linux 使用下方的 Nix 环境。WebKit 回归不能替代 iOS Safari 实测。

| 命令 | 检查内容 |
| --- | --- |
| `npm run test:engines` | 用 Firefox 和 WebKit 复用网页场景，跳过需要 Chromium 调试协议的触摸和安全区用例 |
| `npm run test:preview` | 启动 Vite 预览，核对固定地址、离线刷新和示例隔离。请先停止占用 4173 的服务 |
| `npm run test:install` | 用独立临时资料检查安装条件和浏览器安装事件，不创建系统快捷方式 |
| `npm run test:restart` | 连续启动三个进程，首次写入后关闭 HTTP 服务，断网重开、补记再重开。可加 `-- firefox` 或 `-- webkit` |
| `npm run test:upgrade -- <旧构建目录> <旧版本>` | 用同一临时来源更新真实旧版，再离线重开，比较更新前后的记录和版本 |

[安装测试脚本](../../tests/pwa/installed.mjs) 可用 `node tests/pwa/installed.mjs --probe` 读取完整 Chrome 解析的应用标识、检查可安装性，不执行安装。仅在允许临时注册系统应用的测试机上，显式使用 `node tests/pwa/installed.mjs --install-test`。它调用 [Chrome DevTools 的 PWA 接口](https://chromedevtools.github.io/devtools-protocol/tot/PWA/)，在随机本机端口和全新测试资料下安装，必要时仅对这个应用选择独立窗口。验证断服后的独立窗口和新进程再打开。最后卸载并检查已无注册，再回收临时目录。若无法确认卸载，会保留测试资料路径与标识以便处置。此命令未接入默认回归或发布流程。

PWA 重启和独立安装脚本使用 Node.js 24.4 起提供的临时目录接口。Windows 下可用 `$env:PLAYWRIGHT_BROWSERS_PATH="$PWD\.tools\browsers"` 指定项目内浏览器缓存，后续运行 `. ./scripts/env.ps1` 会识别已有缓存。

## Linux 与 Nix

使用 [flake.nix](../../flake.nix) 和 [flake.lock](../../flake.lock)。支持 x86_64-linux 和 aarch64-linux。需要启用 nix-command 和 flakes，也可以在单次命令中加 `--extra-experimental-features 'nix-command flakes'`。

| 命令 | 操作 |
| --- | --- |
| `nix run .` | 从锁文件构建并仅在本机 IPv4 回环地址运行 [网页](http://localhost:4173/nianlun/)，Ctrl+C 退出 |
| `nix build .` | 输出 `result/nianlun/`。应用和测试源码从 Git 工作树中选取，排除个人配置和生成物 |
| `nix build .#web-archive --out-link result-web` | 仅将上述静态网页打包，解压比对成功后生成 ZIP 与 SHA-256 文件。在 `result-web` 目录中用 `sha256sum -c *.sha256` 复核 |
| `nix flake check` | 求值及构建检查。生产构建包含类型检查、静态文件检查和单元测试 |
| `nix develop` | 提供 Node.js 24、npm、Chromium 和 Apache 测试路径。首次执行 `npm ci`，常规检查用 `npm run check`，开发用 `npm run dev` |
| `nix develop .#engines -c npm run test:engines` | x86_64-linux 可选。先在默认开发环境安装依赖并构建网页。额外下载匹配项目 Playwright 的 Firefox 与 WebKit |
| `nix develop -c npm run test:webdav` | 使用临时 Apache WebDAV 目录验证真实的目录操作和双端同步。详见[本地回归](sync.md#本地回归) |
| `nix develop -c npm run test:minio` | 配合本机 Docker 和已准备好的测试镜像验证 S3。详见 [MinIO 集成测试](sync.md#本地回归) |

本机预览只提供构建目录中的静态文件。服务对离线更新禁用基于文件时间的缓存判断，窗口隔离策略为 `same-origin`。构建不需要凭据。新文件需要纳入 Git 工作树才会出现在 flake 中。变更 npm 锁文件后，以新的 `npmDepsHash` 重新验证固定依赖。升级 Playwright 时用 `npx playwright install --dry-run firefox webkit` 核对版本和下载地址，更新可选环境中的二进制修订号与解压后的哈希。

Linux 上默认将 WebKit 限制为一个测试进程，Firefox 保留两个。测试使用独立资料，不接触个人手记。如需按引擎排查，可在 `nix develop .#engines` 中单独运行。

```sh
npm run test:engines -- --project=firefox --output=artifacts/firefox-run
npm run test:engines -- --project=webkit --workers=1 --output=artifacts/webkit-serial
```

## Windows 与 PowerShell

如果已有 Node 多版本管理器，切换到项目 [.node-version](../../.node-version) 指定的版本即可。在已经初始化 fnm 的终端可执行 `fnm install 24.24.0` 和 `fnm use 24.24.0`。如需复现 Windows x64 的项目隔离目录，可以使用现有 npm 下载对应版本。

```powershell
npm install --prefix .tools/node24 --ignore-scripts node-win-x64@24.24.0 npm@11.21.3
Copy-Item .tools/node24/node_modules/npm/bin/npm.cmd,.tools/node24/node_modules/npm/bin/npx.cmd -Destination .tools/node24
. ./scripts/env.ps1
node --version
npm --version
npm ci
```

使用系统 Node.js 时可以直接执行 `npm ci`。`. ./scripts/env.ps1` 只影响当前 PowerShell 进程及其子进程。构建后运行 `./scripts/web/archive.ps1` 会再次检查 `dist/`，在 `artifacts/web/` 生成 ZIP 和 SHA-256 文件，并逐项复核压缩包。`NIANLUN_BASE` 应与构建时一致。构建 APK 另见 [Android 指南](android.md)。

## 恢复样本与导入上限

构建默认 `/nianlun/` 路径的网页后，从项目根目录运行以下命令。只使用浏览器的临时测试资料。

```powershell
node scripts/qa/samples.mjs
node tests/pwa/samples.mjs --limits
```

- 第一个命令通过 Playwright 单独运行三条已有场景，使用下载功能取得 [四份样本](field-testing.md#四份离线恢复样本)，在 `artifacts/samples/` 写入文件与 SHA-256 清单。原型样本来自 `archive/prototype/index.html` 的新浏览器资料。其他三个文件来自正式应用。格式 2 另验内置摘要。平常的测试不写这些样本。
- 第二个命令逐份确认清单中的摘要，再各用一份新的 Chrome 资料。首次加载后断网，按导入预览替换空白库，刷新时确认由 Service Worker 返回。核对周表、月轮和导出后的所有实体及其版本。另验练琴有效时长和原型样本年合计。
- 可选参数 `--limits` 在浏览器内用合规 JSON 和末尾空格构造两个 `File`。67,108,865 字节应被拒绝，原有练琴两笔保留。67,108,864 字节应允许预览并导入，核对月合计 170 后恢复到 40 分钟。该测试只检查文件字节边界和失败保护。大量记录的单独测试见 `tests/e2e/scale.spec.ts`，不推断真机内存上限。

## 网页升级

验证本次升级时，使用已有的 0.6.1 网页 ZIP，解压到 `.tools/previous061` 后运行 `npm run test:upgrade -- .tools/previous061 0.6.1`。请确保目录根层有 `index.html` 和 `sw.js`。

### 从 0.3.0 升级

先保存所有页面上的草稿并独立导出文件。0.4.0 打开网页库时将 IndexedDB 的版本号从 1 提至 2。已有手记和上次恢复副本无需立即改写。当前手记在首次成功写入的同一事务中转换，之前的恢复副本保留到下次导入。写入失败可重新打开新版再试。旧脚本无法打开已经升级到版本 2 的库，回退时须选用兼容版本。若站点或浏览器资料发生变化，请用备份文件迁移。数据库版本与导出格式分别管理。

- 单测 `tests/unit/indexed.test.ts` 检查旧数据、关联标识和副本、分组中断、缺组与同组并发写入。浏览器 `migration.spec.ts` 独立创建版本 1 的测试库，在首次写入期间模拟故障，再重开检查并继续记录。
- `npm run test:upgrade` 可选用真实的两个本机构建做同源升级。先运行当前版本的 `npm run build`。以下命令仅在已有对应历史提交、且目标路径尚不存在时执行一次。已有归档时可直接复用。两个站点使用独立的临时浏览器资料和同一个动态回环端口，不会替换本地预览的手记。

```powershell
New-Item -ItemType Directory -Force -Path .tools | Out-Null
git archive --format=zip --output=.tools/previous03.zip 96bfbd5
Expand-Archive -LiteralPath .tools/previous03.zip -DestinationPath .tools/previous03
Push-Location .tools/previous03
npm ci
npm run build
Pop-Location
npm run test:upgrade -- .tools/previous03/dist
```

验证 0.4.0 的手机布局更新时，将上一个版本的网页 ZIP 解压到独立空目录，指定版本运行同一脚本。也可以直接使用该版本已有的 `dist` 目录。脚本先重现加号和底栏重叠，再检查更新后的 14 像素间距、断网重开及旧记录和修订号。

```powershell
Expand-Archive -LiteralPath artifacts/web/nianlun-0.4.0-web.zip -DestinationPath .tools/previous04
npm run test:upgrade -- .tools/previous04 0.4.0
```

旧原型的构建与回归见[原型档案](../../archive/prototype/README.md)。只验证当前应用的兼容导入时，运行 `npm run test:e2e -- legacy` 即可。
