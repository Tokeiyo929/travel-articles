# 山河手帖

原生 iPhone 和 iPad 旅行手记。支持 iOS 17 及以上，使用 SwiftUI、MapKit、ImageIO 和 AVKit。正文、媒体索引、城市和交通行程随安装包分发。封面、照片、视频封面和视频从腾讯 COS 按需下载。「轨迹」页独立记录位置，配置同步服务并通过机主短信登录后通过 HTTPS 同步。Apple 地图底图需要网络或系统已有的地图缓存。

## 轨迹

- 「今日轨迹」根据最近的定位速度显示估计时速和出行状态。速度不可用时，尝试用短时间内的位移估算。超过 30 秒没有有效速度就隐藏旧状态。判断只在设备上进行，不改变定位点的记录与上传。
- 默认分档按 km/h 计算，低于 1.5 为静止，从 1.5、8、35、150、420 起分别推测为步行、骑行、乘车、乘火车和乘飞机。通过最近样本的中位数和持续时间减少误判。静止时不能区分坐着或站立，低速列车和汽车等速度接近的交通工具也可能混淆。
- 每次启动默认显示「轨迹」，获得定位权限后自动记录，锁屏或切换应用后可继续记录。应用内没有开始或停止记录的开关。在系统设置中撤销定位权限后停止采集，恢复授权后自动续记。拒绝定位不影响查看历史和阅读手帖。
- 「每日记录」按设备本地日期查看。原始位置使用 WGS-84，国内显示时转换为 GCJ-02。使用机主手机号和六位短信验证码登录后，所有待传点和新定位点自动上传，应用内没有关闭同步的开关。凭证保存在设备钥匙串。未登录、登录过期或断网时，定位点进入本机待传队列，登录或恢复网络后自动补传。
- GitHub Release 已配置同步服务。Actions 将仓库变量 `JOURNAL_SERVICE_URL` 写入设备版的 `Info.plist`，登录、上传、每日记录、足迹和手帖媒体共用 `TrackServiceURL`。服务端校验机主会话。公开包不含登录凭证、私人历史地址或 COS 密钥。
- 自行构建时需配置 `TrackServiceURL`，未配置时不采集定位点。更换 Release 服务时，核实公开 HTTPS 根地址（不含末尾斜杠），同步更新仓库变量和 `tools/check_release.py` 中该地址的 UTF-8 SHA-256 摘要。
- 「每日记录」合并服务返回的日期、本机缓存和待传定位点。无服务配置或返回空列表时保留历史，日期索引丢失时会从本机已有的逐日轨迹重建。
- 定位授权、锁屏记录和断网恢复须在真机验证。模拟器巡访使用独立缓存和测试轨迹，不申请定位权限、不连接轨迹服务。

## 阅读与地图

- 首次加载媒体需在「轨迹」页用机主手机号登录。应用向同一服务获取临时下载地址，直接从 COS 下载并校验内容，按文件摘要缓存到设备。照片按显示尺寸解码后另有内存缓存。播放视频前先下载完整文件。已缓存的媒体可离线查看，系统清理缓存后需要重新下载。

- 在「手帖」按旅行日期浏览，搜索城市、景点、图注或正文。
- 打开游记后可横滑连拍、全屏翻图、双击或捏合缩放、播放视频和分享。文末切换下一篇，返回时回到进入阅读前的页面。
- 在「足迹」点地图上的城市读手帖。点按航线或打开顶部「行程」查看交通方式、日期和班次。图层菜单可分别隐藏路线和轨迹，也可查看定位点总数、刷新足迹。
- 首次登录后打开「足迹」，应用通过 `/api/tracks/atlas` 按入库 ID 分页同步全部定位点，每页写入本机 SQLite。再次打开时先显示缓存，再从最后成功保存的 ID 增量同步。若中途断网，可在图层菜单选择「刷新足迹」续传。
- 足迹图按采集时间排列轨迹，保留原始坐标精度和相近点，并合并本机待上传定位点。同日相邻位置相距超过 50 公里或跨日相距超过 700 米时断开连线，孤立位置单独显示。

