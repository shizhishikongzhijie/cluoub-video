import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const importPattern = /(?:from\s*|import\s*)[('\"](\.\.?\/[^'\"]+)['\")]/g
export const collectGraph = (file, files = new Set()) => {
    if (files.has(file)) return files
    files.add(file)
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(importPattern)) {
        const target = resolve(dirname(file), match[1])
        if (existsSync(target)) collectGraph(target, files)
    }
    return files
}
