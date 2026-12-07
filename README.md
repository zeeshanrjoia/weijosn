# 影视 OK 线路配置

适用于影视 OK 的点播和直播配置。线路名称、顺序、API 标识和解析接口清单见 [sources.md](sources.md)。

- [weijosn.json](weijosn.json) 包含点播、直播和无需密钥的解析接口。可以将 GitHub 文件页的 Raw 地址填入影视 OK 的点播设置，也可以下载后从文件选择器导入。
- `.local/oktv-local.json` 包含完整原始配置，包括需要密钥的解析接口。运行更新命令后生成。
- 配置里的 Spider、直播播放列表和其他外部资源仍由原服务提供。仓库保存的是配置，外部资源的可用性取决于各自服务。

## 更新

需要 Node.js 20 或更新版本。在仓库目录执行：

```powershell
node update-sources.mjs
```

如果影视 OK 的设置改用了新地址，可以传入新 URL 或已保存的 JSON：

```powershell
node update-sources.mjs "https://example.com/config.json"
node update-sources.mjs ".\new-config.json"
```

更新后用 `git diff -- weijosn.json sources.md` 查看变化并提交这两个文件。配置里的直播源指向外部播放列表，频道条目会随各自的播放列表更新。

在雷电模拟器中，可把生成的 JSON 放到 Android 的 Download 文件夹，再到影视 OK 的「设置 → 点播」点选文件。应用读取直播段后会同时更新直播配置。
