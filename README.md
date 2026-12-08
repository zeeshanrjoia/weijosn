# 影视 OK 线路配置

适用于影视 OK 的点播和直播配置。线路名称、顺序、API 标识和解析接口清单见 [sources.md](sources.md)。

- [weijosn.json](weijosn.json) 包含点播、直播和无需密钥的解析接口。可以将 GitHub 文件页的 Raw 地址填入影视 OK 的点播设置，也可以下载后从文件选择器导入。
- `.local/oktv-local.json` 是包含全部解析接口的本机合并配置。运行更新命令后生成。
- 配置里的 Spider、直播播放列表和其他外部资源仍由原服务提供。仓库保存的是配置，外部资源的可用性取决于各自服务。

## 更新

需要 Node.js 20 或更新版本。在仓库目录执行：

```powershell
node update-sources.mjs
```

默认将王二小作为主配置，饭太硬作为补充。饭太硬的「玩偶哥哥┃4K弹幕」在原位置替换「玩偶┃4K」。其他点播线路按名称竖线前的主体去重，忽略表情、空格和装饰符号，同时检查配置 Key。直播列表、直播站点和辅助功能不从饭太硬导入。每条饭太硬爬虫线路使用原订阅的 Spider。

另外合并 [qist-sources.json](qist-sources.json) 中已核查的点播线路。同名或同 Key 时沿用已有线路。qist 的 Spider 和脚本固定到核查过的上游提交，避免上游更新后出现脚本与配置不匹配。

如果上游改用新地址，可以依次传入王二小和饭太硬的 URL 或已保存的文件。省略任何末尾参数时使用对应的默认订阅：

```powershell
node update-sources.mjs ".\wex-config.json" ".\fantaiying-config.json"
```

更新后用 `git diff -- weijosn.json sources.md` 查看变化并提交这两个文件。配置里的直播源指向外部播放列表，频道条目会随各自的播放列表更新。

qist 上游更新时，比较新版 [dianshi.json](https://github.com/qist/tvbox/blob/master/dianshi.json)，重测受影响的点播线路，然后更新 `qist-sources.json` 的条目、来源提交及日期。重新运行生成命令，并一同提交变更后的 `qist-sources.json`。

## 本机保存的来源

默认从王二小的 `https://9280.kstore.vip/newwex.json` 拉取总配置。点播条目通过该配置指向的 Spider 加载。上游更换地址、校验值或站点配置时，重新生成 `weijosn.json` 就能同步这些变化。直播节目表由各自的上游独立维护，通常在应用重新加载播放列表时读取。

运行更新命令后，`.local/upstream/` 保存原始 JSON、饭太硬原始响应和解码配置、校验过的 Spider 及成功下载的直播列表。该目录的 `latest.json` 记录实际地址、相对文件路径和下载结果。内容变化会保存为新版本。传入本地王二小配置时，运行记录写入 `manual-import.json`。仅从网址读取的订阅会尝试归档其 Spider。

本次 qist 核查保存的原始配置、解码配置、Spider、脚本和测试记录位于 `.local/upstream/qist/`。各已选点播线路的源头和核查方式见 [sources.md](sources.md#qist-源头)。

点播的最终接口由 Spider 决定，总配置里的 `csp_…` 是类名。APTV 直播列表的原项目是 [Kimentanm/aptv](https://github.com/Kimentanm/aptv/blob/master/m3u/iptv.m3u)。综合直播的上游目前能追到配置中的列表地址。

在雷电模拟器中，可把生成的 JSON 放到 Android 的 Download 文件夹，再到影视 OK 的「设置 → 点播」点选文件。应用读取直播段后会同时更新直播配置。
