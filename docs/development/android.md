# Android 构建与测试

在项目根目录运行命令。准备 Node.js 24、完整的 JDK 21（含 `jar` 和 `jlink`）以及 Android SDK。需要平台 37.0、Build Tools 37.0.0 和 36.0.0、Platform Tools。配置 `JAVA_HOME` 和 `ANDROID_HOME`，将平台工具加入 PATH。使用仓库自带的 Gradle Wrapper。

## 本地构建

```sh
npm ci
npm run android:debug
```

可安装的调试包和 SHA-256 文件在 `artifacts/android/`。支持 Android 8.0（API 26）及以上，编译与目标 API 为 37。开发时可单独执行 `npm run android:sync` 将网页资源同步到 Android 工程。

| 命令 | 应用 ID | 输出与用途 |
| --- | --- | --- |
| `npm run android:debug` | `app.nianlun.trial` | `artifacts/android/nianlun-<版本>-debug.apk`，本机开发和试用 |
| `npm run android:ui` | `app.nianlun.trial.uitest` | `artifacts/avd/ui-test.apk`，独立的模拟器 UI 测试 |
| `npm run android:candidate` | `io.github.windl1n.nianlun` | `artifacts/android/nianlun-<版本>-release-unsigned.apk`，经 R8 优化，须签名后才能安装 |

