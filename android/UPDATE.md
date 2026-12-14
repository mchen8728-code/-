# 共读小屋 · 正式更新

用户安装的包名为 com.jingjing.readingroom.direct。旧版 com.jingjing.readingroom 仅用于保留原设备记录，不要再对旧版推送新包。版本号由运行序号加 1000 得出，必须递增。

GitHub Actions 只生成中间产物。不要直接分享测试签名 APK，也不要把签名材料放进仓库或缓存。

1. 核对主分支提交、工作流运行记录、产物 ZIP 的 SHA256 和包内 SHA256SUMS.txt。
2. 使用原站点 jingjing-weread-room 的 scripts/release-direct.py 和 Android SDK Build Tools 对产物离线签名。两份私人签名备份由所有者分别保管，仅在授权的私密环境中读取。不要打印或提交凭据，输入和输出目录均在源码外。
3. 加 --publish 准备 public/room-apk，按站点原流程构建发布。校验线上 latest.json 和按序拼合的分片与本地新包完全一致，并核对包名、版本和固定签名。只将离线签过的正式包交给用户。
4. 已安装直更版的设备可从小屋目录检查更新，也可使用桌面快捷方式。
