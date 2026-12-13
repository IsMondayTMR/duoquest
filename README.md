# DuoQuest

真实 GPS 地图上的平面幻想 RPG 原型，使用 React Native、Expo 和 Mapbox。

当前可运行版本为 **0.4.1**：固定幻想地图、前台定位、真实地点地标，以及六部位分层换装。Android 模拟器已验证；物理真机和 iOS 原生验证仍待完成。

完整设计、PRD、48件套装草案、待定项和实现状态见 [docs/PRD.md](docs/PRD.md)。每次完成改动后更新需求源，运行 `node scripts/sync-prd.mjs` 与 `node scripts/sync-prd.mjs --check`，验证后提交并推送 GitHub；持续维护约定见 [AGENTS.md](AGENTS.md)。

<img src="docs/screenshots/map-icon-controls.png" width="320" alt="幻想地图，左下角为衣架和宝箱，右下角为定位箭头">

## 本地运行

工程与环境配置见 [mobile/README.md](mobile/README.md)。需要 Node.js 22.19+ 和 pnpm 11.25.0。首次克隆需安装依赖、在 `mobile/.env` 配置自己的 Mapbox 公开 token，并准备 Android 工具链后构建 APK。

APK、工具链和缓存不提交到 Git。已有本机安装包时，Windows 可双击 `mobile/start-duoquest.cmd` 启动标准版，或双击 `mobile/start-practice.cmd` 打开独立模拟器练习版。

## 当前开发进度

- 地图固定为幻想风格，保留现实道路、水域、建筑与地名。
- 前台 GPS、位置点、相机跟随和拒绝定位后的浏览可用。
- 森林单套六件、两件混搭样例、完整穿戴静态效果与本机穿戴恢复可用。
- M3 开发代码已接入匿名会话、附近宝箱、领取回执、收藏与云端穿戴。本机自由试穿仍独立保存。点击地图左下角的衣架打开衣橱，点击宝箱进入探索，右下角箭头用于定位和恢复跟随。

- 开箱可预览奖励并立即穿戴。衣橱展示部位、主题、稀有度和首获来源与日期。模拟器练习版可本地收集六件「森之精灵」，不创建云端身份，也不向云端发放装扮。

<img src="docs/screenshots/practice-reward.png" width="272" alt="模拟器练习宝箱的单件奖励和立即穿戴按钮"> <img src="docs/screenshots/practice-restored.png" width="272" alt="重启后练习衣橱保留六件套与获得记录">

2026年12月13日，TypeScript、79 项移动端测试、11 项本地数据库测试和 Android / iOS JavaScript 打包通过。开发项目已部署[数据库迁移](supabase/README.md)，未登录读取库存返回 401。匿名登录与领取关闭，未发布事件，云端登录与真机收集仍待验证。

## 目录

| 目录 | 内容 |
|---|---|
| `mobile/` | 原生 App、素材、测试和 Windows 构建脚本 |
| `docs/` | 统一需求、本机验证记录与截图 |
| `sources/` | 既有地图 POC 和素材归档 |
| `supabase/` | M3 开发数据库迁移与本地集成测试 |

美术为技术原型。正式账户体系、探索迷雾、照片评分与双人共享仍在后续范围中。
