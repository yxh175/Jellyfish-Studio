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
  const sent = [], listeners = [], loads = [], handlers = new Map()
  let nodes = [{ id: 99 }], queueCalls = 0, timer
  const parent = { postMessage: (message, target) => sent.push({ ...message, target }) }
  const window = { parent, addEventListener: (name, listener) => { listeners.push(listener); handlers.set(name, listener) } }
  if (!embedded) window.parent = window
  const app = {
    graph: { serialize: () => ({ nodes }) },
    queuePrompt: () => { queueCalls++ },
    registerExtension: value => { app.extension = value },
    loadGraphData: async workflow => { loads.push(workflow); nodes = workflow.nodes },
    graphToPrompt: async () => ({ workflow: { nodes }, output: { '1': { class_type: 'SaveImage', inputs: {} } } }),
  }
  const api = {}
  vm.runInNewContext(extension, { app, api, window, location: { search: `?jellyfish_origin=${encodeURIComponent(origin)}&jellyfish_session=session-a` },
    URL, URLSearchParams, structuredClone, FormData, File, setTimeout: () => 1, setInterval: callback => { timer = callback } })
  await app.extension?.setup()
  const receive = async (type, payload = {}, overrides = {}) => {
    await listeners[0]?.({ origin, source: parent, data: { protocol: 'jellyfish-comfy-v1', session: 'session-a', type, requestId: 'r', payload: { leaseId: 'owner-a', cacheKey: payload.sceneId + JSON.stringify(payload.workflow), ...payload } }, ...overrides })
  }
  return { app, api, window, handlers, sent, loads, receive, parent, get queueCalls() { return queueCalls }, edit: value => { nodes = value }, tick: () => timer?.() }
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
  await state.receive('attach', { sceneId: 'b', workflow: null })
  assert.equal(state.loads.at(-1).nodes.length, 0)
  await state.receive('attach', { sceneId: 'a', workflow: { nodes: [{ id: 10 }] } })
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
  await state.app.queuePrompt()
  assert.equal(state.sent.length, 0, 'hidden editor cannot submit a run')
  await state.receive('attach', { sceneId: 'a', workflow: null })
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
  await state.receive('attach', { sceneId: 'a', workflow: { nodes: [{ id: 1 }] } })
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
  await state.receive('attach', { sceneId: 'a', workflow: null })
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
  await state.receive('attach', { sceneId: 'a', workflow: null })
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

test('same saved configuration resumes without reloading; new revision loads and old leases cannot edit', async () => {
  const state = await native()
  const body = { sceneId: 'shot-a', cacheKey: 'a:1', workflow: { nodes: [{ id: 1 }] } }
  await state.receive('attach', body)
  state.edit([{ id: 2 }])
  await state.receive('detach')
  await state.receive('attach', { ...body, leaseId: 'owner-b' })
  assert.equal(state.loads.length, 1)
  assert.equal(state.sent.at(-1).payload.result.dirty, true)
  await state.receive('load', { workflow: { nodes: [] } })
  assert.match(state.sent.at(-1).payload.error, /已切换/)
  assert.equal(state.loads.length, 1)
  await state.receive('attach', { ...body, cacheKey: 'a:2', leaseId: 'owner-c' })
  assert.equal(state.loads.length, 2)
  assert.equal(state.sent.at(-1).payload.result.dirty, false)
})

test('switching shots reuses the workflow object returned by native ComfyUI', async () => {
  const state = await native(), nativeWorkflow = {path:'Jellyfish.json'}, args = []
  const previous = state.app.loadGraphData
  state.app.loadGraphData = async (...values) => { args.push(values); await previous(values[0]); return nativeWorkflow }
  await state.receive('attach',{sceneId:'a',workflow:null})
  await state.receive('attach',{sceneId:'b',workflow:null})
  assert.equal(args[1][3], nativeWorkflow)
})

test('graph loads are serialized across leases so a late load never replaces the next shot', async () => {
  const state = await native()
  let release
  const previous = state.app.loadGraphData
  state.app.loadGraphData = async workflow => {
    if (workflow.nodes[0]?.id === 1) await new Promise(resolve => { release = resolve })
    return previous(workflow)
  }
  const a = state.receive('attach', { sceneId: 'a', workflow: { nodes: [{ id: 1 }] } })
  await new Promise(resolve => setImmediate(resolve))
  const b = state.receive('attach', { sceneId: 'b', leaseId: 'owner-b', workflow: { nodes: [{ id: 2 }] } })
  release(); await Promise.all([a, b])
  await state.receive('snapshot', { leaseId: 'owner-b' })
  assert.equal(state.sent.at(-1).payload.result.workflow.nodes[0].id, 2)
})

