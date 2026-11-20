// 从 public/logo.svg 生成各尺寸 PNG 图标（favicon / apple-touch-icon）
// 用法：bun scripts/gen-icons.cjs
const fs = require('fs')
const path = require('path')
const sharp = require('sharp')

async function main() {
  const svgPath = path.join(process.cwd(), 'public', 'logo.svg')
  const svg = fs.readFileSync(svgPath)
  const targets = [
    [512, 'icon-512.png'],
    [192, 'icon-192.png'],
    [180, 'apple-touch-icon.png'],
    [64, 'icon-64.png'],
    [32, 'icon-32.png'],
  ]
  for (const [size, file] of targets) {
    await sharp(svg, { density: 512 }).resize(size, size).png().toFile(path.join(process.cwd(), 'public', file))
    console.log('generated', file, size + 'x' + size)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
