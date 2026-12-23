# 山河手帖

原生 iPhone 和 iPad 旅行手记。支持 iOS 17 及以上，使用 SwiftUI、MapKit、ImageIO 和 AVKit。正文、封面、图集、视频和轨迹都随安装包分发。Apple 地图底图需要网络或系统已有的地图缓存。应用不采集定位，也不连接轨迹数据库。

## 阅读与地图

- 在「手帖」按旅行日期浏览，搜索城市、景点、图注或正文。
- 打开游记后可横滑连拍、全屏翻图、双击或捏合缩放、播放视频和分享。文末切换下一篇，返回时回到进入阅读前的页面。
- 在「足迹」点城市读手帖，或从下方城市列表选择。点按航线或打开「行程」查看交通方式、日期和班次。图层菜单可分别隐藏路线和轨迹。

## 打开与构建

使用 Xcode 16 或更新版本打开 [App.xcodeproj](ios/App/App.xcodeproj)，选择 App scheme 和模拟器运行。真机运行需要选择自己的签名团队。项目使用 Swift 5 语言模式，不依赖第三方运行库。构建时需要 Python 3.9 或更高版本。

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath build CODE_SIGNING_ALLOWED=NO
```

推送相关文件到 main 后，[GitHub Actions](https://github.com/Tokeiyo929/travel-articles/actions/workflows/build-ios.yml) 构建设备版和模拟器版。通过测试的运行会提供 `travel-unsigned` 和 `smoke-screenshots` 两个 artifact。下载后解压，使用自己的证书签名 IPA 才能安装。工作流不会发布 Release。

## 内容更新

1. 在根目录编辑 `tripN.md`，沿用现有元数据、一级标题、段落、照片、视频和列表格式。媒体使用 `images/` 下的相对路径。
2. 更新 `visited-cities.json` 和 `journeys.json` 中的城市、行程和手帖编号。坐标使用 WGS-84。
3. 从仓库根目录执行本地检查，再重新构建安装包。

```sh
python3 -I lint_trip.py trip5.md
python3 tools/build_content.py
python3 -m unittest discover -s tests
```

Xcode 的 Bundle journal 阶段执行 [内容构建脚本](tools/build_content.py)，生成应用包内的 `Journal/catalog.json` 并只复制手帖引用的媒体。原始文稿、写作素材和数据库配置不参与复制。离线查看构建结果可用 `python3 tools/build_content.py --output build/Journal`。

## 测试

- [内容测试](tests/test_content.py) 核对文稿和媒体、轨迹断档、坐标、凭据配置与 Xcode 源文件清单。
- [核心回归](tests/CoreTests.swift) 通过 swiftc 单独编译，检查解码、检索、切篇、图集索引和路线端点。
- Debug 的 `-autoTest` 在模拟器内检查图片、视频和地图数据。`-autoSmoke` 走真实导航，由 [模拟器脚本](tests/run_simulator.sh) 逐页截图。Release 不包含这两个入口。

## 本机档案与轨迹

`materials/` 保存写作索引和笔记，其中 `materials/tracks/tracks_all.json` 是地图的轨迹来源。该文件和手帖引用的媒体会进入公开构建产物，更新前请检查隐私。`.local/` 和 `.zcode/` 只在本机保留。

仅手动更新轨迹时需要安装 psycopg 并在进程环境中设置 `TRAVEL_DATABASE_URL`。按天整理用 `pull_trackpoints.py`，全量刷新用 `python3 pull_trackpoints_all.py --refresh`。不要提交连接凭据和原始缓存。