[Gradle](../../android/app/build.gradle) 与 [Capacitor](../../capacitor.config.ts) 从 [package.json](../../package.json) 读取 `androidApplicationId`。调试与 UI 变体各有独立标识。保留原生入口类 `app.nianlun.trial.MainActivity`，已安装应用的启动组件保持不变。不同应用 ID 的数据各自独立，换包时按[备份迁移指南](../guide/getting-started.md#android-试用包迁移)转移手记。

构建将 `dist-android/` 同步到 WebView，运行 Robolectric 的 SQLite 和 WebDAV 单测，核对包名、版本、权限、对齐和资源白名单。候选构建另做类型检查、Debug 与 Release Lint、R8 和资源压缩。正式包的签名与校验见[发布指南](release.md#android-与-releases)。

### 网络和局域网访问

Android 的 [WebDAV 插件](../../android/app/src/main/java/app/nianlun/trial/WebDavPlugin.java)使用独立的 OkHttp 客户端，禁用重定向。正式构建要求 HTTPS。调试包仅为模拟器回环测试允许访问明文 `127.0.0.1`。S3 仍用 WebView 发起请求，需要允许 `https://localhost` 跨域访问。

Android 17（API 37）及以上访问局域网内的设备时，可在「设置 → 云端同步 → 使用局域网内的 NAS」主动申请[局域网权限](https://developer.android.com/privacy-and-security/local-network-permission)。仅使用公网服务或本地手记时无需申请。

## 调试签名

升级已安装的调试包前，先保留原调试密钥库。`npm run android:debug` 首次生成 APK 时会记录 `artifacts/android/nianlun-debug-cert.sha1`。以后打包先核对指纹，有差异就停止覆盖交付文件。这个指纹文件不能用于恢复密钥。

使用项目的 Nix Android 环境或 `scripts/env.ps1` 时，调试密钥位于 `.tools/.android/debug.keystore`，Gradle 缓存位于 `.tools/gradle/`。使用其他环境时检查 `ANDROID_USER_HOME`。以下命令在缺少调试密钥时会生成新密钥。在报告中找 `Variant: debug` 下的 `SHA1`，可与已安装调试包的指纹比对。

```sh
nix develop .#android -c ./android/gradlew -p android :app:validateSigningDebug :app:signingReport -Pandroid.builder.sdkDownload=false
```

## Linux 与 Nix

在 x86_64-linux 上阅读并同意 [Android SDK 条款](https://developer.android.com/studio/terms) 后，可用下列命令构建可安装的试用包。环境变量仅对本次命令生效。`--impure` 让 Nix 读取这项许可设置，按锁定的 nixpkgs 准备 Android 37.0、Build Tools 37 和 36。首次使用须已在项目根目录执行 `nix develop -c npm ci`。

```sh
NIXPKGS_ACCEPT_ANDROID_SDK_LICENSE=1 nix develop --impure .#android -c npm run android:debug
version=$(node -p "require('./package.json').version")
(cd artifacts/android && sha256sum -c "nianlun-$version-debug.apk.sha256")
NIXPKGS_ACCEPT_ANDROID_SDK_LICENSE=1 nix develop --impure .#android -c apksigner verify --print-certs "artifacts/android/nianlun-$version-debug.apk"
```

已有 SDK 时也可设置 `ANDROID_HOME` 指向 [SDK 目录](#本地构建)，运行 `nix develop .#android -c npm run android:debug`。用 `apksigner verify --print-certs` 核对签名证书，另用 APK 文件的 SHA-256 校验下载。

## Windows 与 PowerShell

先按[网页开发说明](testing.md#windows-与-powershell)配置 Node.js 和安装依赖。[环境脚本](../../scripts/env.ps1) 会在当前终端启用项目本地工具。

Windows 下将完整 JDK 解压到 `.tools/jdk21`，将 SDK 命令行工具放在 `.tools/sdk/cmdline-tools/latest`，也可以使用已配置的 SDK。按 [Android SDK 条款](https://developer.android.com/studio/terms) 完成授权后，再安装缺少的组件。下例使用 Command-line Tools 24 自带的 [Android CLI](https://developer.android.com/tools/agents/android-cli/commands/sdk)。在 Windows 上使用斜线分隔组件路径，避免旧包装脚本拆开参数。

```powershell
. ./scripts/env.ps1
foreach ($package in 'platform-tools', 'platforms/android-37.0', 'build-tools/37.0.0', 'build-tools/36.0.0') {
    android --sdk="$env:ANDROID_HOME" sdk install $package
    if ($LASTEXITCODE -ne 0) { throw "SDK install failed for $package" }
}
npm run android:debug
npm run android:candidate
```

## 专用 Android 模拟器

这些命令只用于可丢弃的测试环境。测试会在模拟器新建虚构手记、写入测试用下载目录、切换应用、暂时调整网络、键盘、字号及旋转。脚本先校验端口、模拟器名和设备属性。在手机上按 [手工验收表](field-testing.md) 操作。不得把模拟器结果填入真机栏。

以下为两个 AOSP x86_64 默认镜像的测试配置，均无 Google Play 服务。一次只开一台。已有同名模拟器时直接启动，勿重复创建。

| 变量 `NIANLUN_AVD_API` | AVD 名称 | SDK 系统镜像 | 分辨率和密度 | WebView |
| --- | --- | --- | --- | --- |
| `35`（默认） | `nianlun_qa` | `android-35` | 720 × 1280，320 dpi | 124 |
| `37` | `nianlun_qa37` | `android-37.0` | 1080 × 2220，440 dpi | 145 |

首次准备可在项目环境运行下列命令。只创建需要的设备。API 35 的 `config.ini` 将 `hw.lcd.width`、`hw.lcd.height`、`hw.lcd.density` 设为 720、1280、320，RAM 2 GiB、数据分区 6 GiB。API 37 保留 Pixel 3a 配置。脚本校验名称、端口、仿真标志和系统 API。两台模拟器的周表像素比较依赖表中分辨率。

```powershell
. ./scripts/env.ps1
$env:ANDROID_AVD_HOME = "$env:ANDROID_USER_HOME\avd"
android --sdk="$env:ANDROID_HOME" sdk install emulator
android --sdk="$env:ANDROID_HOME" sdk install system-images/android-35/default/x86_64
avdmanager create avd -n nianlun_qa -k 'system-images;android-35;default;x86_64' -d pixel_3a
android --sdk="$env:ANDROID_HOME" sdk install system-images/android-37.0/default/x86_64
avdmanager create avd -n nianlun_qa37 -k 'system-images;android-37.0;default;x86_64' -d pixel_3a
```

在一个 PowerShell 窗口启动独立 ADB 和无窗口模拟器，保持窗口打开。下例为 API 35，换测 API 37 时把启动命令的 AVD 名称改为 `nianlun_qa37`，并在另一个终端设置变量 `NIANLUN_AVD_API` 为 `37`。

```powershell
. ./scripts/env.ps1
$env:ANDROID_AVD_HOME = "$env:ANDROID_USER_HOME\avd"
$env:ANDROID_ADB_SERVER_PORT = '5077'
adb -P 5077 start-server
& "$env:ANDROID_HOME\emulator\emulator.exe" -avd nianlun_qa -no-window -no-snapshot -no-audio -gpu host -no-boot-anim -accel on -no-metrics -port 5580 -cores 4
```

另开一个终端。在项目根目录构建网页、试用包及独立 UI 测试包。下面脚本限定在指定的测试模拟器，只有名称和开机状态均匹配时才安装。构建过程中普通包与 UI 包共用 Gradle 的 debug 输出目录，应使用已复制到 `artifacts/` 的文件。

```powershell
. ./scripts/env.ps1
$env:ANDROID_ADB_SERVER_PORT = '5077'
$env:NIANLUN_AVD_API = '35'
$Expected = @{ '35' = 'nianlun_qa'; '37' = 'nianlun_qa37' }[$env:NIANLUN_AVD_API]
npm run build
npm run android:debug
npm run android:ui
$Device = 'emulator-5580'
$Name = adb -P 5077 -s $Device emu avd name | Select-Object -First 1
$Booted = adb -P 5077 -s $Device shell getprop sys.boot_completed
$Api = adb -P 5077 -s $Device shell getprop ro.build.version.sdk
$Emulated = adb -P 5077 -s $Device shell getprop ro.kernel.qemu
if (!$Expected -or $Name -ne $Expected -or $Booted -ne '1' -or $Emulated -ne '1' -or $Api -ne $env:NIANLUN_AVD_API) { throw 'Check QA emulator' }
$Version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
adb -P 5077 -s $Device install -r "artifacts/android/nianlun-$Version-debug.apk"
npm run test:avd
npm run test:avd:sync
npm run test:avd:cold
npm run test:avd:ui
npm run test:avd:fresh
npm run test:avd:display
npm run test:avd:reload
```

| 命令 | 边界和证据 |
| --- | --- |
| `test:avd` | 试用包的本机 SQLite、飞行模式、系统键盘、强停、系统返回、四图及 DocumentsUI 与 Chrome 双向互导。允许从相同两笔练琴样本恢复。 |
| `test:avd:sync` | 通过 `adb reverse` 将调试包连到回环 WebDAV 服务，检查系统密钥库、凭据文件双向离线迁移、双端合并、冲突选择和断开。须先运行 `test:avd`，保留回环端口 52827。 |
| `test:avd:ui` | 校验并安装 `app.nianlun.trial.uitest`。在 WebView 重用界面回归，时间可控，文件通过内存传递，另测系统文件选择器。 |
| `test:avd:fresh` | 只把独立 UI 包恢复为空白样本，模拟器关闭网络后从头记录两笔、强停重开。 |
| `test:avd:display` | 在独立包进行深色、130% 字号、横竖屏和草稿检查。开始前需已有可点选的当日活动。 |
| `test:avd:cold` | 在试用包 40 分钟样本断开模拟关联后执行。先确认记录作为参照，再强停启动 20 次。确认日期标记、文字和 40 分钟单元格已绘制，前十次比较固定分辨率的周表像素，后十次在 WebView 校验合计、备注和关联状态。每次检查 Android 进程标识变化。 |
| `test:avd:reload` | 独立包连续重载 WebView 20 次，然后用测试脚本截留首次返回，核对自动补读一次、原数值恢复、无写入。单独记录，不能替代系统强停验证。 |
| `test:avd:minified` | 先运行 `npm run android:candidate`。在只装有试用版 40 分钟样本的专用模拟器上，用 SDK 调试证书签署候选包的临时副本。检查独立空白手记、示例图表和设置，再冷启动试用版核对 40 分钟。该副本使用正式包名，不能与长期证书签名的版本在同一模拟器混装。 |

测试截图和样本留在本地 `artifacts/avd`，API 37 使用其中的 `api37` 子目录。确认模拟器名称后，在专用端口执行 `adb -P 5077 -s emulator-5580 emu kill` 停止测试模拟器。首次下载 SDK 和 Gradle 依赖需要联网，运行年轮进行本机记录不依赖这些工具。
