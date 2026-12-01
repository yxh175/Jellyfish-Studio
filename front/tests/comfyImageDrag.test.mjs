import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(await readFile(new URL('../src/pages/aiStudio/directing/comfyImageDrag.ts',import.meta.url),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022},
}).outputText.replace(/^export /gm,'')

function setup() {
  const elements=[], listeners=new Map(), resolved=[], applied=[], errors=[], timers=new Map()
  let active=true, nextTimer=0, inside=true, capture=false
  let resolver=async()=>({nodeId:'7',position:[12,34]})
  const frame={style:{left:'100px',top:'200px',width:'500px',height:'400px',visibility:'visible',clipPath:'inset(20px 0 0 0)'},getBoundingClientRect:()=>({left:100,top:200})}
  const context=vm.createContext({
    document:{elementFromPoint:()=>inside?elements[0]:null,body:{append:el=>elements.push(el)},createElement:()=>({style:{},setAttribute(){},contains(value){return this===value},append(){},remove(){this.removed=true}})},
    window:{addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:name=>listeners.delete(name),setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer}},
    clearTimeout:id=>timers.delete(id),Date,
  })
  vm.runInContext(source+'\nthis.create = createImageDropZone;',context)
  const zone=context.create(frame,()=>active,async point=>{resolved.push(point);return resolver(point)},cause=>errors.push(cause))
  const element={handlers:new Map(),setPointerCapture(){capture=true},hasPointerCapture:()=>capture,releasePointerCapture(){capture=false},setAttribute(){},removeAttribute(){},
    addEventListener(name,handler){this.handlers.set(name,handler)},removeEventListener(name){this.handlers.delete(name)}}
  const point=(x,y)=>({pointerId:1,pointerType:'mouse',button:0,clientX:x,clientY:y,preventDefault(){}})
  const begin=()=>zone.beginPointer(point(20,30),element,{expires:Date.now()+30000},target=>applied.push(target))
  return {zone,elements,listeners,resolved,applied,errors,timers,element,point,begin,setInside:value=>{inside=value},hasCapture:()=>capture,setActive:value=>{active=value},setResolver:value=>{resolver=value}}
}
const settle=()=>new Promise(resolve=>setImmediate(resolve))

test('pointer drag crosses an iframe without HTML5 drag events and suppresses the trailing click',async()=>{
  const state=setup(); state.begin()
  state.listeners.get('pointermove')(state.point(23,32)); assert.equal(state.elements[0].style.visibility,'hidden')
  state.listeners.get('pointermove')(state.point(250,300)); assert.equal(state.elements[0].style.visibility,'visible')
  assert.equal(state.elements[0].style.clipPath,'inset(20px 0 0 0)')
  state.listeners.get('pointerup')(state.point(250,300)); await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(state.resolved)),[{x:150,y:100}])
  assert.equal(state.applied.length,1); assert.equal(state.applied[0].nodeId,'7')
  assert.equal(state.hasCapture(),false); assert.equal(state.listeners.has('pointermove'),false)
  let prevented=false
  state.element.handlers.get('click')({preventDefault(){prevented=true},stopImmediatePropagation(){}})
  assert.equal(prevented,true)
})

test('short clicks stay clicks; outside drops, escape, blur, expiry and stale scopes never import',async()=>{
  const state=setup(); state.begin(); state.listeners.get('pointerup')(state.point(20,30))
  assert.equal(state.element.handlers.has('click'),false); assert.equal(state.applied.length,0)
  state.begin(); state.listeners.get('pointermove')(state.point(250,300)); state.setInside(false)
  state.listeners.get('pointerup')(state.point(250,300)); assert.equal(state.applied.length,0)
  for(const cancel of [()=>state.listeners.get('keydown')({key:'Escape'}),()=>state.listeners.get('blur')(),()=>state.listeners.get('pointercancel')(state.point(0,0)),()=>[...state.timers.values()].at(-1)()]){
    state.begin(); state.listeners.get('pointermove')(state.point(250,300)); cancel()
    assert.equal(state.hasCapture(),false); assert.equal(state.elements[0].style.visibility,'hidden')
  }
  state.begin(); state.listeners.get('pointermove')(state.point(250,300)); state.setActive(false)
  state.listeners.get('pointerup')(state.point(250,300)); assert.equal(state.applied.length,0)
  state.zone.close(); assert.equal(state.elements[0].removed,true); assert.equal(state.listeners.size,0)
})

test('touch scrolling and inactive editors never capture a drag',()=>{
  const state=setup()
  state.zone.beginPointer({...state.point(20,30),pointerType:'touch'},state.element,{expires:Date.now()+30000},()=>{})
  assert.equal(state.hasCapture(),false)
  state.setActive(false); state.begin(); assert.equal(state.hasCapture(),false)
})

test('late target replies cannot insert into another shot; native target errors are reported',async()=>{
  const state=setup(); let complete
  state.setResolver(()=>new Promise(resolve=>{complete=resolve}))
  state.begin(); state.listeners.get('pointermove')(state.point(250,300)); state.listeners.get('pointerup')(state.point(250,300))
  state.setActive(false); complete({nodeId:'7',position:[0,0]}); await settle()
  assert.equal(state.applied.length,0)
  state.setActive(true); state.setResolver(async()=>{throw new Error('请选择 LoadImage')})
  state.begin(); state.listeners.get('pointermove')(state.point(250,300)); state.listeners.get('pointerup')(state.point(250,300)); await settle()
  assert.match(String(state.errors[0]),/LoadImage/)
})