test('parent drop coordinates resolve to graph coordinates and existing LoadImage targets only', async () => {
  const state = await native()
  await state.receive('attach', { sceneId:'a', workflow:null })
  state.app.canvas = { graph:state.app.graph, canvas:{getBoundingClientRect:()=>({left:10,top:20,right:510,bottom:420})}, ds:{scale:2,offset:[5,10]} }
  let node
  state.app.graph.getNodeOnPos = () => node
  await state.receive('image-drop-target',{x:210,y:220})
  assert.deepEqual([...state.sent.at(-1).payload.result.position],[95,90])
  node = {id:7,type:'LoadImage'}; await state.receive('image-drop-target',{x:210,y:220})
  assert.equal(state.sent.at(-1).payload.result.nodeId,'7')
  node.type = 'SaveImage'; await state.receive('image-drop-target',{x:210,y:220})
  assert.match(state.sent.at(-1).payload.error,/LoadImage/)
  await state.receive('image-drop-target',{x:-1,y:220})
  assert.match(state.sent.at(-1).payload.error,/画布内/)
  await state.receive('detach')
  await state.receive('image-drop-target',{x:210,y:220})
  assert.match(state.sent.at(-1).payload.error,/已切换/)
})

test('image insertion uploads actual bytes, positions new nodes and replaces existing image widgets', async () => {
  const state = await native()
  await state.receive('attach', { sceneId:'a', workflow:null })
  const nodes = []
  state.app.graph._nodes = nodes
  state.app.graph.add = node => { node.id = nodes.length + 1; nodes.push(node) }
  state.app.graph.getNodeById = id => nodes.find(node => String(node.id) === id)
  state.window.LiteGraph = {createNode:()=>({type:'LoadImage',widgets:[{name:'image',value:''}]})}
  state.api.fetchApi = async (path, options) => {
    assert.equal(path,'/upload/image'); assert.equal(options.body.get('image').size,3)
    return {ok:true,json:async()=>({name:'jellyfish-image-a.png'})}
  }
  await state.receive('insert-image',{fileId:'image-a',mime:'image/png',bytes:new Uint8Array([1,2,3]),position:[20,30]})
  assert.equal(nodes.length,1); assert.deepEqual([...nodes[0].pos],[20,30])
  assert.equal(nodes[0].widgets[0].value,'jellyfish-image-a.png')
  await state.receive('insert-image',{fileId:'image-a',nodeId:'1',mime:'image/png',bytes:new Uint8Array([1,2,3])})
  assert.equal(nodes.length,1)
  assert.equal(state.sent.at(-1).payload.result.nodeId,'1')
})

test('persistent iframe is reused across shots and routes; stale consumers cannot apply late responses', async () => {
  const source = ts.transpileModule(await readFile(new URL('../src/pages/aiStudio/directing/comfyEditorSession.ts',import.meta.url),'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022},
  }).outputText.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'').replaceAll('import.meta.hot','false')
  const frames=[], clients=[]
  const context=vm.createContext({
    document:{createElement:()=>({style:{},remove(){this.removed=true}}),body:{append:frame=>frames.push(frame)}},
    nativeBridge:(_frame,_origin,_session,event)=>{const client={event,notify(){},request:async()=>({}),close(){}};clients.push(client);return client},
    createImageDropZone:()=>({align(){},cancel(){},close(){},begin(){}}),
    editorAddress:(endpoint,id)=>({url:endpoint+'?session='+id,origin:new URL(endpoint).origin}),
    URL,crypto:globalThis.crypto,queueMicrotask,innerWidth:1200,innerHeight:800,
    getComputedStyle:()=>({overflowX:'visible',overflowY:'visible'}),ResizeObserver:class{observe(){}disconnect(){}},
    window:{addEventListener(){},removeEventListener(){},setInterval:()=>1},clearInterval(){},
  })
  // Vite's dispose hook is irrelevant outside the dev server.
  vm.runInContext(source+'\nthis.acquire = acquireComfyEditor;',context)
  const anchor={parentElement:null,getBoundingClientRect:()=>({left:200,top:100,right:1000,bottom:700,width:800,height:600})}
  const a=context.acquire(anchor,'http://127.0.0.1:8188','',()=>{})
  clients[0].event('ready',{version:3})
  let resolve
  clients[0].request=type=>type === 'snapshot' ? new Promise(done=>{resolve=done}) : Promise.resolve({})
  const late=a.request('snapshot'); a.close()
  const b=context.acquire(anchor,'http://127.0.0.1:8188','',()=>{})
  resolve({}); await assert.rejects(late,/已切换/)
  assert.equal(frames.length,1)
  assert.equal(frames[0].style.visibility,'visible')
  b.close(); assert.equal(frames[0].style.visibility,'hidden')
  context.acquire(anchor,'http://127.0.0.1:8188','reconnect',()=>{})
  assert.equal(frames.length,2); assert.equal(frames[0].removed,true)
})
