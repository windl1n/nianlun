# v0.6 交互原型与验证

这是存档的原型，当前应用见[项目首页](../../README.md)。直接打开 [index.html](index.html) 可以在浏览器离线体验，不需要安装依赖。默认载入示例。这里的测试只检查原型，正式应用的兼容性用例见[原型备份导入测试](../../tests/e2e/legacy.spec.ts)。

## 源码与构建

`src/` 中，`data.js` 管理原型数据，`main.js`、`category.js` 和 `modal.js` 处理主要界面。`ring.js`、`marks.js`、`sky.js` 提供绘图逻辑，`actions.js` 负责交互，`preferences.js` 和 `search.js` 提供偏好和搜索。图标依赖 Lucide，构建时嵌入图标及许可。

本目录单独管理原型依赖。已使用 Node.js 22、npm 和本机 Chrome 验证。以下命令在 `archive/prototype` 目录内执行。

```sh
npm ci
npm run check
npm run build
npm test
npm run reproduce
```

- `check` 核对重建结果与基准文件。`build` 写入 `preview.html`，保留原来的 `index.html`。
- `test` 使用 Playwright。Windows 默认检测常用 Chrome 安装位置。其他环境可以设置 `CHROME_BIN` 指向本机浏览器，或先运行 `npx playwright install chromium`。截图默认写在 `test-results/`，可通过 `NIANLUN_SHOTS` 改变目录。
- `reproduce` 单独打印已知问题的观察结果，不计入通过的回归测试。跨日、写入失败和多个标签页的理想行为见 [开发计划](../initial-plan.md)。

## 测试覆盖

| 脚本 | 重点 |
| --- | --- |
| ledger | 记一笔、修改、撤销、历史补录、进度、备份和触摸操作 |
| navigation | 移动端导航、连续加载、分类、组合、真实月份占比 |
| radial | 月轮、年轮、十二月轮、星轨、有效时长和闰年 |
| filters | 活动状态、临时筛选、新建、编辑和删除组合 |
| preferences | 搜索、隐藏勾选、默认偏好、重开和旧备份 |
| history | 多年轨道、比例、有效度边界和空数据 |
| widths | 四个页面在 18 种视口宽度下的横向边界 |
| large-list | 大量活动、窄屏、输入与筛选操作 |

测试使用独立浏览器上下文和模拟日期，避免样本随着运行日期漂移。原型中包含三项已知问题，浏览器测试不能替代正式 Android 安装包的真机测试。
