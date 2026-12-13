# Google Drive 同步与实测

**状态**　客户端、合并、请求层与界面已实现。浏览器双实例和 Android 模拟器与浏览器之间均跑过模拟同步。没有实际 Google 账号、真实授权结果、真实网盘读写或真机同步验收。未配置 Web 客户端 ID 时不显示授权按钮。

## 两端的接入条件

1. 准备一个专用于测试的 Google Cloud 项目，启用 Drive API，按 [创建凭据](https://developers.google.com/workspace/guides/create-credentials) 配置受众、测试用户、应用资料和 OAuth 客户端。Android 和网页必须使用同一个 Cloud 项目。测试账号只使用虚构手记。
2. Web 客户端类型选 Web 应用。授权 JavaScript 来源填 `http://localhost:4173`，如实际使用其他主机或端口，按实际来源单独登记。来源不含路径或哈希。部署后来源示例为 `https://<账号>.github.io`，应用网页可位于其 `/nianlun/` 路径。见 [Web 授权设置](https://developers.google.com/identity/oauth2/web/guides/setup)。
3. 将**公开 Web Client ID** 写入本机 `.env.local` 的 `VITE_GOOGLE_CLIENT_ID`。可从 [空白样例](../.env.example) 复制。重新执行 `npm run build` 和 `npm run preview`，打开 [本地试用页](http://localhost:4173/nianlun/)。如果旧版本已缓存，到「设置 → 离线与更新」检查并更新。无需任何客户端密钥、密码或刷新令牌。不要在聊天、代码或构建变量里粘贴这些凭据。
4. Android 客户端使用试用包名 `app.nianlun.trial`。本机当前调试证书 SHA-1 为 `CE:AF:91:CC:45:02:50:5C:5A:46:2C:B5:B9:F6:34:48:0B:A3:AA:63`。重新生成证书或换到其他开发机后，按实际 APK 重新核对。Android 端使用 [Google Identity 的 AuthorizationClient](https://developers.google.com/identity/authorization/android)，依赖 Google Play 服务。原生流程按包名和证书匹配，不需要把 Web 端的私密值写入 APK。
5. 公开登录前需要单独核查 OAuth 生产受众、应用主页、隐私说明、支持渠道和 [品牌与域名验证要求](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification)。不能预先假定共享父域满足验证条件。候选正式包使用实际分发证书的指纹。

有关导出文件、断开关联、账号归属和清理数据的说明，见[数据与隐私说明草案](数据与隐私说明-草案.md)。

## 用户如何控制同步

- 未授权时本地使用完全独立。网页在点「准备授权」后才请求 Google Identity 脚本，再由用户点选账号，遵循 [Web Token Model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)。Android 由 Google Play 服务显示账号选择。应用只请求 [Drive 的应用数据目录权限](https://developers.google.com/workspace/drive/api/guides/appdata) `https://www.googleapis.com/auth/drive.appdata`。
- 选择账号后通过 [about.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get) 核对身份，显示返回的账号或标识摘要。此时尚未取回或上传手记。**确认并同步**后才开始合并。用 Google API 返回的 permissionId 生成 SHA-256 摘要，绑定当前本机手记。该摘要也出现在云端文件头中。不同账号在读写手记之前被拒绝。另一账号请使用独立浏览器资料或单独的空白设备。
- 账号标签和访问令牌不进入年轮数据库、备份或 Service Worker。授权方和系统服务有独立的账号状态。令牌过期或重启后请再次主动授权。纯静态网页没有后台服务器，关闭后不会同步。会话有效并处于前台时，本机写入后约 3.5 秒、回到前台和恢复联网时尝试同步，空闲约 90 秒复查。网络错误会从 5 秒逐步退避至 2 分钟。手动「立即同步」可主动核对进度。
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
| 合并算法 | `npm test`，sync.test.ts | 两端并行、三端冲突、删除、同名、顺序差异、断开与重试等 13 例通过 |
| Drive v3 请求 | `npm test`，drive.test.ts | 12 例本地构造 HTTP 响应，分页、状态码、体积、账号校验与写入方式通过 |
| 浏览器交互 | `npm run test:e2e -- drive` | 两个真实浏览器资料库，替换 Google 脚本与 HTTP 响应，4 组通过 |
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
| 令牌失效或在 Google 账号撤销授权 | 停止自动同步，重新授权后可恢复 | 待实测 |
| 断开后继续记录，选择另一测试账号 | 后续不再同步，选错账号无法读写手记 | 待实测 |
