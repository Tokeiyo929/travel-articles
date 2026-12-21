# 山河手帖

同一套游记供 GitHub Pages 网站和微信小程序使用。正文写在根目录的 `tripN.md`，图片、视频和封面放在 `images/`。在仓库根目录执行下列命令，推荐 Python 3.12 和 Node.js 22 或更新版本。

## 日常编辑

```sh
python -I lint_trip.py trip5.md
npm run build
npm test
npm start
```

打开 [本地预览](http://localhost:8080/)。可以用 `python run_server.py 8081` 换端口。预览服务只监听本机，支持站点根目录和 `/travel-articles/` 两种路径。

| 入口 | 读取 | 产出 |
| --- | --- | --- |
| `python create_trip.py --rebuild` | `tripN.md`、`templates/` | `index.html`、`tripN.html`、`trips-config.json`、`sitemap.xml` |
| `node miniprogram/build.js` | 上一步配置、正文、`visited-cities.json`、`journeys.json`、`materials/tracks/tracks_all.json` | `miniprogram/data/articles.js` 和 `miniprogram/data/atlas.js` |

`npm run build` 按表格顺序执行两步。仅修改一篇的网页可用 `python create_trip.py trip5.md`。移除手帖时同步移除对应的生成页并更新城市关联，再全量重建。提交时带上生成文件。构建不连接外部数据库，也不推送到本机其他项目。

首页在构建时生成，按日期倒序排列。文章页用本地 Marked 解析正文，再用 DOMPurify 清理内容。`base.css` 管公共样式，`index.css` 和 `trip.css` 管页面排版，`gallery.js` 管灯箱。地图页面只载入轨迹和城市数据，阅读页只载入游记数据。

## 测试和预览

- `npm test` 与 `node ci/test-map.mjs` 等价。测试按地图、内容、工具、页面、构建分在 `ci/tests/`，使用内置 Node 测试框架、Python 和 Git。数据库和上传服务均为模拟调用。
- 网页交互测试使用 Chrome 和 Python Playwright。安装 Chrome 后执行 `python -m pip install playwright` 和 `npm run test:web`。脚本会启动临时本地服务器。
- 微信开发者工具测试先执行 `npm ci`，再用开发者工具的 CLI 执行 `cli.bat auto --project <miniprogram绝对路径> --auto-port 9420`。连接后执行 `npm run test:wechat`。可用环境变量 `WXAUTO_PORT` 指定其他端口。截图命令为 `node ci/shot.mjs`，输出在 `ci/out/`。
- 微信开发者工具不能模拟原生地图上精确的指尖落点。发布前在手机上核对城市名、航线点按、图集滑动和视频播放。

## 轨迹与本机资料

- 手动从 Neon 更新轨迹时才需安装 `psycopg` 并在进程环境中设置 `TRAVEL_DATABASE_URL`。按天整理用 `pull_trackpoints.py`，更新地图用 `python pull_trackpoints_all.py --refresh`。连接字符串和原始缓存不能提交。
- `materials/` 存放写作素材索引、判读笔记和地图抽稀数据。地图所用的轨迹会随小程序发布。
- `.local/materials/` 和 `.local/orders/` 存放本机档案、订单与解析脚本。`.zcode/` 保留写作使用的语料和构思资料。

## 交互实现参考

- [PhotoSwipe 键盘与焦点管理](https://github.com/dimsemenov/PhotoSwipe/blob/cd41cb587a460634e4cae53134f3d01d06e284a6/src/js/keyboard.js) 用于对照灯箱切换、关闭和焦点归还。
- [TDesign 小程序轮播](https://github.com/Tencent/tdesign-miniprogram/blob/5bd8700489f4815d19543cc469100fdb83bff594/packages/components/swiper/swiper.ts) 和 [返回顶部](https://github.com/Tencent/tdesign-miniprogram/blob/5bd8700489f4815d19543cc469100fdb83bff594/packages/components/back-top/back-top.ts) 用于对照轮播来源、当前页和滚动状态。
- [微信地图事件](https://developers.weixin.qq.com/miniprogram/dev/component/map.html)、[Taro 地图类型](https://github.com/NervJS/taro/blob/1f60c5f63e3fed62cafa5864a5d74950965bc87c/packages/taro-components/types/Map.d.ts) 与 [Leaflet 线段距离算法](https://github.com/Leaflet/Leaflet/blob/v1.9.4/src/geometry/LineUtil.js#L209-L233) 用于核对事件参数和按坐标定位航线。
