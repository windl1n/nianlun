# 发布指南

网页和 Android 独立构建与分发。当前仓库中的两个 GitHub Actions 工作流都需要手动触发。运行普通构建、测试或提交代码不会部署站点。

| 项目 | 配置 |
| --- | --- |
| 源码与反馈 | [windl1n/nianlun](https://github.com/windl1n/nianlun) · [GitHub Issues](https://github.com/windl1n/nianlun/issues) |
| 代码与文档 | [MIT](../../LICENSE)，Copyright (c) 2026 windl1n |
| 网页地址 | [https://windl1n.github.io/nianlun/](https://windl1n.github.io/nianlun/)，基址 `/nianlun/` |
| Android 正式包 | `io.github.windl1n.nianlun`，0.7.0 版本码为 13，后续发行须递增 |
| Android 调试包 | `app.nianlun.trial`，与正式包隔离，[迁移说明](../guide/getting-started.md#android-试用包迁移) |

## 发布前检查

- [ ] 确定版本号和发布范围。更新 [package.json](../../package.json)、[锁文件](../../package-lock.json)及[更新记录](../../CHANGELOG.md)。锁文件变更后复核 [Nix 构建](testing.md#linux-与-nix)的 `npmDepsHash`。
- [ ] 检查待公开的 Git 历史、旧原型、图标及第三方许可。排除个人备份、数据库、测试日志、签名密钥、令牌和访问凭据。不要在 `VITE_*` 变量中放入凭据，构建不需要任何云账号。
- [ ] 从私有仓库首次公开时，单独检查提交者邮箱、Issues、PR、讨论、附件、Actions 历史日志与制品。Git 扫描只覆盖版本库。参见 [GitHub 可见性说明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility)。
- [ ] 核对[数据与隐私](../guide/privacy.md)与实际托管、同步、保留和删除方式。用专用目录复核 WebDAV 和 S3，在另一台设备检查凭据备份能否恢复。
- [ ] 运行 `npm ci`、`npm run check` 和与改动相关的[浏览器](testing.md)、[同步](sync.md)、[Android](android.md)及[真机](field-testing.md)检查。记录设备、版本、校验值和已知限制。
- [ ] 检查最终产物中的 `LICENSE.txt`、`THIRD_PARTY.txt` 及静态资源。发布后再把实际可用的网址和下载入口写进首页。

## 首次公开仓库

核对待公开分支、标签和默认分支的提交号。由仓库所有者决定何时切换可见性。公开后用未登录窗口检查首页、使用指南、许可和反馈入口。确认 Issues 及安全问题的私下报告渠道可用。手动部署网页和发布安装包可以分开进行。

## Web 与 Pages

1. 按[网页构建指南](testing.md)验证默认路径。重载 `/nianlun/#/ring`，检查清单的 `id`、`scope`、`start_url` 和离线访问。自托管时可在构建前设置 `NIANLUN_BASE` 为 `/` 或以斜线开头和结尾的目录路径。
2. 核对同一来源下的其他项目。路径可以区分安装入口，浏览器的 IndexedDB 和脚本访问权限却按来源划分。WebDAV 和 S3 跨域规则使用 `https://windl1n.github.io`，不含 `/nianlun/`。
3. 在仓库中将 Pages 源设为 GitHub Actions，检查 `github-pages` 环境和默认分支。工作流默认从仓库名生成路径，可用仓库变量 `NIANLUN_BASE` 覆盖。部署不需要同步密钥。
4. 准备公开部署时，在默认分支手动运行 [Pages 工作流](../../.github/workflows/pages.yml)，输入完整仓库名 `windl1n/nianlun`。工作流先运行默认路径回归，再按目标路径构建并部署 `dist/`。**该操作会公开站点。**
5. 在实际来源检查首次访问、离线重开、已安装的 PWA 更新及存储服务的跨域访问。更换来源前提示用户导出备份。回退时选用兼容当前数据库的版本，并保留站点数据。

## Android 与 Releases

1. 核对 `androidVersionCode` 高于已分发的安装包。按[构建指南](android.md)运行 `npm run android:candidate`，或使用[手动工作流](../../.github/workflows/android-candidate.yml)生成未签名候选包。检查 APK 及同名的 SHA-256 文件。工作流不接触正式签名，也不创建 Release。
2. 按 [Android 签名说明](https://developer.android.com/studio/publish/app-signing)在受控环境使用 [apksigner](https://developer.android.com/tools/apksigner) 签署已对齐的 APK。密钥库与口令分开保管并验证备份可恢复。避免将口令放进命令行或日志。
3. 用 `apksigner verify --verbose --print-certs <已签名的.apk>` 验签。长期签名的证书 SHA-256 应为 `fdc5bcb8909974fefd5f919fcd0844a6feb6dc1b83a65a89bac5b605e9d570cd`。更新包须沿用同一证书。
4. 为最终签名文件重新生成 SHA-256。测试空白安装和同证书覆盖升级，检查 SQLite 手记、离线重开、导出恢复和已保存的凭据。签名后的 APK 与未签名文件具有不同校验值。
5. 使用对应提交和标签准备 GitHub Release 草稿，只附最终签名 APK、对应校验文件和更新说明。检查发布范围、已知限制及从试用包迁移的步骤。出现问题时发布更高版本码的修复包。
