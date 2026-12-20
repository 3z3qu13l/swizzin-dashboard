// Builds dist/swizdash.tar.gz and its checksum: what `box install swizdash` downloads.
// The server runs straight from its TypeScript sources (Node strips the types), so no build step.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const stage = join(dist, 'swizdash')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

if (!existsSync(join(dist, 'public', 'index.html'))) {
  console.error('dist/public is missing: run npm run build first')
  process.exit(1)
}

rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
cpSync(join(dist, 'public'), join(stage, 'public'), { recursive: true })
cpSync(join(root, 'server', 'src'), join(stage, 'server'), { recursive: true })
cpSync(join(root, 'catalog'), join(stage, 'catalog'), { recursive: true })
cpSync(join(root, 'helper'), join(stage, 'helper'), { recursive: true })
for (const f of ['LICENSE', 'README.md', 'CHANGELOG.md']) if (existsSync(join(root, f))) cpSync(join(root, f), join(stage, f))
writeFileSync(join(stage, 'package.json'), `${JSON.stringify({ name: pkg.name, version: pkg.version, type: 'module', private: true, features: pkg.features }, null, 2)}\n`)

// Reproducible: same sources, same bytes, so the checksum swizzin pins can be checked against a local build.
// Needs GNU tar (`gtar` on macOS); the Release workflow runs on Linux, where it is `tar`.
const gnuTar = ['tar', 'gtar'].find((bin) => {
  try {
    return execFileSync(bin, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).includes('GNU tar')
  } catch {
    return false
  }
})
rmSync(join(dist, 'swizdash.tar'), { force: true })
rmSync(join(dist, 'swizdash.tar.gz'), { force: true })
if (gnuTar) {
  const epoch = process.env.SOURCE_DATE_EPOCH || commitTime()
  const flags = ['--sort=name', `--mtime=@${epoch}`, '--owner=0', '--group=0', '--numeric-owner', '--mode=a+rX,u+w,go-w']
  execFileSync(gnuTar, ['-cf', 'swizdash.tar', ...flags, 'swizdash'], { cwd: dist, stdio: 'inherit' })
  execFileSync('gzip', ['-n', 'swizdash.tar'], { cwd: dist, stdio: 'inherit' })
} else {
  if (process.env.CI) {
    console.error('GNU tar is missing: the release archive must be reproducible')
    process.exit(1)
  }
  console.warn('GNU tar is missing (brew install gnu-tar): this archive is not reproducible')
  execFileSync('tar', ['-czf', 'swizdash.tar.gz', '--owner=0', '--group=0', 'swizdash'], { cwd: dist, stdio: 'inherit' })
}
// `sha256sum -c` format, checked by box before it installs anything
const sum = createHash('sha256').update(readFileSync(join(dist, 'swizdash.tar.gz'))).digest('hex')
writeFileSync(join(dist, 'swizdash.tar.gz.sha256'), `${sum}  swizdash.tar.gz\n`)
console.log(`dist/swizdash.tar.gz, version ${pkg.version}`)

// The last commit's time, so a rebuild of a tag gives the same dates; 0 outside a git checkout
function commitTime() {
  try {
    return execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    console.warn('No git commit to date the archive from: SOURCE_DATE_EPOCH=0')
    return '0'
  }
}
