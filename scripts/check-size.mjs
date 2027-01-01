import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { collectGraph } from './module-graph.mjs'

const budgets = JSON.parse(readFileSync(new URL('../bundle-budgets.json', import.meta.url), 'utf8'))
const sizes = new Map()
function gzipBytes(file) {
    if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(file)).byteLength)
    return sizes.get(file)
}

let failed = false
for (const [file, budget] of Object.entries(budgets)) {
    const entry = fileURLToPath(new URL('../' + file, import.meta.url))
    // Entry sizes alone miss code split out of the entry point into shared chunks.
    const graph = [...collectGraph(entry)].reduce((total, chunk) => total + gzipBytes(chunk), 0)
    console.log(
        file + ' gzip bytes: entry ' + gzipBytes(entry) + '/' + budget.maxGzipBytes +
        ', graph ' + graph + '/' + budget.maxGraphGzipBytes
    )
    if (gzipBytes(entry) > budget.maxGzipBytes || graph > budget.maxGraphGzipBytes) failed = true
}
if (failed) throw new Error('Bundle size budget exceeded')
