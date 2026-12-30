<p align="center">
  <img src="public/icon-192.png" width="84" alt="年轮应用图标">
</p>

<h1 align="center">年轮 · Nianlun</h1>

<p align="center">一本离线可用的时间手记。记下今天花了多久，也记得上次读到哪一页。</p>

<p align="center">
  <a href="https://windl1n.github.io/nianlun/"><strong>打开网页版</strong></a> ·
  <a href="https://github.com/windl1n/nianlun/releases/latest"><strong>下载 Android 版</strong></a>
  <a href="https://github.com/windl1n/nianlun/releases/latest"><img src="https://img.shields.io/github/v/release/windl1n/nianlun?label=Android&amp;color=324a7e" alt="最新 Android 版本" align="middle"></a>
</p>

<p align="center">
  <a href="docs/guide/getting-started.md">使用指南</a> ·
  <a href="docs/guide/privacy.md">数据与隐私</a> ·
  <a href="CHANGELOG.md">更新记录</a> ·
  <a href="CONTRIBUTING.md">参与开发</a> ·
  <a href="https://github.com/windl1n/nianlun/issues">反馈问题</a>
</p>

<p align="center">
  <img src="docs/images/week.png" alt="记录页，在周表里查看练琴时长和阅读进度" width="31%">
  <img src="docs/images/months.png" alt="十二月轮，把一年里每一天的投入排成十二圈" width="31%">
  <img src="docs/images/years.png" alt="历年星轨，对照六年的月度投入" width="31%">
</p>

练琴 20 分钟，读到第 126 页，看完第 8 集。年轮把这些记录放在一张周表里。想回顾时，可以看这个月练了多少天、哪几个月投入最多，或对照过去几年的同一段时间。

- **随手记录**　点日期格填写时长、进度和备注。漏记可以补，记错可以改。
- **跟踪活动**　按分类折叠活动，把常用项置顶并拖动排序。暂停、完成或再来一遍时，之前的记录都会保留。
- **回顾投入**　从月轮、十二月轮、年轮和历年四种视图查看原始时长或按有效度折算的时长。
- **自己保管数据**　无需注册。可用 JSON 备份手记，也可通过 [WebDAV](docs/guide/webdav.md) 或 [S3 兼容存储](docs/guide/s3.md) 在设备间同步。两种服务可分别保存和测试凭据，同一时间只启用一种。换设备时支持单独[加密导出和恢复同步凭据](docs/guide/credentials.md)。

## 开始使用

- **网页与 PWA**　[打开年轮](https://windl1n.github.io/nianlun/)，在「设置 → 离线与更新」看到「离线资源已就绪」后即可断网使用。支持安装的浏览器还可以把年轮添加到桌面。
- **Android 8.0 及以上**　下载 [0.7.0 签名安装包](https://github.com/windl1n/nianlun/releases/download/v0.7.0/nianlun-0.7.0-release.apk)和 [SHA-256 校验文件](https://github.com/windl1n/nianlun/releases/download/v0.7.0/nianlun-0.7.0-release.apk.sha256)。升级前请先备份，原试用包用户请按[迁移步骤](docs/guide/getting-started.md#android-试用包迁移)保留手记。

首次打开时点「先看看示例手记」，在周表点一个格子记下时间，再到「年轮」查看变化。退出示例时会丢弃试记。需要整理自己的活动时，参见[分类和置顶排序](docs/guide/getting-started.md#整理活动与置顶排序)。

### 本机运行

在项目根目录使用 Node.js 24 和 npm 运行以下命令。Linux 用户也可以直接用 `nix run .`。

```sh
npm ci
npm run build
npm run preview
```

打开 [http://localhost:4173/nianlun/](http://localhost:4173/nianlun/)。上方截图来自内置的虚构手记。Android 用户可按[构建指南](docs/development/android.md)生成独立的调试包。

**换设备、换网址或卸载之前，先在「设置 → 本地数据」导出备份。** 浏览器按来源和用户资料保存手记，Android 将手记保存在应用内。导入手记会替换整本手记。手记备份和云端快照含明文备注，不含同步凭据，请妥善保管。

## 项目文档

- [使用指南](docs/guide/getting-started.md)介绍离线安装、补记、备份和从试用包迁移的步骤。
- [文档索引](docs/README.md)收录同步配置、架构、测试和发布流程。
- [贡献指南](CONTRIBUTING.md)说明如何运行开发环境、报告问题和提交改动。涉及手记或凭据安全的问题请先读[安全反馈说明](SECURITY.md)。

## 许可

代码与文档采用 [MIT 许可证](LICENSE)，© 2026 windl1n。年轮名称与应用图标作为项目标识单独保留。第三方组件沿用各自的许可，构建产物附带 `LICENSE.txt` 和 `THIRD_PARTY.txt`。
