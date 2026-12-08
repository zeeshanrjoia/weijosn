import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const defaultSource = 'https://9280.kstore.vip/newwex.json';
const defaultFanSource = 'http://www.xn--sss604efuw.cc/tv';
const source = process.argv[2] ?? defaultSource;
const fanSource = process.argv[3] ?? defaultFanSource;
const localDirectory = new URL('./.local/', import.meta.url);
const upstreamDirectory = new URL('upstream/', localDirectory);
const keyParameter = /^(?:key|api[-_]?key|token|access[-_]?token|auth|authorization|password|passwd|secret|sig|signature)$/i;

function isWebAddress(value) {
  return /^https?:\/\//i.test(value);
}

async function download(url, maxBytes, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  const tooLarge = Number(response.headers.get('content-length')) > maxBytes;
  if (!response.ok || tooLarge) {
    await response.body?.cancel();
  }
  if (!response.ok) throw new Error(`上游返回 HTTP ${response.status}`);
  if (tooLarge) throw new Error('文件超过归档大小限制');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) throw new Error('文件超过归档大小限制');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

function digest(bytes, algorithm = 'sha256') {
  return createHash(algorithm).update(bytes).digest('hex');
}

async function archive(bytes, folder, extension) {
  const directory = new URL(`${folder}/`, upstreamDirectory);
  const file = `${digest(bytes)}.${extension}`;
  await mkdir(directory, { recursive: true });
  await writeFile(new URL(file, directory), bytes);
  return `${folder}/${file}`;
}

async function archiveSpider(reference) {
  if (!reference || !isWebAddress(reference)) return { status: '配置没有远程 Spider 地址' };
  const [url, md5] = reference.split(';md5;');
  const result = { url, md5 };
  try {
    const bytes = await download(url, 50 * 1024 * 1024);
    if (md5 && digest(bytes, 'md5') !== md5.trim().toLowerCase()) throw new Error('MD5 不匹配');
    if (bytes.subarray(0, 4).toString('hex') !== '504b0304') throw new Error('响应不是 JAR/ZIP');
    return { ...result, file: await archive(bytes, 'spider', 'jar') };
  } catch (error) {
    return { ...result, status: archiveError(error) };
  }
}

async function archiveLive({ name, url, ua }) {
  const result = { name, url };
  if (!isWebAddress(url)) return { ...result, status: '配置没有远程列表地址' };
  const aptv = 'raw.githubusercontent.com/Kimentanm/aptv/master/m3u/iptv.m3u';
  if (url.endsWith(`/${aptv}`)) result.upstream = `https://${aptv}`;
  const headers = ua ? { 'User-Agent': ua.trim() } : undefined;
  try {
    let downloadedFrom = result.upstream ?? url;
    const getPlaylist = address => download(address, 5 * 1024 * 1024, headers);
    const bytes = await getPlaylist(downloadedFrom).catch(error => {
      if (downloadedFrom === url) throw error;
      downloadedFrom = url;
      return getPlaylist(url);
    });
    const playlist = bytes.toString('utf8').replace(/^\uFEFF/, '').trim();
    const isM3u = /^#EXTM3U\b/.test(playlist);
    if (!isM3u && !/^[^\r\n,]+,(?:https?|rtsp|rtmp):\/\//im.test(playlist)) {
      throw new Error('响应不是可识别的直播列表');
    }
    return { ...result, downloadedFrom, file: await archive(bytes, 'live', isM3u ? 'm3u' : 'txt') };
  } catch (error) {
    return { ...result, status: archiveError(error) };
  }
}

function archiveError(error) {
  if (error.name === 'TimeoutError') return '下载超时';
  if (error instanceof TypeError) return '连接失败或服务器没有响应';
  return error.message;
}

const siteFields = ['key', 'name', 'api'];
const baseFields = { sites: siteFields, lives: ['name', 'url'], parses: ['name', 'url'] };

