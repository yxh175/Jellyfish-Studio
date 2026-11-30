// Jellyfish-Studio: allow an explicit development API without reading a stale server.
import { writeFile } from 'node:fs/promises'
const url = process.env.OPENAPI_URL || 'http://127.0.0.1:8000/openapi.json'
const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
if (!response.ok) throw new Error(`OpenAPI fetch failed: ${response.status}`)
const schema = await response.json()
if (!schema.openapi || !schema.paths) throw new Error('Invalid OpenAPI document')
await writeFile(new URL('../openapi.json', import.meta.url), JSON.stringify(schema))
console.log(`Loaded OpenAPI from ${url}`)
