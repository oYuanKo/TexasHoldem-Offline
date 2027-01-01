// Bundle the local ESM graph into an import map. No server, npm install or network.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, relative, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(resolve(root, file), 'utf8').replaceAll('\r\n', '\n')
const imports = {}
function include(file) {
  const key = 'table/' + file
  if (key in imports) return key
  imports[key] = ''
  const source = read(file).replace(/(from\s+)(['"])(\.\.?\/[^'"]+)\2/g, (_, from, quote, path) => {
    const pathName = relative(root, resolve(root, dirname(file), path)).split(sep).join('/')
    return from + quote + include(pathName) + quote
  })
  imports[key] = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  return key
}
const main = include('web/app.js')
const map = JSON.stringify({ imports })
const entry = "import '" + main + "'"
const hash = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'"
const page = read('web/index.html')
  .replace("script-src 'self'", "script-src data: " + hash(map) + ' ' + hash(entry))
  .replace(/<link rel="stylesheet" href="\.\/([\w-]+\.css)">/g, (_,css) => '<style>' + read('web/' + css) + '</style>')
  .replace('<script type="module" src="./app.js"></script>', () =>
    `<script type="importmap">${map}</script><script type="module">${entry}</script>`)
if (process.argv.includes('--check')) {
  if (read('TexasHoldem.html') !== page) throw Error('TexasHoldem.html is stale. Run npm run table.')
  console.log(`Offline page matches all ${Object.keys(imports).length} bundled modules and styles.`)
} else writeFileSync(resolve(root, 'TexasHoldem.html'), page)
