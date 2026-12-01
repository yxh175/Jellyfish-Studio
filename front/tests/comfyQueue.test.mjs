import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/pages/aiStudio/directing/comfyQueue.ts',import.meta.url),'utf8')
const { outputText } = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}})
const { canQueueScene, makeBatch, readBatchReceipt } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
const row = (id, extra={}) => ({ sequence_id:id, title:id, position:0, revision:2, production_version:3, completed:false, readiness:'ready', ...extra })

test('completed, active and unprepared scenes never enter the default selection',() => {
  assert.ok(canQueueScene(row('a')))
  for (const extra of [{completed:true},{active_task_id:'queued'},{readiness:'unconfigured'},{readiness:'missing_image'}]) {
    assert.equal(canQueueScene(row('a',extra)),false)
  }
})

test('batch preserves reviewed revisions and scene order for only selected identities',() => {
  const items = [row('a'),row('b',{revision:7}),row('c')]
  const batch = makeBatch(items,['b','a','unknown'],'receipt')
  assert.deepEqual(batch,{request_id:'receipt',items:[
    {sequence_id:'a',expected_revision:2,expected_production_version:3},
    {sequence_id:'b',expected_revision:7,expected_production_version:3},
  ]})
  items[0].revision = 10
  assert.equal(batch.items[0].expected_revision,2)
})

test('uncertain batch receipt survives reload unchanged and damaged storage is rejected',() => {
  const batch = makeBatch([row('a')],['a'],'same-request')
  assert.deepEqual(readBatchReceipt(JSON.stringify(batch)),batch)
  for (const value of [null,'bad','null','{}','{"request_id":"x","items":[]}',
    '{"request_id":"x","items":[null]}','{"request_id":"x","items":[{"sequence_id":"a","expected_revision":-1,"expected_production_version":2}]}']) {
    assert.equal(readBatchReceipt(value),undefined)
  }
})
