// Jellyfish-Studio: scoped native editing; ordinary ComfyUI tabs are untouched.
import { app } from '/scripts/app.js';
import { api } from '/scripts/api.js';

const query = new URLSearchParams(location.search);
const origin = query.get('jellyfish_origin');
const session = query.get('jellyfish_session');
const protocol = 'jellyfish-comfy-v1';
const loopback = value => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch { return false; }
};

if (origin && session && loopback(origin) && window.parent !== window) {
  let announceReady;
  let initialized = false;
  app.registerExtension({
    name: 'Jellyfish.NativeSceneBridge',
    afterLoadGraph() {
      initialized = true;
      // Native startup restores its active tab after extension setup. Queue our
      // handshake only after that load, so it cannot overwrite the scene graph.
      setTimeout(() => announceReady?.(), 0);
    },
    async setup() {
      let loading = false;
      let baseline = '';
      let scene = '';
      let runningRequest = false;
      const send = (type, payload = {}, requestId) => window.parent.postMessage({ protocol, session, type, payload, requestId }, origin);
      announceReady = () => send('ready', { version: 1 });
      const fingerprint = () => JSON.stringify(app.rootGraph?.serialize() ?? app.graph.serialize());
      const graph = () => app.rootGraph ?? app.graph;
      const load = async workflow => {
        loading = true;
        try {
          const loaded = await app.loadGraphData(structuredClone(workflow), true, true, `Jellyfish-${scene}.json`);
          if (loaded === false) throw new Error('工作流未能载入，请检查原生编辑器中的错误');
          baseline = fingerprint();
        } finally { loading = false; }
      };
      const requestRun = () => {
        if (!runningRequest && !loading) {
          runningRequest = true;
          send('run-request');
          setTimeout(() => { runningRequest = false; }, 1500);
        }
        return Promise.resolve(false);
      };
      // Route the core native Run button through the scene's persisted task submission.
      app.queuePrompt = requestRun;
      window.addEventListener('message', async event => {
        const message = event.data;
        if (event.origin !== origin || event.source !== window.parent || message?.protocol !== protocol || message.session !== session) return;
        const { type, payload = {}, requestId } = message;
        try {
          let result = {};
          if (type === 'hello') { if (initialized) announceReady(); return; }
          if (type === 'load') {
            scene = payload.sceneId;
            await load(payload.workflow ?? { last_node_id: 0, last_link_id: 0, nodes: [], links: [], groups: [], config: {}, extra: {}, version: 0.4 });
            result = { sceneId: scene };
          } else if (type === 'snapshot') {
            const prepared = await app.graphToPrompt(graph());
            result = { workflow: prepared.workflow, prompt: prepared.output, fingerprint: fingerprint() };
          } else if (type === 'editable-inputs') {
            const prepared = await app.graphToPrompt(graph());
            const inputs = [];
            for (const [nodeId, output] of Object.entries(prepared.output)) {
              const node = graph().getNodeById(nodeId);
              if (!node || node.type !== output.class_type) continue;
              for (const widget of node.widgets ?? []) {
                const value = output.inputs?.[widget.name];
                if (!['string', 'number'].includes(typeof value) || widget.options?.serialize === false) continue;
                if (node.inputs?.some(input => input.name === widget.name && input.link != null)) continue;
                if (widget.value !== value) continue;
                inputs.push({ node_id: nodeId, input_name: widget.name, class_type: output.class_type,
                  label: `${node.title || node.type} · ${widget.name} (#${nodeId})`, value });
              }
            }
            result = { inputs, fingerprint: fingerprint() };
          } else if (type === 'apply-inputs') {
            if (payload.fingerprint !== fingerprint()) throw new Error('原生工作流已变化，请重新预览同步差异');
            const prepared = await app.graphToPrompt(graph());
            const edits = (payload.inputs ?? []).map(input => {
              const node = graph().getNodeById(input.node_id);
              const widget = node?.widgets?.find(item => item.name === input.input_name);
              const value = prepared.output[input.node_id]?.inputs?.[input.input_name];
              if (!widget || node.type !== input.class_type || widget.value !== value ||
                  !['string', 'number'].includes(typeof value) || typeof value !== typeof input.value ||
                  node.inputs?.some(item => item.name === input.input_name && item.link != null)) {
                throw new Error('映射输入已变化或已连线，请重新选择同步位置');
              }
              if (typeof input.value === 'number' && (!Number.isFinite(input.value) ||
                  widget.options?.min != null && input.value < widget.options.min ||
                  widget.options?.max != null && input.value > widget.options.max)) throw new Error('同步数值超出节点允许范围');
              return { node, widget, value: input.value };
            });
            const previous = structuredClone(prepared.workflow);
            try {
              for (const { node, widget, value } of edits) {
                widget.value = value;
                widget.callback?.call(widget, value);
                node.setDirtyCanvas?.(true, true);
              }
              const updated = await app.graphToPrompt(graph());
              if (edits.some(({ node, widget, value }) => updated.output[String(node.id)]?.inputs[widget.name] !== value)) {
                throw new Error('节点转换了同步值，请在原生编辑器中核对参数');
              }
              result = { workflow: updated.workflow, prompt: updated.output, fingerprint: fingerprint() };
            } catch (error) {
              await load(previous);
              send('changed');
              throw error;
            }
          } else if (type === 'mark-saved') {
            const current = fingerprint();
            const dirty = !!payload.fingerprint && payload.fingerprint !== current;
            baseline = current;
            result = { dirty };
          } else if (type === 'list-workflows') {
            const response = await api.fetchApi('/userdata?dir=workflows&recurse=true&split=false');
            if (!response.ok) throw new Error('本机工作流列表读取失败');
            const files = await response.json();
            result = { files: (Array.isArray(files) ? files : []).map(file => typeof file === 'string' ? file : file.path ?? file.name)
              .filter(file => typeof file === 'string' && file.endsWith('.json')) };
          } else if (type === 'load-file') {
            const path = String(payload.path ?? '').replaceAll('\\', '/');
            if (path.startsWith('/') || path.split('/').includes('..') || !path.endsWith('.json')) throw new Error('请选择有效工作流');
            const response = await api.fetchApi('/userdata/' + encodeURIComponent(path.startsWith('workflows/') ? path : 'workflows/' + path));
            if (!response.ok) throw new Error('工作流读取失败');
            await load(await response.json());
          } else if (type === 'insert-image') {
            const extension = ({ 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' })[payload.mime] ?? '.png';
            const filename = `jellyfish-${payload.fileId}${extension}`;
            const form = new FormData();
            form.append('image', new File([payload.bytes], filename, { type: payload.mime || 'image/png' }));
            form.append('overwrite', 'true');
            const response = await api.fetchApi('/upload/image', { method: 'POST', body: form });
            if (!response.ok) throw new Error('图片传入 ComfyUI 失败');
            const uploaded = await response.json();
            const existing = payload.nodeId ? graph().getNodeById(payload.nodeId) : null;
            if (payload.nodeId && (!existing || existing.type !== 'LoadImage')) throw new Error('图片接收节点已变化，请重新选择');
            const node = existing ?? window.LiteGraph?.createNode('LoadImage');
            if (!node) throw new Error('当前 ComfyUI 未提供 LoadImage 节点');
            const nodes = graph()._nodes ?? [];
            if (!existing) {
              node.pos = [nodes.length ? Math.max(...nodes.map(item => item.pos[0] + item.size[0])) + 60 : 100, 100];
              graph().add(node);
            }
            const widget = node.widgets?.find(item => item.name === 'image');
            if (!widget) { if (!existing) graph().remove(node); throw new Error('图片节点缺少 image 输入'); }
            widget.value = uploaded.name;
            widget.callback?.call(widget, uploaded.name);
            node.title = payload.label || '场次参考图片';
            node.setDirtyCanvas?.(true, true);
            result = { nodeId: String(node.id), filename: uploaded.name };
          } else return;
          send('response', { result }, requestId);
        } catch (error) { send('response', { error: error?.message || '原生编辑器操作失败' }, requestId); }
      });
      setInterval(() => {
        if (loading) return;
        try {
          const current = fingerprint();
          if (baseline && current !== baseline) { baseline = current; send('changed'); }
        } catch (error) { send('bridge-error', { error: error?.message || '工作流读取失败' }); }
      }, 1200);
    },
  });
}
