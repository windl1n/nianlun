// Generate a local inspection page with real, freshly captured browser views.
// Nothing here is copied to dist, Android assets, or the Pages artifact.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
const output = 'artifacts/review'
const modes = {
  home: '记录',
  entry: '记一笔',
  activities: '活动',
  new: '新建活动',
  month: '月轮',
  stack: '十二月轮',
  year: '年轮',
  years: '历年',
  settings: '设置',
  first: '首次打开',
}
const screens = ['320-dark', '360-light', '390-dark', '640-light', '768-dark', '1024-light', '1440-dark']
const small = ['320x568', '320x640', '360x568', '375x630', '360x708', '392x735', '390x780']
const compact = ['592x336', '568x320', '480x320', '320x480', '640x520']
const files = [
  ...compact.map((size) => 'compact-' + size),
  ...screens.flatMap((size) => Object.keys(modes).map((mode) => size + '-' + mode)),
  ...small.flatMap((size) => ['empty-' + size, 'two-' + size]),
  '568-landscape',
  '1440-dark-preview',
]
const started = Date.now()
execFileSync(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', 'surfaces.spec.ts', '--workers=1'],
  {
    env: { ...process.env, NIANLUN_REVIEW: '1', NIANLUN_TEST_AVD: '0' },
    stdio: 'inherit',
    windowsHide: true,
  },
)
for (const file of files) {
  const path = join(output, file + '.png')
  assert.ok(statSync(path).mtimeMs >= started - 1000, 'Missing new capture ' + file)
  const { width, height, format } = await sharp(path).metadata()
  assert.equal(format, 'png')
  const dimensions = file.match(/(\d+)(?:x(\d+))?/)
  assert.equal(width, Number(dimensions[1]))
  if (dimensions[2]) assert.equal(height, Number(dimensions[2]))
}
const select = (options, selected) =>
  options
    .map((k) => {
      const name = k.replace('-dark', ' px · 深色').replace('-light', ' px · 浅色')
      return `<option value="${k}" ${selected === k ? 'selected' : ''}>${name}</option>`
    })
    .join('')
const tabs = Object.entries(modes)
  .map(([k, v]) => `<button type="button" data-view="${k}" aria-pressed="${k === 'home'}">${v}</button>`)
  .join('')
const link = (s, text) => `<a href="${s}.png" target="_blank" rel="noopener">${text}</a>`
const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>年轮 · 本机视觉审查</title>
<style>
*{box-sizing:border-box}
:root{font:15px/1.6 "Microsoft YaHei",sans-serif;color:#1d302b;background:#f6f7f3}
body{max-width:1500px;margin:auto;padding:clamp(16px,3vw,48px)}
header,nav,label{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
h1{font:700 clamp(24px,3.2vw,39px)/1.3 "Noto Serif SC",serif;color:#123f33;margin:0 auto 0 0}
header span,small{color:#5b7068}
nav{padding:15px 0 18px;gap:6px;border-bottom:1px solid #dbe4df;margin-bottom:18px}
button,select{appearance:auto;font:inherit;color:#195845;border:1px solid #dbe4df;padding:6px 13px;background:#fff;border-radius:10px;cursor:pointer}
button[aria-pressed=true]{background:#195845;border-color:#195845;color:white}
button:hover,select:hover{border-color:#195845}
a{color:#195845;text-underline-offset:4px}
a:focus-visible,button:focus-visible,select:focus-visible{outline:3px solid #b56b36;outline-offset:3px}
main{display:grid;grid-template-columns:minmax(285px, 0.36fr) 1fr;gap:clamp(14px,2vw,32px)}
figure{margin:0;min-width:0}
label{justify-content:space-between;margin:0 0 12px;font-weight:600}
label select{font-weight:400;font-size:14px}
figure a{display:block;width:fit-content;margin:auto}
img{display:block;max-width:100%;height:auto;border-radius:14px;box-shadow:0 1px 4px #123f331b}
summary{font-weight:bold;cursor:pointer}
details{margin-top:28px;background:white;padding:18px 20px;border-radius:14px}
ul{padding-left:20px}li{margin:8px 0}
@media (max-width:780px){main{grid-template-columns:1fr}body{padding:16px}button{padding:6px 10px}}
</style></head>
<body>
<header><h1>年轮 · 视觉审查</h1><span>v${version}　/　本机 Chrome</span></header>
<p>选一个页面，对照窄屏和宽屏。点击截图查看原图。画面使用空白库和示例手记，浏览器视口不代表实体设备。</p>
<nav aria-label="页面">${tabs}</nav>
<main>
<figure><label>手机布局 <select id="narrow">${select(screens.slice(0, 4), '360-light')}</select></label>
<a target="_blank" rel="noopener"><img alt="手机布局"></a></figure>
<figure><label>宽屏布局 <select id="wide">${select(screens.slice(4), '1024-light')}</select></label>
<a target="_blank" rel="noopener"><img alt="宽屏布局"></a></figure>
</main>
<details><summary>检查悬浮按钮、横屏和手机预览</summary>
<ul>${small.map((size) => `<li>${size.replace('x', ' × ')}　${link('empty-' + size, '空白手记')}　${link('two-' + size, '记完两笔')}</li>`).join('')}
${compact.map((size) => `<li>${link('compact-' + size, size.replace('x', ' × ') + ' 周表与顶部录入')}</li>`).join('')}
<li>${link('568-landscape', '568 × 320 横屏录入')}</li>
<li>${link('1440-dark-preview', '桌面内的手机预览')}</li></ul></details>
<script>
const choices=[...document.querySelectorAll('[data-view]')]
function draw() {
  const view=choices.find(b=>b.getAttribute('aria-pressed')==='true')
  for(const panel of document.querySelectorAll('figure')){
    const size=panel.querySelector('select')
    const file=size.value+'-'+view.dataset.view+'.png'
    const image=panel.querySelector('img')
    panel.querySelector('a').href=file
    image.alt=size.selectedOptions[0].textContent+' · '+view.textContent
    image.src=file
  }
}
for (const button of choices) button.onclick=()=>{
  for(const other of choices)other.setAttribute('aria-pressed',String(other===button))
  draw()
}
document.addEventListener('change',draw)
draw()
</script></body></html>`
writeFileSync(join(output, 'index.html'), html)
console.log('Verified', files.length, 'captures in', join(output, 'index.html'))