## 打开与构建

使用 Xcode 16 或更新版本打开 [App.xcodeproj](ios/App/App.xcodeproj)，选择 App scheme 和模拟器运行。真机运行需要选择自己的签名团队。项目使用 Swift 5 语言模式，不依赖第三方运行库。构建时需要 Python 3.9 或更高版本。

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath build CODE_SIGNING_ALLOWED=NO
```

推送相关文件到 main 或在 main 手动运行 [GitHub Actions](https://github.com/Tokeiyo929/travel-articles/actions/workflows/build-ios.yml) 后，工作流构建设备版和模拟器版。通过公开配置检查和测试后，每次构建自动发布 `ipa-<构建号>` [GitHub Release](https://github.com/Tokeiyo929/travel-articles/releases)，并保留 `travel-unsigned` 和 `smoke-screenshots` 两个 artifact。

[下载最新公开版 IPA](https://github.com/Tokeiyo929/travel-articles/releases/latest/download/travel-unsigned.ipa)。用自己的证书签名安装，在「轨迹」页用机主手机号和短信验证码登录即可同步，无需修改安装包配置。

## 内容更新

1. 在根目录编辑 `tripN.md`，沿用现有元数据、一级标题、段落、照片、视频和列表格式。媒体使用 `images/` 下的相对路径。
2. 更新 `visited-cities.json` 和 `journeys.json` 中的城市、行程和手帖编号。坐标使用 WGS-84。
3. 从仓库根目录执行本地检查，再重新构建安装包。

```sh
python3 -I lint_trip.py trip5.md
python3 tools/build_content.py
python3 -m unittest discover -s tests
```

Xcode 的 Bundle journal 阶段执行 [内容构建脚本](tools/build_content.py)，只生成应用包内的 `Journal/catalog.json`。离线检查索引可用 `python3 tools/build_content.py --output build/Journal`。

新增或替换媒体时，推送前在本机运行 `python3 tools/publish_media.py`。该工具依赖 `requests`，从环境变量 `JOURNAL_SERVICE_URL` 读取服务根地址，从 `JOURNAL_PUBLISH_TOKEN` 或本机 `.local/journal-publish.token` 读取发布凭据。它仅上传手帖引用的缺失对象到 `journal/`，回读新文件并核对 SHA-256。加 `--verify` 会回读全部文件。旧版本的媒体保留，MyFood 的清理任务不处理此目录。发布凭据不放入源码、Actions 或安装包。

## 测试

- [内容测试](tests/test_content.py) 核对文稿和媒体、城市统计、凭据配置与 Xcode 源文件清单。模拟器中的 [轨迹测试](ios/App/App/Debug/TrackChecks.swift) 检查分页、续传、补传排序、断档和孤立点。
- [核心回归](tests/CoreTests.swift) 通过 swiftc 单独编译，检查解码、检索、切篇、图集索引和路线端点。
- [模拟器脚本](tests/run_simulator.sh) 把媒体测试文件放入应用临时目录。Debug 的 `-autoTest` 检查图片、视频和地图数据，`-autoSmoke` 重启后仅从缓存读取媒体并逐页截图。Release 不包含这两个入口。

## 本机档案与轨迹

`materials/` 保存写作索引和笔记，旧版 `materials/tracks/tracks_all.json` 仅用于估算城市停留天数。安装包不含定位点。历史文件和 `images/` 中的媒体仍受 Git 版本管理，更新前请检查隐私。`.local/` 和 `.zcode/` 只在本机保留。

仅手动整理写作素材和旧版城市统计时需要安装 psycopg 并在进程环境中设置 `TRAVEL_DATABASE_URL`。按天整理用 `pull_trackpoints.py`，刷新旧版统计来源用 `python3 pull_trackpoints_all.py --refresh`。不要提交连接凭据和原始缓存。
