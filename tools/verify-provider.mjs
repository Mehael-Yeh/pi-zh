// Node 24: exercise the installed plugin with fake callbacks; no network or config writes.
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters as plain } from 'node:util';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { resolvePiRoot, installUiZh } from '../lib/ui-zh.ts';
import { installProviderZh, providerText } from '../lib/provider-zh.ts';
const piRoot = resolvePiRoot();
const root = process.argv[2] || path.join(os.homedir(), '.pi/agent/npm/node_modules/@blueocean223/pi-provider');
const url = (...args) => pathToFileURL(path.join(...args)).href;
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@earendil-works/')) return next(id, { ...ctx, parentURL: url(piRoot, 'dist/index.js') });
    return next(id, ctx);
  },
  load(id, ctx, next) {
    if (id.startsWith(url(root) + '/') && id.endsWith('.ts')) return { shortCircuit: true, format: 'module', source: stripTypeScriptTypes(readFileSync(new URL(id), 'utf8'), { mode: 'transform' }) };
    return next(id, ctx);
  }
});
const themes = await import(url(piRoot, 'dist/modes/interactive/theme/theme.js'));
themes.initTheme();
const { KeybindingsManager } = await import(url(piRoot, 'dist/core/keybindings.js'));
const kb = new KeybindingsManager({});
const tui = { terminal: { rows: 40, columns: 100 }, requestRender() {} };
await installUiZh({ piRoot, liveTheme: themes.theme, log() {} });
const lib = name => import(url(root, `lib/${name}.ts`));
const { rowMenu } = await lib('row-menu');
const { loopInput, loopEditor, loopSelect, withSpinner } = await lib('loop-ui');
const { checkboxSelect } = await lib('checkbox-select');
const { runChecksPanel } = await lib('checks-panel');
let view, choice;
const ctx = { mode: 'tui', ui: { custom(factory) { view = factory(tui, themes.theme, kb, value => { choice = value; }); if (view.loader) return { value: [] }; } } };
installProviderZh(ctx.ui);
installProviderZh(ctx.ui);
function check(...words) {
  const screen = plain(view.render(100).join('\n'));
  if (process.env.DEBUG_PROVIDER) console.log(screen);
  for (const word of words) assert.ok(screen.includes(word), `${word} missing: ${screen}`);
  assert.ok(!screen.includes('提供商管理 · 提供商管理'));
}
await rowMenu(ctx, { title:'Providers', entries:[{id:'add', label:'+ Add provider'}, {id:'edit',label:'Edit models.json'}] });
check('提供商管理','添加提供商','编辑 models.json','导航');
await rowMenu(ctx, { title:'test', entries:[{id:'baseUrl', label:'Base URL', value:'https://demo.invalid/v1'}, {id:'delete',label:'Delete provider'}] });
check('基础地址','https://demo.invalid/v1','删除提供商');
assert.ok(!plain(view.render(100).join('\n')).includes('测试 · test'));
for (const [title, label, expected] of [
  ['Review new provider', 'Replace and test', '核对新提供商'],
  ['Remove the stored API key from "demo"?', 'Remove key', '移除“demo”保存的 API 密钥'],
  ['Delete provider "demo"?', 'Delete provider', '删除提供商“demo”'],
  ['Route demo through a relay', 'Save and test', '为 demo 配置中转'],
  ['Remove the relay override for "demo"?', 'Remove override', '移除“demo”的中转覆盖'],
  ['Edit context window: demo', 'Back', '编辑上下文窗口'],
  ['Sync metadata for "demo" from pi\'s catalog?', 'Apply changes', '同步“demo”的元数据'],
  ['Update models for "demo"?', 'Save changes', '更新“demo”的模型'],
  ['Remove 2 failing model(s) from "demo"?', 'Remove models', '移除 2 个测试失败的模型'],
]) {
  await rowMenu(ctx,{ title, entries:[{id:'action',label}] });
  check(expected, providerText(label));
}
await loopSelect(ctx, 'Compatibility flags', ['No reasoning_effort','Edit as JSON…']);
check('兼容选项','不发送','编辑 JSON');
view.handleInput('\r');
assert.equal(choice,'No reasoning_effort');
await loopInput(ctx, 'API key', { initial:'Providers', hint:['Clear the field to remove the key.'] });
check('API 密钥','清空字段','Providers');
await loopEditor(ctx, 'demo (read-only view; Esc = back)', '{"name":"Providers"}');
check('只读','{"name":"Providers"}');
await checkboxSelect(ctx,'Models: demo',[{id:'Providers',label:'Providers'}]);
check('模型：demo','Providers','空格切换');
assert.ok(!plain(view.render(100).join('\n')).includes('提供商管理'));
await checkboxSelect(ctx,'Models to test on demo',[{id:'m1',label:'m1'}]);
check('选择 demo 的待测模型');
await runChecksPanel(ctx,{title:'Test provider: demo',checks:[{label:'Chat test',skipReason:'provider has no custom models'}]});
check('测试提供商','对话测试','已跳过');
view.dispose?.();
await withSpinner(ctx, 'Listing models from demo…', async () => []);
try { check('正在从 demo 获取模型'); } finally { view.dispose(); }
assert.equal(plain(themes.theme.fg('text','Providers')),'Providers');
const dict=JSON.parse(readFileSync(new URL('../dict/provider.json', import.meta.url)));
for(const [key, zh] of Object.entries(dict)) {
  const en=key.replaceAll('@','42');
  assert.ok(providerText(en).startsWith(zh.replaceAll('@','42')), `${en} => ${providerText(en)}`);
}
console.log(`OK: 7 provider controls, ${Object.keys(dict).length} translations`);
