// A pre-commit check of the actual Git index. Never echo matched values.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { TextDecoder } from 'node:util'

const cwd=fileURLToPath(new URL('../',import.meta.url))
const git=(args,input)=>execFileSync('git',args,{cwd,input,windowsHide:true,maxBuffer:64*1024*1024})
const roots=new Set(['.gitignore','.gitattributes','README.md','Play.cmd','TexasHoldem.html',
  'package.json','package-lock.json','tsconfig.json','tsconfig.test.json'])
const allowed=/^(?:(?:scripts|test)\/[\w.-]+\.(?:mjs|ts)|(?:dist\/src|web)\/[\w-]+\.js|src\/[\w-]+\.ts|web\/(?:index\.html|[\w-]+\.css))$/
const patterns={
  email:/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i,
  localPath:/\b[a-z]:[\\/]|[\\/](?:Users|home|Volumes)[\\/]|file:\/\//i,
  contact:/(?:\b1[3-9]\d{9}\b|\b04\d{8}\b|\b[1-9]\d{5}(?:19|20)\d{9}[\dXx]\b)/,
  address:/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/,
  credential:/(?:-----BEGIN [^-]*PRIVATE KEY|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|npm_|xox[baprs]-|AKIA|AIza)[0-9a-zA-Z_-]{15,}|(?:api[-_]?key|password|client_secret|access_token|_authToken)\s*[:=]\s*['"][^'"]{5,})/i,
  externalUrl:/\b(?:git\x40|(?:https?|ssh|wss?|ftp):\/\/)(?!(?:registry\.npmjs\.org\/|www\.w3\.org\/2000\/svg))/i,
  binaryOrBidi:/[\0\u202a-\u202e\u2066-\u2069]/,
}
let issues=0,modules=0
const fail=(source,reason)=>{issues++;console.error(source+' — '+reason)}
function inspect(source,data) {
  let body
  try {body=new TextDecoder('utf-8',{fatal:true}).decode(data)}
  catch {fail(source,'not UTF-8 text');return}
  if (source==='TexasHoldem.html') {
    const tag=body.match(/<script type="importmap">(.+?)<\/script>/)
    if(!tag) return fail(source,'missing import map')
    let imports
    try {({imports}=JSON.parse(tag[1]))} catch {return fail(source,'invalid import map')}
    if (!imports || typeof imports!=='object') return fail(source,'missing modules')
    for (const [key,url] of Object.entries(imports)) {
      if (!/^table\/(?:web|dist\/src)\/[\w-]+\.js$/.test(key) ||
          typeof url!=='string' || !/^data:text\/javascript;base64,[A-Za-z0-9+/]+=*$/.test(url)) {
        fail(source,'unexpected module')
        continue
      }
      modules++
      inspect(key,Buffer.from(url.split(',')[1],'base64'))
    }
    body=body.replace(tag[0],'')
  }
  body=body.normalize('NFKC')
  for (const [kind,pattern] of Object.entries(patterns)) {
    const hit=pattern.exec(body)
    if (hit) fail(source+':'+body.slice(0,hit.index).split('\n').length,kind)
  }
}
const entries=git(['ls-files','--stage','-z']).toString().split('\0').filter(Boolean)
const files=[]
for (const entry of entries) {
  const parts=entry.match(/^100644 ([0-9a-f]+) 0\t(.+)$/)
  if (!parts || (!roots.has(parts[2]) && !allowed.test(parts[2]))) {
    fail('index','unexpected file, mode or conflict. Check git status.')
    continue
  }
  files.push({path:parts[2],id:parts[1]})
}
for (const path of roots) if(!files.some(f=>f.path===path)) fail(path,'required file missing from index')
const objects=git(['cat-file','--batch'],files.map(f=>f.id+'\n').join(''))
let offset=0
for (const f of files) {
  const end=objects.indexOf(10,offset)
  const [id,type,size]=objects.subarray(offset,end).toString().split(' ')
  if (id!==f.id || type!=='blob' || !Number.isSafeInteger(Number(size))) throw Error('Invalid Git object')
  offset=end+1
  inspect(f.path,objects.subarray(offset,offset+Number(size)))
  offset+=Number(size)+1
}
if (!modules) fail('bundle','no embedded modules checked')
console.log(files.length+' indexed files, '+modules+' embedded modules, '+issues+' findings.')
if (issues) process.exitCode=1
