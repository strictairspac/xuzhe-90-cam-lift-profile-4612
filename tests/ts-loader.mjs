// 仅用于 Node 内置测试运行器：让无扩展名的相对导入（应用源码由 Vite 解析）
// 在 node:test 下也能解析到对应的 .ts 文件，并为 JSON 导入补上 Node EMS 需要的
// import attribute，不改变应用本身的导入风格。
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-zA-Z0-9]+$/.test(specifier)) {
    const base = context.parentURL ? new URL(specifier, context.parentURL) : null
    if (base) {
      for (const candidate of [base.href + '.ts', new URL(specifier + '/index.ts', context.parentURL).href]) {
        if (existsSync(fileURLToPath(candidate))) {
          return nextResolve(pathToFileURL(fileURLToPath(candidate)).href, context)
        }
      }
    }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const source = readFileSync(fileURLToPath(url), 'utf8')
    return { format: 'json', source, shortCircuit: true }
  }
  return nextLoad(url, context)
}
