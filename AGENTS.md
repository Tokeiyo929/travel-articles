# 交付约定

每次完成修改后，运行相关检查，将本次改动提交到 Git，并为该提交构建 IPA。

- 手帖新增或替换媒体时，推送前运行 `tools/publish_media.py` 发布到 COS 并核对结果。IPA 的 `Journal/` 只保留 `catalog.json`，发布凭据仅供本机使用。
- 推送到 `main` 后，跟踪对应提交的 GitHub Actions 工作流 `Build native iOS`。如果路径过滤未触发构建，手动触发同一工作流。
- 每次出包都要发布 GitHub Release。确认 `travel-unsigned` 产物生成，并核对 `ipa-<构建号>` Release 的提交和 `travel-unsigned.ipa` 附件。只发布通过测试和公开配置检查的 Actions 原包。向用户提供提交号、Release 和 IPA 下载位置，并说明需要自行签名。
- Release 必须通过 Actions 变量 `JOURNAL_SERVICE_URL` 配置公开的 `TrackServiceURL`，机主登录后上传和历史读取使用同一同步服务。交付前核对 IPA 配置和历史接口。若本机已配置历史服务，仅在本地私人副本中保留 `TrackHistoryURL`。私人地址、凭据和私人 IPA 不提交、不上传。
