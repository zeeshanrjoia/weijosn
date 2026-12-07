import { mkdir, readFile, writeFile } from 'node:fs/promises';

const defaultSource = 'https://9280.kstore.vip/newwex.json';
const source = process.argv[2] ?? defaultSource;
const localDirectory = new URL('./.local/', import.meta.url);
const keyParameter = /^(?:key|api[-_]?key|token|access[-_]?token|auth|authorization|password|passwd|secret|sig|signature)$/i;

async function readSource(input) {
  if (!/^https?:\/\//i.test(input)) return readFile(input, 'utf8');
  const response = await fetch(input, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`上游返回 HTTP ${response.status}`);
  return response.text();
}

function checkedConfig(text) {
  const config = JSON.parse(text.replace(/^\uFEFF/, ''));
  const fields = { sites: ['key', 'name', 'api'], lives: ['name', 'url'], parses: ['name', 'url'] };
  for (const [group, required] of Object.entries(fields)) {
    if (!Array.isArray(config[group]) || (group === 'sites' && !config[group].length)) {
      throw new Error(`${group} 不是有效的线路列表`);
    }
    for (const entry of config[group]) {
      if (!entry || !required.every(field => typeof entry[field] === 'string' && entry[field].trim())) {
        throw new Error(`${group} 包含字段不完整的线路`);
      }
    }
  }
  const keys = config.sites.map(site => site.key);
  if (new Set(keys).size !== keys.length) throw new Error('点播线路有重复 key');
  return config;
}

function hasCredentials(value) {
  if (!/^https?:\/\//i.test(value)) return false;
  const url = new URL(value);
  return Boolean(url.username || url.password ||
    [...url.searchParams].some(([name, parameter]) => parameter && keyParameter.test(name)));
}

function checkUploadable(value) {
  if (typeof value === 'string') {
    if (hasCredentials(value)) throw new Error('待提交配置还有带凭据的 URL，请检查上游变更');
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [name, item] of Object.entries(value)) {
    if (/^(?:cookie|authorization|api[-_]?key|token|access[-_]?token|password|secret)$/i.test(name) && item) {
      throw new Error(`待提交配置出现可能含凭据的字段 ${name}`);
    }
    checkUploadable(item);
  }
}

function addressWithoutQuery(value) {
  const url = new URL(value);
  return url.origin + url.pathname;
}

function markdownCell(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ');
}

function table(columns, rows) {
  const line = cells => `| ${cells.map(markdownCell).join(' | ')} |`;
  return [line(columns), line(columns.map(() => '---')), ...rows.map(line)].join('\n');
}

try {
  const config = checkedConfig(await readSource(source));
  const excluded = new Set(config.parses.filter(entry => hasCredentials(entry.url)));
  const publishable = { ...config, parses: config.parses.filter(entry => !excluded.has(entry)) };
  checkUploadable(publishable);

  const inventory = [
    '# 影视 OK 线路清单',
    `配置内有 ${config.sites.length} 个点播项、${config.lives.length} 个直播源和 ${config.parses.length} 个解析接口。表格顺序与上游一致。`,
    '## 点播',
    table(['名称', 'Key', 'API'], config.sites.map(({ name, key, api }) => [name, key, api])),
    '## 直播',
    table(['名称', '播放列表地址'], config.lives.map(({ name, url }) => [name, addressWithoutQuery(url)])),
    '## 解析',
    table(['名称', '接口地址', '可用配置'], config.parses.map(entry => [
      entry.name, addressWithoutQuery(entry.url), excluded.has(entry) ? '完整本地配置' : '完整本地配置与仓库配置',
    ])),
  ].join('\n\n') + '\n';

  const json = data => JSON.stringify(data, null, 2) + '\n';
  await mkdir(localDirectory, { recursive: true });
  await writeFile(new URL('oktv-local.json', localDirectory), json(config));
  await writeFile(new URL('./weijosn.json', import.meta.url), json(publishable));
  await writeFile(new URL('./sources.md', import.meta.url), inventory);
  console.log(`已更新 ${config.sites.length} 个点播项、${config.lives.length} 个直播源、${config.parses.length} 个解析接口。仓库配置保留 ${publishable.parses.length} 个解析接口。`);
} catch (error) {
  if (error instanceof SyntaxError || error instanceof TypeError) {
    console.error('无法读取来源或解析 JSON / URL，请检查输入文件和网络。');
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
}
