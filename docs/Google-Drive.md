# Google Drive 同步与实测

**0.5.1 网页入口**　先运行 `nix run .` 或使用已经启动的预览，打开[云端同步](http://localhost:4173/nianlun/#/settings/sync)，点「连接 Google Drive」。在 Google 窗口选择账号并授权。返回年轮后核对账号，按需先导出本机备份，再点「确认并同步」。归档源码中的内置 ID 已替换为占位符，使用时请配置自己的 Web 客户端 ID。账号密码只在 Google 页面输入。

## 部署者如何配置两端

1. 在自己的 Google Cloud 项目[启用 Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)，按 [Google 的创建凭据说明](https://developers.google.com/workspace/guides/create-credentials) 设置应用资料、受众及测试用户。同一环境下，Web 和 Android 在同一个项目中各建对应类型的客户端。同一账号在不同项目的应用数据目录可能不同。切换项目前请先导出手记。
2. [创建 OAuth 客户端](https://console.cloud.google.com/auth/clients)，类型选「Web 应用」。在「已获授权的 JavaScript 来源」中添加 `http://localhost` 和 `http://localhost:4173`。可点年轮中的「复制来源」取得当前来源。其他端口和域名需单独登记。请省去 `/nianlun/`、哈希和末尾斜线。参见 [Google 本机测试设置](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)。
3. 默认 GitHub Pages 项目网址 `https://windl1n.github.io/nianlun/` 对应的授权来源是 `https://windl1n.github.io`。自行部署请登记实际来源。仅需临时更改时，点「客户端设置」，填入以 `.apps.googleusercontent.com` 结尾的公开 Web 客户端 ID，点「保存 ID」。年轮无需客户端密钥、授权码或刷新令牌。
4. Android 试用包名是 `app.nianlun.trial`。可[在本机生成调试签名并查看指纹](工程与验证.md#linux-与-nix)。在同一项目的[客户端列表](https://console.cloud.google.com/auth/clients)选择「创建客户端 → Android」，登记包名和[实际分发证书的 SHA-1](https://developers.google.com/android/guides/client-auth)。用 `apksigner verify --print-certs <已签名的.apk>` 核对签名证书。采用 Play 应用签名时使用 Play Console 中的应用签名证书。包名和证书不变时，升级沿用原客户端。Android 端通过 [AuthorizationClient](https://developers.google.com/identity/authorization/android) 调起 Google Play 服务，无需把客户端 ID 或私钥填入应用。
5. 公开登录前按 [OAuth 政策](https://developers.google.com/identity/protocols/oauth2/policies) 区分测试与生产项目。核查生产受众、应用主页、隐私说明、支持渠道和 [品牌与域名验证要求](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification)。不能预先假定共享父域满足验证条件。

有关导出文件、断开关联、账号归属和清理数据的说明，见[数据与隐私说明草案](数据与隐私说明-草案.md)。

## 找不到授权入口时

| 看到的情况 | 处理方法 |
| --- | --- |
| 仍提示未配置，或显示「准备授权」 | 旧版先保存草稿，再到「离线与更新 → 检查更新 → 立即更新」。不要清除站点数据 |
| 显示 S3 或没有云端同步区 | 示例手记需先点「返回我的手记」。如果已关联 S3，先核对同步结果并断开。再点同步区顶部的「Google Drive」切换服务 |
| 已有「重新授权」 | 点它即可再次连接原来的账号 |
| 弹窗被拦截 | 首次加载较慢时，再点一次连接即可直接打开窗口。若仍被拦截，请允许本站弹窗 |
| 无法加载组件 | 确认在线，检查浏览器能否访问 `accounts.google.com`，允许该站点的授权弹窗 |
| 弹窗出现 `origin_mismatch`、`invalid_client` 或拒绝访问 | 按第 1–3 步核对项目、客户端类型、完整来源和测试账号。保存更正后再次授权 |
| 重开后要求重新授权 | 网页点「重新授权」即可继续，若选错请点「重新选账号」。Android 需要系统确认时再授权。年轮会先核对原绑定 |

自定义 ID 只保存在此浏览器的当前站点和应用路径下，不随手记导出。「客户端设置 → 恢复默认」可移除自定义值。npm 构建可用 [空白样例](../.env.example) 创建 `.env.local`，设置 `VITE_GOOGLE_CLIENT_ID`。Pages 工作流使用仓库变量 `NIANLUN_GOOGLE_WEB_CLIENT_ID`。未设置或留空时仅使用占位符。Nix 使用明确的源码清单，不读取本机 `.env.local`。

## 用户如何控制同步

- 本地使用完全独立。网页在你点击连接或授权时才请求 Google Identity 脚本并打开授权窗口，遵循 [Web Token Model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)。Android 由 Google Play 服务显示账号选择。应用只请求 [Drive 的应用数据目录权限](https://developers.google.com/workspace/drive/api/guides/appdata) `https://www.googleapis.com/auth/drive.appdata`。
- 首次关联或主动断开后，通过 [about.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get) 核对账号，点击「确认并同步」后才交换手记。年轮用 Drive 的 permissionId 生成 SHA-256 摘要，绑定本机手记。该摘要也在云端文件头中。已关联的同一账号在续期时直接恢复。账号不符会在列出和读写快照之前被拒绝。
- 网页重开或令牌到期后，点「重新授权」发起一次[用户操作触发的授权](https://developers.google.com/identity/oauth2/web/guides/use-token-model)。按谷歌返回的 `expires_in` 预留最多 30 秒，取消原 55 分钟上限。已关联时使用[空 prompt](https://developers.google.com/identity/oauth2/web/reference/js-reference)，由 Google 决定是否需要交互。点「重新选账号」可主动打开选择器。静态站点不保存客户端密钥或刷新令牌。
- Android 在自动同步模式下，重开已关联的手记时尝试通过 [AuthorizationClient](https://developer.android.com/identity/authorization) 恢复。取消原 45 分钟固定超时，Drive 返回 401 时清理失效的缓存令牌，尝试无弹窗重获授权。需要用户交互时会暂停并提示手动授权。账号标签和令牌不进入年轮数据库、备份或 Service Worker。授权方和系统服务有独立的账号状态。
- 在「设置 → 云端同步」选择「自动同步」或「仅手动同步」。默认为前台自动同步，本机写入后约 3.5 秒、回到页面和恢复联网时尝试同步，空闲约 90 秒复查。网络错误会从 5 秒逐步退避至 2 分钟。可随时点「立即同步」。
- 手动模式只在确认关联、点击「立即同步」「授权并同步」或确认冲突选择时合并。重开、编辑、恢复联网和回到前台不会自动发起授权、下载或上传，也不会定时重试。设置保存在这台设备，其他设备可独立选择。
- 断开关联会停止本机同步，并保留本机手记、原账号归属和云端文件。联网请求若已经提交，断开时可能已写入。也可到 [Google 账号第三方连接](https://myaccount.google.com/connections) 撤销授权。撤销前先导出本机副本。导入文件会替换当前本机资料、重置写入实例并断开同步，不会将另一账号自动绑定。
- Google Drive 的应用目录不可作为普通文件夹直接打开。数据是包含备注的明文 JSON，使用 HTTPS 传输，未提供端到端加密。请另行保管本地导出文件。示例手记禁止访问同步入口。用户自行在系统文件选择器选用其他云位置的行为与本功能独立。

## 协议与故障恢复

- 每个安装实例只写 `nianlun-v2-<32 位随机标识>.json` 这一份快照。独立实体有稳定标识、修改时间和版本向量。手记中的删除保留空值版本。旧设备或旧备份不会凭较新的设备时间复活已知删除。
- 拉取时逐页列出专属目录的年轮文件，核对归属、文件标识、格式、大小和引用完整性。0.4.0 起额外核对随文件保存的 SHA-256，兼容无校验值的旧快照。校验值只能帮助发现意外损坏，不能验证发布者身份。未改变的云文件可复用会话内缓存。每份文件上限 64 MiB。没有跨设备的单个共享写入位置。并发首次写入有可能暂时存在多份同名文件，重试按实体标识与版本去重。不会自动清理旧安装实例的云文件。
- 合并独立新增。相同实体只保留因果上最新的版本。两边并发写入相同内容时合并向量。不同内容、删除与修改同时发生时展示所有冲突候选，等待用户明确选择。并发重开活动保留每个遍次，选择的活动版本决定当前一遍。面板以无冲突记录计算各遍投入与进度，使用中文描述颜色和图标。独立同名分类和组合按稳定标识加序号保留。
- 本机事务先保存合并结果，再更新本机对应的云文件，最后记录成功时间。网络中断或并发本地修改不标记同步成功。下次重新读取云端。大于 5 MB 的文件按 [Drive 上传说明](https://developers.google.com/workspace/drive/api/guides/manage-uploads) 发起 resumable 会话，当前使用整段 PUT，中断后重试会重新核对文件并重新传输，不保留上传会话地址。

## 验证层级

| 层级 | 可重跑检查 | 结果 |
| --- | --- | --- |
| 合并算法 | `npm test`，sync.test.ts | 两端并行、三端冲突、删除、同名、服务隔离、断开与重试通过 |
| Drive v3 请求 | `npm test`，drive.test.ts | 12 例本地构造 HTTP 响应，分页、状态码、体积、账号校验与写入方式通过 |
| 浏览器交互 | `npm run test:e2e -- drive` | 两个独立浏览器资料库，替换 Google 脚本与 HTTP 响应，包含一键授权、弹窗重试、配置覆盖和服务切换，7 组通过 |
| 网页登录窗口 | 本机首次点「连接 Google Drive」 | Chromium、Firefox 和 WebKit 都到达真实 Google 登录页，随后取消，未提交账号 |
| Android 无 Play 服务 | `node tests/android/no-play.mjs` | 无法授权时正确提示，本机可继续记录 |
| 模拟器与 Chrome | `node tests/android/cloud.mjs` | Android 使用实际 SQLite，Chrome 使用真实 IndexedDB。两端的 OAuth 和 Drive 响应均由测试脚本提供，40 → 80 → 40、冲突、删除及断开冷启动通过 |
| 真实 Google 服务和真机 | 下面的实测表 | 全部待实测 |

浏览器模拟测试在两个独立回环端口上运行。模拟站点使用额外的内容安全策略限制外部脚本和网络，请求与响应均只含虚构数据。Android 模拟器在测试 WebView 内替换授权结果和 Drive 网络请求。未将模拟服务打入应用。

早期使用 Playwright 路由拦截时，受 Service Worker 控制的 WebKit 页面曾请求 Google 公开身份脚本和授权页。测试使用空白资料和虚构的客户端标识，没有登录、授权或传输手记。现已改为上述本机服务并增加独立网络限制。

## 真实环境的逐项检查

全程保留独立测试文件。只用专用测试账号和可丢弃样本。请记录 APK 版本与实际证书、Web 来源与版本、系统、WebView 和复现步骤。不要记录真实邮箱、账号标识、令牌或网盘原文。

| 步骤 | 要核对的结果 | 状态 |
| --- | --- | --- |
| 两端分别完成授权 | 同一个账号，申请范围仅为应用数据，确认前无手记交换 | 待实测 |
| 手机先记两次 20 分钟，空白网页恢复 | 手机和网页两笔 40，备注、进度、有效度一致 | 待实测 |
| 两端断网各加 10、30，恢复网络并各同步两次 | 两端四笔合计 80，重复操作不增加笔数 | 待实测 |
| 双方分别离线修改同笔，联机后选择版本 | 选择前无静默覆盖，选择后另一端收到决定 | 待实测 |
| 一端删一端改，另一笔单端删除 | 同时修改需确认，单端删除不被旧版复活 | 待实测 |
| 上传或下载时断网并重启 | 本机可读，重试后无遗漏和重复，另测试超 5 MB 文件 | 待实测 |
| 令牌失效或在 Google 账号撤销授权 | Android 优先静默续期，需交互时提示。网页点击续期。账号校验失败时停止读写并保留本地修改 | 待实测 |
| 断开后继续记录，选择另一测试账号 | 后续不再同步，选错账号无法读写手记 | 待实测 |