function checkedConfig(text, fields) {
  const config = JSON.parse(text.replace(/^\uFEFF/, ''));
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

function decodeFanConfig(bytes) {
  const wrapped = bytes.toString('latin1');
  const marker = /[A-Za-z0]{8}\*\*/.exec(wrapped);
  const text = marker && bytes[0] === 0xff && bytes[1] === 0xd8
    ? Buffer.from(wrapped.slice(marker.index + marker[0].length), 'base64').toString('utf8')
    : bytes.toString('utf8');
  return text
    .replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, (_match, quoted) => quoted ?? '')
    .replace(/("(?:\\.|[^"\\])*")|,\s*(?=[}\]])/g, (_match, quoted) => quoted ?? '');
}

function siteName(name) {
  return name.normalize('NFKC').split(/[┃│|]/u)[0].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function mergeVod(base, fan) {
  const oldWogg = base.sites.find(site => site.key === '玩偶');
  const newWogg = fan.sites.find(site => siteName(site.name) === '玩偶哥哥' && site.name.includes('4K弹幕'));
  if (!oldWogg || !newWogg || !isWebAddress(fan.spider)) {
    throw new Error('上游缺少玩偶线路或饭太硬 Spider 地址，请核对配置后重试');
  }
  const withSpider = site => site.api.startsWith('csp_') ? { ...site, jar: site.jar || fan.spider } : site;
  const replacement = { ...withSpider(newWogg), key: oldWogg.key };
  const sites = base.sites.map(site => site === oldWogg ? replacement : site);
  const names = new Set(sites.map(site => siteName(site.name)));
  const keys = new Set(sites.map(site => site.key));
  const fanKeys = new Set([replacement.key]);
  const duplicates = [];
  const skipped = [];

  for (const site of fan.sites) {
    if (site === newWogg) continue;
    if (names.has(siteName(site.name)) || keys.has(site.key)) {
      duplicates.push(site.name);
      continue;
    }
    if (['MDrive', 'cc'].includes(site.key) || /[┃│｜|]\s*(?:直播|看球)\s*$/u.test(site.name)) {
      skipped.push(site.name);
      continue;
    }
    sites.push(withSpider(site));
    names.add(siteName(site.name));
    keys.add(site.key);
    fanKeys.add(site.key);
  }
  return { config: { ...base, sites }, fanKeys, duplicates, skipped };
}

function qistSiteName(name) {
  const parts = name.normalize('NFKC').split(/[┃│|•]/u).map(part => part.trim());
  const title = ['影视', '动漫', '官源'].includes(parts[0]) && parts[1] ? parts[1] : parts[0];
  return siteName(title.replace(/\[.*?\]/gu, ''));
}

function appendQistVod(sites, candidates) {
  const names = new Set(sites.map(site => qistSiteName(site.name)));
  const keys = new Set(sites.map(site => site.key));
  const added = new Set();
  for (const site of candidates) {
    const name = qistSiteName(site.name);
    if (names.has(name) || keys.has(site.key)) continue;
    sites.push(site);
    names.add(name);
    keys.add(site.key);
    added.add(site.key);
  }
  return added;
}

function hasCredentials(value) {
  if (!isWebAddress(value)) return false;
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
  const remote = isWebAddress(source);
  const fanRemote = isWebAddress(fanSource);
  const [original, fanOriginal, qistOriginal] = await Promise.all([
    remote ? download(source, 5 * 1024 * 1024) : readFile(source),
    fanRemote ? download(fanSource, 5 * 1024 * 1024, { 'User-Agent': 'okhttp/4.12.0' }) : readFile(fanSource),
    readFile(new URL('./qist-sources.json', import.meta.url), 'utf8'),
  ]);
  const base = checkedConfig(original.toString('utf8'), baseFields);
  const fan = checkedConfig(decodeFanConfig(fanOriginal), { sites: siteFields });
  const qist = checkedConfig(qistOriginal, { sites: siteFields });
  const { config, fanKeys, duplicates, skipped } = mergeVod(base, fan);
  const qistKeys = appendQistVod(config.sites, qist.sites);
  const excluded = new Set(config.parses.filter(entry => hasCredentials(entry.url)));
  const publishable = { ...config, parses: config.parses.filter(entry => !excluded.has(entry)) };
  checkUploadable(publishable);
  checkUploadable(qist);

  const inventory = [
    '# 影视 OK 线路清单',
    `配置内有 ${config.sites.length} 个点播项、${config.lives.length} 个直播源和 ${config.parses.length} 个解析接口。饭太硬替换 1 项，新增 ${fanKeys.size - 1} 项。qist 新增 ${qistKeys.size} 项。`,
    '## 点播',
    table(['名称', 'Key', 'API', '来源'], config.sites.map(({ name, key, api }) => [
      name, key, api, qistKeys.has(key) ? 'qist' : fanKeys.has(key) ? '饭太硬' : '王二小',
    ])),
    '## 饭太硬筛选',
    table(['处理', '线路'], [
      ...duplicates.map(name => ['保留现有同名线路或配置 Key', name]),
      ...skipped.map(name => ['直播或辅助功能', name]),
    ]),
    '## qist 源头',
    `上游快照为 [qist/tvbox 的 dianshi.json](${qist.source})，核查日期为 ${qist.verifiedAt}。`,
    table(['线路', '源站或接口', '核查方式'], qist.sites.filter(site => qistKeys.has(site.key)).map(site => [
      site.name,
      site.type === 1 ? site.api : qist.upstreams[site.key] ?? '由 qist Spider 加载，站点域名单独核实待定',
      site.type === 1 ? '接口返回节目列表及播放条目' : '影视 OK 返回节目列表',
    ])),
    '## 直播',
    table(['名称', '播放列表地址'], config.lives.map(({ name, url }) => [name, addressWithoutQuery(url)])),
    '## 解析',
    table(['名称', '接口地址', '可用配置'], config.parses.map(entry => [
      entry.name, addressWithoutQuery(entry.url), excluded.has(entry) ? '完整本地配置' : '完整本地配置与仓库配置',
    ])),
  ].join('\n\n') + '\n';

  const json = data => JSON.stringify(data, null, 2) + '\n';
  const sourceFile = await archive(original, 'config', 'json');
  const fanFile = await archive(fanOriginal, 'fantaiying', fanOriginal[0] === 0xff ? 'jpg' : 'txt');
  const fanConfigFile = await archive(Buffer.from(json(fan)), 'fantaiying', 'json');
  await writeFile(new URL('oktv-local.json', localDirectory), json(config));
  await writeFile(new URL('./weijosn.json', import.meta.url), json(publishable));
  await writeFile(new URL('./sources.md', import.meta.url), inventory);
  console.log(`点播 ${config.sites.length} 项。饭太硬替换 1 项，新增 ${fanKeys.size - 1} 项，跳过 ${duplicates.length} 个重名或同 Key 项和 ${skipped.length} 个直播或辅助项。qist 新增 ${qistKeys.size} 项。`);
  console.log(`直播源 ${config.lives.length} 个。仓库配置保留 ${publishable.parses.length} 个解析接口。`);

  const [spider, fanSpider, ...lives] = await Promise.all([
    remote ? archiveSpider(config.spider) : null,
    fanRemote ? archiveSpider(fan.spider) : null,
    ...remote ? config.lives.map(archiveLive) : [],
  ]);
  const manifest = {
    source, config: sourceFile, ...(remote ? { spider, lives } : {}),
    fantaiying: { source: fanSource, response: fanFile, config: fanConfigFile, spider: fanSpider },
  };
  const manifestFile = remote ? 'latest.json' : 'manual-import.json';
  await writeFile(new URL(manifestFile, upstreamDirectory), json(manifest));
  console.log(`本机归档：.local/upstream/${manifestFile}`);
  if (remote) {
    for (const item of [spider, ...lives]) {
      if (item.file) console.log(`${item.name ?? 'Spider'} 已保存：${item.file}`);
      else console.warn(`${item.name ?? 'Spider'}：${item.status}`);
    }
  }
  if (fanSpider) console.log(`饭太硬 Spider：${fanSpider.file ?? fanSpider.status}`);
} catch (error) {
  if (error instanceof SyntaxError || error instanceof TypeError) {
    console.error('无法读取来源或解析 JSON / URL，请检查输入文件和网络。');
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
}
