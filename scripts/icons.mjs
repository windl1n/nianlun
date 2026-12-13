import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const color = '#195845'
const rings = `<g fill="none" stroke="#f6f7ef" stroke-width="10">
<path d="M251 96 C343 85 417 161 418 248 C419 340 362 409 275 420 C176 431 94 350 94 257 C94 164 161 100 251 96Z"/>
<path d="M242 137 C309 127 368 167 375 240 C383 309 337 378 270 378 C199 378 135 330 135 252 C135 189 185 148 242 137Z"/>
<path d="M256 174 C300 174 337 216 333 263 C328 310 299 337 252 337 C211 337 170 301 176 247 C184 202 210 174 256 174Z"/>
<path d="M257 213 C283 214 296 233 295 260 C294 285 275 299 249 296 C226 294 212 277 215 252 C218 227 233 212 257 213Z"/>
</g><circle cx="255" cy="255" r="14" fill="#f2c77a"/>`
const svg = (shape, scale = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${shape}<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${rings}</g></svg>`
const square = (rx = 0) => `<rect width="512" height="512" rx="${rx}" fill="${color}"/>`
const icon = svg(square(112), 1.08)
const mask = svg(square(), 0.9)
const png = async (file, text, size) =>
  sharp(Buffer.from(text), { density: 200 }).resize(size, size).png().toFile(file)
await mkdir('public', { recursive: true })
await writeFile('public/icon.svg', icon + '\n')
for (const size of [192, 512, 180]) await png('public/icon-' + size + '.png', icon, size)
await png('public/maskable-512.png', mask, 512)
const res = 'android/app/src/main/res/'
for (const [name, size] of Object.entries({
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
})) {
  const prefix = res + 'mipmap-' + name + '/ic_launcher'
  await png(prefix + '.png', icon, size)
  await png(prefix + '_round.png', svg(square(256)), size)
  await png(prefix + '_foreground.png', svg('', 0.86), size * 2.25)
}
