import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'

const extension = (await readFile(new URL('../../integrations/comfyui/jellyfish_bridge/web/jellyfish-bridge.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '')
const parentSource = ts.transpileModule(await readFile(new URL('../src/pages/aiStudio/directing/comfyBridge.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
}).outputText.replace(/export /g, '')

async function native({ embedded = true, origin = 'http://127.0.0.1:7790' } = {}) {
  const sent = [], listeners = [], loads = []
  let nodes = [{ id: 99 }], queueCalls = 0, timer
  const parent = { postMessage: (message, target) => sent.push({ ...message, target }) }
  const window = { parent, addEventListener: (_, listener) => listeners.push(listener) }
  if (!embedded) window.parent = window
  const app = {
    graph: { serialize: () => ({ nodes }) },
    queuePrompt: () => { queueCalls++ },
    registerExtension: value => { app.extension = value },
    loadGraphData: async workflow => { loads.push(workflow); nodes = workflow.nodes },
    graphToPrompt: async () => ({ workflow: { nodes }, output: { '1': { class_type: 'SaveImage', inputs: {} } } }),
  }
  vm.runInNewContext(extension, { app, api: {}, window, location: { search: `?jellyfish_origin=${encodeURIComponent(origin)}&jellyfish_session=session-a` },
    URL, URLSearchParams, structuredClone, setTimeout: () => 1, setInterval: callback => { timer = callback } })
  await app.extension?.setup()
  const receive = async (type, payload = {}, overrides = {}) => {
    await listeners[0]?.({ origin, source: parent, data: { protocol: 'jellyfish-comfy-v1', session: 'session-a', type, requestId: 'r', payload }, ...overrides })
  }
  return { app, sent, loads, receive, parent, get queueCalls() { return queueCalls }, edit: value => { nodes = value }, tick: () => timer?.() }
}

test('ordinary ComfyUI tabs and non-loopback parents keep their native queue', async () => {
  for (const options of [{ embedded: false }, { origin: 'https://unrelated.example' }]) {
    const state = await native(options)
    assert.equal(state.app.extension, undefined)
    state.app.queuePrompt()
    assert.equal(state.queueCalls, 1)
  }
})

test('new scene starts blank; saved scenes restore their own native graph', async () => {
  const state = await native()
  await state.receive('load', { sceneId: 'b', workflow: null })
  assert.equal(state.loads.at(-1).nodes.length, 0)
  await state.receive('load', { sceneId: 'a', workflow: { nodes: [{ id: 10 }] } })
  await state.receive('snapshot')
  assert.equal(state.sent.at(-1).payload.result.workflow.nodes[0].id, 10)
  assert.equal(state.sent.at(-1).payload.result.prompt['1'].class_type, 'SaveImage')
})

test('handshake waits for native startup to restore its initial graph', async () => {
  const state = await native()
  await state.receive('hello')
  assert.equal(state.sent.length, 0)
  state.app.extension.afterLoadGraph()
  await state.receive('hello')
  assert.equal(state.sent.at(-1).type, 'ready')
})

test('native core Run registers one parent request without submitting directly', async () => {
  const state = await native()
  assert.equal(await state.app.queuePrompt(), false)
  await state.app.queuePrompt()
  assert.equal(state.sent.filter(item => item.type === 'run-request').length, 1)
  assert.equal(state.queueCalls, 0)
})

test('bridge ignores wrong origin, window, protocol and old session', async () => {
  const state = await native()
  const before = state.sent.length
  for (const overrides of [{ origin: 'http://other' }, { source: {} },
    { data: { protocol: 'other', session: 'session-a', type: 'hello' } },
    { data: { protocol: 'jellyfish-comfy-v1', session: 'old-scene', type: 'hello' } }]) {
    await state.receive('hello', {}, overrides)
  }
  assert.equal(state.sent.length, before)
})

test('edits during save remain dirty and later changes emit notifications', async () => {
  const state = await native()
  await state.receive('load', { sceneId: 'a', workflow: { nodes: [{ id: 1 }] } })
  await state.receive('snapshot')
  const fingerprint = state.sent.at(-1).payload.result.fingerprint
  state.edit([{ id: 2 }])
  await state.receive('mark-saved', { fingerprint })
  assert.equal(state.sent.at(-1).payload.result.dirty, true)
  state.edit([{ id: 3 }]); state.tick()
  assert.equal(state.sent.at(-1).type, 'changed')
})

test('parent RPC rejects late replies after scene switch and accepts only current iframe', async () => {
  let listener, next = 0
  const sent = [], events = [], timers = new Map()
  const contentWindow = { postMessage: message => sent.push(message) }
  const context = vm.createContext({
    window: { addEventListener: (_, value) => { listener = value }, removeEventListener: () => { listener = undefined },
      setTimeout: callback => { timers.set(++next, callback); return next } },
    clearTimeout: id => timers.delete(id), crypto: { randomUUID: () => `request-${++next}` }, URL,
    location: { origin: 'http://127.0.0.1:7790' },
  })
  vm.runInContext(parentSource + '\nglobalThis.bridgeFactory = nativeBridge', context)
  const bridge = context.bridgeFactory({ contentWindow }, 'http://127.0.0.1:8188', 'new-scene', (...args) => events.push(args))
  const promise = bridge.request('snapshot')
  const reply = { origin: 'http://127.0.0.1:8188', source: contentWindow,
    data: { protocol: 'jellyfish-comfy-v1', session: 'old-scene', type: 'response', requestId: sent[0].requestId, payload: { result: {} } } }
  listener(reply)
  assert.equal(timers.size, 1)
  listener({ ...reply, data: { ...reply.data, session: 'new-scene' }, source: {} })
  assert.equal(timers.size, 1)
  bridge.close()
  await assert.rejects(promise, /编辑会话已切换/)
  assert.equal(timers.size, 0)
  assert.equal(events.length, 0)
})

test('native sync changes only selected primitive widgets and recompiles natively', async () => {
  const state = await native()
  const node = { id: 7, type:'PrimitiveString', title:'Prompt', widgets:[{ name:'value', value:'before' }], inputs:[] }
  const workflow = () => ({nodes:[{id:7,type:node.type,widgets_values:[node.widgets[0].value]}]})
  state.app.graph.serialize = workflow
  state.app.graph.getNodeById = id => String(id) === '7' ? node : undefined
  state.app.graphToPrompt = async () => ({workflow:workflow(),output:{'7':{class_type:node.type,inputs:{value:node.widgets[0].value}}}})
  await state.receive('editable-inputs')
  const preview = state.sent.at(-1).payload.result
  assert.equal(preview.inputs[0].input_name,'value')
  await state.receive('apply-inputs',{fingerprint:preview.fingerprint,inputs:[{node_id:'7',input_name:'value',class_type:'PrimitiveString',value:'shot prompt'}]})
  assert.equal(node.widgets[0].value,'shot prompt')
  assert.equal(state.sent.at(-1).payload.result.prompt['7'].inputs.value,'shot prompt')
  await state.receive('apply-inputs',{fingerprint:preview.fingerprint,inputs:[]})
  assert.match(state.sent.at(-1).payload.error,/已变化/)
  node.inputs = [{name:'value',link:1}]
  await state.receive('editable-inputs')
  assert.equal(state.sent.at(-1).payload.result.inputs.length,0)
})

test('native sync validates the entire edit set before touching any widget', async () => {
  const state = await native()
  const node = {id:8,type:'PrimitiveFloat',widgets:[{name:'value',value:3,options:{min:1,max:5}}],inputs:[]}
  state.app.graph.serialize = () => ({nodes:[{id:8,widgets_values:[node.widgets[0].value]}]})
  state.app.graph.getNodeById = () => node
  state.app.graphToPrompt = async () => ({workflow:{nodes:[]},output:{'8':{class_type:node.type,inputs:{value:node.widgets[0].value}}}})
  await state.receive('editable-inputs')
  const preview = state.sent.at(-1).payload.result
  await state.receive('apply-inputs',{fingerprint:preview.fingerprint,inputs:[{node_id:'8',input_name:'value',class_type:'PrimitiveFloat',value:6}]})
  assert.equal(node.widgets[0].value,3)
  assert.match(state.sent.at(-1).payload.error,/超出/)
})
