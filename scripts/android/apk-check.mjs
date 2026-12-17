import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const windows = process.platform === 'win32'
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
if (!sdk) throw Error('Set ANDROID_HOME to the Android SDK first')
const buildTools = join(sdk, 'build-tools', '37.0.0')
export const signer = join(buildTools, 'lib', 'apksigner.jar')
const tool = (name) => join(buildTools, name + (windows ? '.exe' : ''))
const run = (program, args) => execFileSync(program, args, { encoding: 'utf8', windowsHide: true })
export function inspectApk(path, packageName, candidate) {
  const { version, androidVersionCode } = JSON.parse(readFileSync('package.json', 'utf8'))
  const info = run(tool('aapt2'), ['dump', 'badging', path])
  assert(
    info.startsWith(
      "package: name='" +
        packageName +
        "' versionCode='" +
        androidVersionCode +
        "' versionName='" +
        version +
        "' ",
    ),
  )
  assert.match(info, /^minSdkVersion:'26'/m)
  assert.match(info, /^targetSdkVersion:'37'/m)
  assert.match(info, /^launchable-activity: name='app\.nianlun\.trial\.MainActivity'/m)
  assert.equal(/^application-debuggable/m.test(info), !candidate)
  const permissions = Array.from(info.matchAll(/^uses-permission[^:]*: name='([^']+)'/gm), (x) => x[1])
  assert.deepEqual(
    permissions.sort(),
    [
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.ACCESS_LOCAL_NETWORK',
      'android.permission.INTERNET',
      packageName + '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
    ].sort(),
  )
  run(tool('zipalign'), ['-c', '-P', '16', '4', path])
  const contents = run('jar', ['tf', path])
    .split(/\r?\n/)
    .filter((x) => x.startsWith('assets/') && !x.endsWith('/'))
  const expected = [
    'assets/PublicSuffixDatabase.list',
    'assets/capacitor.config.json',
    'assets/capacitor.plugins.json',
    'assets/display-features.js',
    'assets/native-bridge.js',
    'assets/public/cordova.js',
    'assets/public/cordova_plugins.js',
    ...readdirSync('dist-android', { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        join(entry.parentPath, entry.name)
          .replaceAll('\\', '/')
          .replace(/^dist-android\//, 'assets/public/'),
      ),
  ]
  assert.deepEqual(
    contents.filter((x) => !/^assets\/dexopt\/baseline\.profm?$/.test(x)).sort(),
    expected.sort(),
  )
  const certificate = candidate
    ? null
    : run('java', ['-jar', signer, 'verify', '--print-certs', path]).match(
        /certificate SHA-1 digest: ([a-f0-9]{40})/i,
      )?.[1]
  if (!candidate) assert(certificate, 'Missing APK signing certificate')
  console.log(
    'Verified packaged manifest, permissions, alignment and asset allowlist:',
    packageName,
    version,
  )
  return certificate?.toUpperCase().match(/../g)?.join(':')
}
