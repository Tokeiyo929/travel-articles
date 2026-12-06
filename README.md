# 山河手帖

网站入口是 `index.html`。`tripN.md` 是游记正文，`tripN.html` 和 `trips-config.json` 由 `create_trip.py` 生成。发布用图片、视频和封面放在 `images/`，网页运行库放在 `vendor/`。

## 编辑和预览

```sh
python -I lint_trip.py trip5.md
python create_trip.py trip5.md
python run_server.py
```

在浏览器打开 `http://localhost:8080`。需要重建所有游记页面时，运行 `python create_trip.py --rebuild`。

## 小程序

`miniprogram/` 是微信小程序，`journeys.json` 和 `visited-cities.json` 提供地图数据。文章更新后可运行 `node miniprogram/build.js` 生成 `miniprogram/data/articles.js`。地图路线更新时依次运行以下命令，重新生成栅格图层和瓦片。

```sh
node miniprogram/build.js
node ci/build-map-layers.mjs
node ci/build-map-tiles.mjs
node ci/test-map.mjs
```

## 写作与本机档案

- `materials/` 存放留作写作参考的素材索引和判读笔记。
- `.local/materials/` 存放本机的历史素材索引、GPS 和批次归档。`.local/orders/` 存放原始订单和携程导出解析脚本。`.local/` 由 Git 忽略。
- `.zcode/` 保留写作技能引用的语料库和构思资料。
