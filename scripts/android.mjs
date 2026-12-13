import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

const windows = process.platform === 'win32'
const tasks = [':app:assembleDebug', ':app:testDebugUnitTest', '--console', 'plain']
const result = spawnSync(
  windows ? 'cmd.exe' : './gradlew',
  windows ? ['/d', '/s', '/c', 'gradlew.bat', ...tasks] : tasks,
  {
    cwd: 'android',
    stdio: 'inherit',
    windowsHide: true,
  },
)
if (result.status !== 0) process.exit(result.status ?? 1)
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = 'artifacts/android'
mkdirSync(dir, { recursive: true })
const dest = dir + '/nianlun-' + version + '-debug.apk'
copyFileSync('android/app/build/outputs/apk/debug/app-debug.apk', dest)
const sha = createHash('sha256').update(readFileSync(dest)).digest('hex')
writeFileSync(dest + '.sha256', sha + '  ' + basename(dest) + '\n')
console.log(dest, sha)
