# 参与年轮开发

欢迎通过 [GitHub Issues](https://github.com/windl1n/nianlun/issues) 反馈问题或提出建议。描述你的使用场景、操作步骤、预期和实际结果。涉及显示问题时，附上平台、窗口宽度和浏览器或 WebView 版本会很有帮助。

请用示例手记或虚构数据复现。公开讨论中请勿上传真实手记、凭据文件、备份口令、邮箱、密钥、同步响应、完整日志或含个人信息的截图。

涉及凭据泄露、越权访问或其他安全风险，请按[安全反馈说明](SECURITY.md)私下报告。

## 本地开发

需要 Node.js 24 和 npm，具体版本见 [.node-version](.node-version)。Linux 也可以先进入 `nix develop`。只开发网页时，无需 Android SDK 或云账号。

```sh
npm ci
npm run dev
```

按终端显示的地址访问。开发与预览使用不同端口，浏览器会分开保存手记。测试离线更新请使用生产构建，见[网页构建与测试](docs/development/testing.md)。

## 修改从哪里开始

| 改动 | 相关目录 |
| --- | --- |
| 周表、活动、图表交互、设置和同步界面 | [src/ui](src/ui) 按功能划分，共用控件在 [components](src/ui/components) |
| 日期、时长、进度和导入格式 | [src/domain](src/domain) |
| 统计绘图与主题 | [src/charts](src/charts) 和 [src/styles](src/styles) |
| 本机存储、原生桥、云端合并 | [src/storage](src/storage)、[android](android) 和 [src/sync](src/sync) |
| 构建、产物检查和回归 | [scripts](scripts) 和 [tests](tests) |

[架构说明](docs/development/architecture.md)包含写入、恢复和冲突处理规则。旧原型保留在 [archive/prototype](archive/prototype)，迁移测试会读取它的导出文件。

## 提交改动

1. 让一次改动围绕一个问题。修复缺陷时尽量补上可重现的测试，改动用户操作时同步更新[使用指南](docs/guide/getting-started.md)。
2. 运行相关检查。首次运行浏览器测试可执行 `npx playwright install chromium`，或设置 `CHROME_BIN` 指向已有浏览器。
3. 在拉取请求中说明用户能观察到的变化、验证方式和未覆盖的平台。界面变化可以附示例手记的截图。

```sh
npm run check
```

上面的命令包含类型检查、网页构建与产物校验、单元测试和 Chromium 回归。改动原生代码时另见 [Android 构建](docs/development/android.md)，涉及云端时见[同步验证](docs/development/sync.md)。代码格式遵循 [.prettierrc](.prettierrc)。

请保留旧备份的读取能力。修改存储或同步格式时，说明升级、失败恢复与旧版兼容性。构建产物、调试资料和本地配置留在 Git 忽略的目录。提交前用 `git diff --check` 检查差异。

项目代码与文档采用 [MIT 许可证](LICENSE)。引入第三方代码或素材时请保留来源与许可信息。
