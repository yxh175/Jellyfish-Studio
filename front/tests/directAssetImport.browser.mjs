// Jellyfish-Studio regression: existing images are usable without generation.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { browserCleanup, browserOutput } from './browser-runtime.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const output = await browserOutput('jellyfish-direct-import-')
const origin = 'http://127.0.0.1:4934'
const server = await createServer({ root, server: { host: '127.0.0.1', port: 4934, strictPort: true, open: false } })
let browser
const cleanup = browserCleanup(() => ({ browser, server }))
const kinds = [['actor', 'actors'], ['scene', 'scenes'], ['prop', 'props'], ['costume', 'costumes'], ['character', 'roles']]
const assets = Object.fromEntries(kinds.map(([kind]) => [kind, { id: 'existing', name: '已有' + kind, origin: 'created', ...(kind === 'character' ? { project_id: 'p' } : {}) }]))
const images = Object.fromEntries(kinds.map(([kind]) => [kind, [{ id: 1, file_id: 'original', view_angle: 'FRONT', is_primary: true, is_view_default: true }]]))
const created = [], attached = [], uploads = [], errors = []
let generationCalls = 0, failAttachment = false, loseResponse = false, failedFile
const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=', 'base64')
const file = name => ({ name, mimeType: 'image/png', buffer: picture })

