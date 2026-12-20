import { readdirSync, readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import { textIssues } from './content.mjs'
import { sourceIssues } from './layers.mjs'

const ignored = new Set([
  '.git',
  'node_modules',
  'dist',
  'coverage',
  'test-results',
  'playwright-report',
])
const textFile = /\.(?:[cm]?[jt]sx?|css|html|sql|mdc?|ya?ml|csv|svg|json|txt|toml|sh)$/
function projectFiles(root) {
  const files = []
  for (const item of readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, item.name)
    if (item.isSymbolicLink() || ignored.has(item.name)) continue
    if (item.isDirectory()) files.push(...projectFiles(file))
    else if (textFile.test(file) && item.name !== 'package-lock.json') files.push(file)
  }
  return files
}

const files = projectFiles('.')
const findings = []
for (const file of files) {
  const content = readFileSync(file, 'utf8')
  findings.push(...textIssues(file, content))
  if (/\.[mc]?[jt]sx?$/.test(file)) findings.push(...sourceIssues(file, content))
}
if (findings.length) {
  console.error(findings.join('\n'))
  process.exitCode = 1
} else {
  console.log('Policy checks passed for', files.length, 'text files')
}
