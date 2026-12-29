# 架构与数据

年轮用 Vue 3 构建同一套界面。网页通过 IndexedDB 存储，Android 通过 Capacitor 调用 SQLite。两端共用手记模型、导入校验和同步逻辑。离线编辑只需写入本机。

## 入口与目录

[main.ts](../../src/main.ts) 挂载应用并注册网页离线能力。[App.vue](../../src/App.vue) 组合四个页面、导航和对话框，管理启动、滚动与 Android 返回键。[store.ts](../../src/ui/store.ts) 管理当前手记、页面状态和写入操作。

| 目录 | 职责 |
| --- | --- |
| [src/ui/records](../../src/ui/records) | 周表、记录流水、活动选择、时长滚轮与录入 |
| [src/ui/activities](../../src/ui/activities) | 活动和分类维护、进度修正、月度补录 |
| [src/ui/stats](../../src/ui/stats) | 年轮视图、筛选和统计组合 |
| [src/ui/settings](../../src/ui/settings) | 偏好、备份导入和更新 |
| [src/ui/sync](../../src/ui/sync) | 云端设置、授权会话、前台调度、状态与冲突选择 |
| [src/ui/components](../../src/ui/components) | 多个页面复用的搜索框、表单控件、对话框与错误提示 |
| [src/domain](../../src/domain) | 实体与校验、日期、有效时长、进度、统计分组、备份迁移和示例 |
| [src/charts](../../src/charts) · [src/styles](../../src/styles) | SVG、Canvas、主题和布局。样式按 [index.css](../../src/styles/index.css) 的顺序加载 |
| [src/storage](../../src/storage) | 本机存储驱动、事务、恢复副本、本机凭据和加密凭据备份 |
| [src/sync](../../src/sync) | WebDAV 目录操作、S3 请求签名、快照校验和版本合并 |
| [Android 插件](../../android/app/src/main/java/app/nianlun/trial) | SQLite、系统文件选择器、WebDAV 网络请求和系统密钥库 |
| [scripts](../../scripts) | Web 和 Android 构建、产物校验、图标、截图与虚构测试样本 |
| [tests](../../tests) | 单元、浏览器、PWA、Android、Apache 和 MinIO 测试，共用工具及虚构数据在 [support](../../tests/support) |
| [archive](../../archive) | 历史资料和旧原型，只有备份兼容性测试读取原型，发布产物不包含档案 |

## 一笔记录如何保存

录入弹窗保留草稿，提交时将改动交给 [Repository](../../src/storage/repository.ts)。存储驱动写入成功后，界面才接收新的版本快照。[Journal](../../src/domain/journal.ts) 从同一份快照派生周表、流水和活动进度，[period.ts](../../src/domain/period.ts) 据此计算各时间范围的统计。

1. 每项分类、活动、逐日或月度记录、进度修正、统计组合和偏好都有稳定的实体键。轮次使用独立标识。归属日期是本地日历日期，月补录只存年月，不得编造某日。修改时间与归属日独立。有效时长只对启用有效度的活动折算，原始分钟始终保留。
2. 编辑器以打开时的版本为依据，只在存储提交成功后更新显示并提供撤销。事务校验库修订号。若另一写入已提交，重读后只比对本次涉及的实体和依赖。独立新增可重试，同笔修改保留草稿并提示选择。网页用 BroadcastChannel 通知其他标签刷新，焦点恢复时重新检查。
3. Android 的 SQLite 表 `journal` 每行保存一个版本化实体。网页的 IndexedDB 版本 2 将键按稳定散列分为 64 组，同组的每项仍用完整的实体键区分。写入时只重写受影响的组，整库导入、首次同步和恢复副本最多各写 64 组。读取时检查分组归属、条数、重复标识和关联完整性。本地库另存修订号、写入实例、恢复副本、账号归属摘要等。文件导入在同一事务内更新上次副本和当前手记，轮换实例及整库标识。旧窗口不能把导入前的草稿静默覆盖到新库。
4. 备份格式 2 包含全部版本与删除记录。支持读取原型格式 1。导入时先校验 UTF-8、结构、日期、引用与重复标识。0.4.0 在支持 Web Crypto 的环境为新文件追加 `sha256`。摘要使用不含该字段的紧凑 JSON 按原键顺序编码为 UTF-8 后计算。旧版无摘要时仍检查内容结构，预览会提示。文件上限为 64 MiB。大量记录回归使用约 1.74 MB 的样本。另用空格填充的 JSON 测试浏览器的 [字节边界](testing.md#恢复样本与导入上限)。
5. Android 打开时如果首次读取在 3.5 秒内没有回调，以同样的初始标识再读一次。两个结果中只接收先返回的一个。明确失败会显示错误，写入不自动重发。原生端在插件线程操作数据库，等主线程完成 WebView 回调通道绑定后再返回结果。
6. 数据库和示例互相独立。Service Worker 只缓存构建时列明的静态文件，安装时校验每项资源的内容。按钮更新不会强制刷新另一正在录入的标签。缓存或索引丢失时先保留手记，在设置中联网重试，避免清除站点数据。

## 活动列表与周表

活动的普通顺序使用 `order`，新增的可选字段 `pinOrder` 仅在置顶时参与显示排序。旧备份中没有该字段的置顶活动保持原相对顺序。分组时先保留分类顺序，再对组内活动排序。活动页用本机 localStorage 分标签记录折叠选择，独立于周表随手记保存的 `preferences.closed`。

## 同步与冲突

[同步控制器](../../src/ui/sync/controller.ts) 处理前台触发、重试、凭据失效和中断。[会话](../../src/ui/sync/session.ts) 打开云端连接并核对归属。[同步服务](../../src/sync/service.ts) 读取各设备快照，由[合并逻辑](../../src/sync/merge.ts) 比较实体版本向量。独立修改自动合并，同一实体的并发修改由用户在[冲突选择界面](../../src/ui/sync/ConflictReview.vue)确认。写入与失败恢复见[同步协议](sync.md#协议与故障恢复)。