try {
  await server.listen()
  browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => { window.__ENV = { BACKEND_URL: location.origin } })
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    const respond = data => route.fulfill({ json: { success: true, data } })
    const list = items => respond({ items, pagination: { total: items.length, page: 1, page_size: 100 } })
    if (path.includes('generation-tasks') && request.method() === 'POST') generationCalls++
    if (path.endsWith('/projects/p')) return respond({ id: 'p', name: '自有创作项目', visual_style: '现实', style: '真人都市' })
    if (path.endsWith('/model-settings')) return respond({ default_image_model_id: null })
    if (path.endsWith('/style-options')) return respond({ visual_styles: ['现实'], styles: ['真人都市'] })
    if (path.endsWith('/files/upload')) {
      uploads.push(request.postData())
      return respond({ id: 'upload-' + uploads.length })
    }
    if (/\/files\/[^/]+\/download$/.test(path)) return route.fulfill({ contentType: 'image/png', body: picture })
    if (path.endsWith('/files')) return list([{ id: 'library-file', name: '已完成角色.png', type: 'image' }])
    const imageSource = path.match(/\/entities\/(\w+)\/image-source$/)
    if (imageSource) {
      const body = request.postDataJSON(), kind = imageSource[1]
      created.push({ kind, ...body })
      assets[kind] = { ...body, origin: 'upload' }
      images[kind] = body.images.map((image, index) => ({ id: index + 1, ...image, is_primary: index === 0, is_view_default: index === 0 }))
      return respond(assets[kind])
    }
    const entity = path.match(/\/entities\/(actor|character|scene|prop|costume)(?:\/([^/]+))?(\/images)?$/)
    if (entity) {
      const [, kind, id, members] = entity
      if (members && request.method() === 'POST') {
        const body = request.postDataJSON()
        if (failAttachment && images[kind].length > 1 && !failedFile) {
          failedFile = body.file_id
          return route.fulfill({ status: 503, json: { detail: '图片保存失败' } })
        }
        const image = { id: images[kind].length + 1, ...body, is_primary: !images[kind].length, is_view_default: !images[kind].some(row => row.view_angle === body.view_angle) }
        images[kind].push(image); attached.push({ kind, ...image })
        if (loseResponse) { loseResponse = false; return route.fulfill({ status: 503, json: { detail: '图片响应丢失' } }) }
        return respond(image)
      }
      if (members) return list(images[kind])
      if (id) return respond(assets[kind])
      return list(kind === 'character' && !url.searchParams.has('project_id') ? [] : [assets[kind]])
    }
    if (path.includes('/tasks/asset-images/')) return respond(null)
    return list([])
  })

  // Project roles expose uploads directly, without an intermediate library object.
  await page.goto(origin + '/projects/p?tab=roles', { timeout: 60000 })
  await page.getByRole('button', { name: '新建角色', exact: true }).click()
  await page.getByRole('button', { name: /^上传图片/ }).waitFor()
  await page.getByRole('button', { name: /^从资产库导入/ }).waitFor()
  await page.screenshot({ path: output + '/role-create-methods.png', animations: 'disabled' })
  await page.getByRole('button', { name: /^上传图片/ }).click()
  let drawer = page.getByRole('dialog', { name: '上传图片创建', exact: true })
  await drawer.locator('input[type=file]').setInputFiles([file('主角.png'), file('侧面.png')])
  await drawer.getByText('已准备 2 / 2 张', { exact: true }).waitFor()
  assert.equal(await drawer.getByRole('textbox', { name: '名称', exact: true }).inputValue(), '主角')
  await drawer.getByRole('button', { name: '创建', exact: true }).click()
  await drawer.waitFor({ state: 'hidden' })
  assert.equal(created.length, 1)
  assert.equal(created[0].kind, 'character')
  assert.equal(created[0].project_id, 'p')
  assert.match(uploads[0], /name="project_id"/)

  // All five detail surfaces allow uploads without any configured image model.
  for (const [kind, plural] of kinds) {
    const address = kind === 'character' ? '/projects/p/roles/existing/edit' : `/assets/${plural}/existing/edit`
    await page.goto(origin + address, { timeout: 30000 })
    const before = images[kind].length, primary = images[kind].find(image => image.is_primary).file_id
    const uploadCount = kind === 'actor' ? 2 : 1
    await page.getByRole('button', { name: '上传图片', exact: true }).click()
    drawer = page.getByRole('dialog', { name: '添加已有图片', exact: true })
    await drawer.locator('input[type=file]').setInputFiles(Array.from({ length: uploadCount }, (_, index) => file(kind + index + '.png')))
    await drawer.getByText(`已准备 ${uploadCount} / ${uploadCount} 张`, { exact: true }).waitFor()
    if (kind === 'actor') { failAttachment = true; failedFile = undefined }
    if (kind === 'prop') loseResponse = true
    await drawer.getByRole('button', { name: '添加图片', exact: true }).click()
    if (kind === 'actor' || kind === 'prop') {
      await drawer.getByText('添加未完成', { exact: false }).waitFor()
      failAttachment = false
      await drawer.getByRole('button', { name: '添加图片', exact: true }).click()
    }
    await drawer.waitFor({ state: 'hidden' })
    assert.equal(images[kind].length, before + uploadCount, 'retry must not duplicate members')
    assert.equal(images[kind].find(image => image.is_primary).file_id, primary, 'existing primary is retained')
    await page.getByRole('button', { name: '从文件库选择', exact: true }).click()
    const picker = page.getByRole('dialog', { name: '从文件库选择', exact: true })
    await picker.getByRole('button', { name: '已完成角色.png', exact: true }).click()
    await picker.getByRole('button', { name: '完成选择', exact: true }).click()
    drawer = page.getByRole('dialog', { name: '添加已有图片', exact: true })
    await drawer.getByRole('button', { name: '添加图片', exact: true }).click()
    await drawer.waitFor({ state: 'hidden' })
    assert.equal(images[kind].length, before + uploadCount + 1)
    assert.equal(images[kind].at(-1).file_id, 'library-file')
    if (kind === 'actor') await page.screenshot({ path: output + '/asset-direct-images-desktop.png', animations: 'disabled' })
  }

  // Empty resources pick their first image as primary; narrow layouts keep actions reachable.
  images.actor = []
  await page.goto(origin + '/assets/actors/existing/edit')
  await page.getByText('添加已有图片，即可直接使用', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('tab', { name: '图片', exact: true }).click()
  await page.getByRole('button', { name: '上传图片', exact: true }).click()
  drawer = page.getByRole('dialog', { name: '添加已有图片', exact: true })
  await drawer.locator('input[type=file]').setInputFiles(file('新主图.png'))
  await drawer.getByText('已准备 1 / 1 张', { exact: true }).waitFor()
  await page.screenshot({ path: output + '/add-images-mobile.png', animations: 'disabled' })
  assert.ok(await drawer.evaluate(node => node.getBoundingClientRect().right <= innerWidth + 1))
  await drawer.getByRole('button', { name: '添加图片', exact: true }).click()
  await drawer.waitFor({ state: 'hidden' })
  assert.equal(images.actor[0].is_primary, true)
  assert.equal(generationCalls, 0, 'direct image flows never submit generation')
  assert.equal(attached.length, 12)
  assert.deepEqual(errors, [])
  console.log('PASS direct role uploads, five asset kinds, file reuse, retries, primary retention and mobile layout')
  console.log('EVIDENCE ' + output)
} finally { await cleanup() }
