// contact sheet: several screenshots on one image
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const [out, width, ...files] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage({ viewport: { width: +width, height: 100 } })
await p.setContent(`<body style="margin:0;background:#888;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;font:14px sans-serif">${files.map(f => `<figure style="margin:0"><figcaption>${f.split(/[\\/]/).pop()}</figcaption><img style="height:560px;max-width:${+width}px;object-fit:contain" src="data:image/png;base64,${readFileSync(f).toString('base64')}"></figure>`).join('')}</body>`)
await p.screenshot({ path: out, fullPage: true }); await b.close()
