# 安全反馈

如果发现可能泄露手记、同步凭据或导致未授权访问的问题，请先私下报告。普通使用问题和改进建议可以提交到 [Issues](https://github.com/windl1n/nianlun/issues)。

在仓库的「Security」页面选择「Report a vulnerability」，参见 [GitHub 私下报告指南](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)。如果没有该入口，可在 Issues 仅请求维护者提供私下联系渠道，请勿公开问题细节。

报告中请说明年轮版本、操作系统、浏览器或 WebView 版本、受影响的功能和复现步骤。请用虚构数据，移除账号、地址、密钥、完整日志和真实手记。维护者不会要求你提供备份口令或账户密码。

如凭据已经暴露，请在对应的 WebDAV 或 S3 服务端撤销或轮换。仅在应用中断开同步不会撤销服务端凭据。更多信息见[数据与隐私](docs/guide/privacy.md)。
