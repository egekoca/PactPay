import { posix as path } from 'node:path'
import { parse } from '@babel/parser'

const allow = {
  domain: ['domain'],
  application: ['application', 'domain'],
  adapters: ['adapters', 'application', 'domain', 'contracts'],
  contracts: ['contracts'],
  ui: ['ui', 'brand', 'contracts'],
  brand: ['brand'],
  bootstrap: ['bootstrap', 'ui', 'brand', 'application', 'adapters', 'contracts', 'domain'],
}
const browserLibrary = /^(?:react|react-dom|@tanstack\/react-query|@radix-ui\/[^/]+)(?:\/|$)/
const forbiddenDomain = new Set([
  'fetch',
  'Date',
  'performance',
  'process',
  'localStorage',
  'sessionStorage',
  'window',
  'document',
  'globalThis',
  'crypto',
  'console',
  'setTimeout',
  'setInterval',
  'XMLHttpRequest',
  'WebSocket',
])

function permittedPackage(layer, request) {
  if (layer === 'domain' || layer === 'application') return false
  if (layer === 'ui' || layer === 'brand') return browserLibrary.test(request)
  if (layer === 'contracts') return request === 'zod'
  return !request.startsWith('/') && !request.startsWith('@/')
}
function permitted(file, layer, request) {
  if (!request.startsWith('.')) return permittedPackage(layer, request)
  const target = path.join(path.dirname(file), request)
  if (
    (layer === 'brand' || layer === 'ui') &&
    target.startsWith('design/') &&
    target.endsWith('.css')
  )
    return true
  const [root, next] = target.split('/')
  return root === 'src' && allow[layer].includes(next)
}

function inspect(node, visit) {
  if (!node || typeof node !== 'object') return
  if (node.type) visit(node)
  for (const [key, value] of Object.entries(node)) {
    if (['loc', 'comments', 'extra'].includes(key)) continue
    for (const child of [value].flat()) inspect(child, visit)
  }
}

function rawDependency(node) {
  if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type))
    return node.source
  if (node.type === 'ImportExpression') return node.source
  if (node.type === 'TSImportType') return node.argument ?? node.source
  if (node.type === 'TSExternalModuleReference') return node.expression
  if (
    node.type === 'CallExpression' &&
    (node.callee.name === 'require' || node.callee.type === 'Import')
  )
    return node.arguments[0] ?? {}
  return undefined
}

export function sourceIssues(file, text) {
  const report = []
  const issue = (node, rule) => report.push(`${rule} ${file}#${node.loc?.start.line ?? 1}`)
  const ast = parse(text, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx'],
    createImportExpressions: true,
  })
  for (const comment of ast.comments) {
    if (/@ts-(?:ignore|nocheck|expect-error)|biome-ignore|eslint-disable/.test(comment.value))
      issue(comment, 'CC04')
  }
  if (!file.startsWith('src/')) return report
  const layer = file.split('/')[1]
  if (!Object.hasOwn(allow, layer)) return [`AR01 ${file}`]
  inspect(ast.program, (node) => {
    const request = rawDependency(node)
    if (request && (typeof request.value !== 'string' || !permitted(file, layer, request.value)))
      issue(node, 'AR01')
    inspectUsage(node, layer, issue)
  })
  return report
}

function inspectUsage(node, layer, issue) {
  if (layer === 'domain' && usesExternalState(node)) issue(node, 'AR02')
  if (node.type === 'Identifier' && ['parseFloat', 'eval'].includes(node.name)) issue(node, 'CC05')
  if (['TSAnyKeyword', 'TSNonNullExpression'].includes(node.type)) issue(node, 'CC04')
  if (node.type === 'MemberExpression' && node.object.name === 'console') issue(node, 'CC06')
  if (oversize(node)) issue(node, 'CC03')
}
function usesExternalState(node) {
  if (node.type === 'Identifier') return forbiddenDomain.has(node.name)
  return (
    node.type === 'MemberExpression' &&
    node.object.name === 'Math' &&
    node.property.name === 'random'
  )
}
function oversize(node) {
  const kinds = [
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunctionExpression',
    'ClassMethod',
    'ObjectMethod',
  ]
  return kinds.includes(node.type) && node.loc.end.line - node.loc.start.line + 1 > 60
}
