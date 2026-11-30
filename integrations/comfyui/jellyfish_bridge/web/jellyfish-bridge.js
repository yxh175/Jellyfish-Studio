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
            const node = window.LiteGraph?.createNode('LoadImage');
            if (!node) throw new Error('当前 ComfyUI 未提供 LoadImage 节点');
            const nodes = graph()._nodes ?? [];
            node.pos = [nodes.length ? Math.max(...nodes.map(item => item.pos[0] + item.size[0])) + 60 : 100, 100];
            graph().add(node);
            const widget = node.widgets?.find(item => item.name === 'image');
            if (!widget) { graph().remove(node); throw new Error('图片节点缺少 image 输入'); }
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
