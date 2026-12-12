# DuoQuest

真实 GPS 地图上的平面幻想 RPG 原型，使用 React Native、Expo 和 Mapbox。

当前可运行版本为 **0.4.1**：固定幻想地图、前台定位、真实地点地标，以及六部位分层换装。Android 模拟器已验证；物理真机和 iOS 原生验证仍待完成。

完整设计、PRD、48件套装草案、待定项和实现状态见 [docs/PRD.md](docs/PRD.md)。每次完成改动后更新需求源，运行 `node scripts/sync-prd.mjs` 与 `node scripts/sync-prd.mjs --check`，验证后提交并推送 GitHub；持续维护约定见 [AGENTS.md](AGENTS.md)。

![幻想地图](docs/screenshots/fantasy-only-position.png)

## 本地运行

工程与环境配置见 [mobile/README.md](mobile/README.md)。需要 Node.js 22.19+ 和 pnpm 11.25.0。首次克隆需安装依赖、在 `mobile/.env` 配置自己的 Mapbox 公开 token，并准备 Android 工具链后构建 APK。

APK、工具链和缓存不提交到 Git。已有本机安装包时，Windows 可双击 `mobile/start-duoquest.cmd` 启动。

## 当前开发进度

- 地图固定为幻想风格，保留现实道路、水域、建筑与地名。
- 前台 GPS、位置点、相机跟随和拒绝定位后的浏览可用。
- 森林单套六件、两件混搭样例、完整穿戴静态效果与本机穿戴恢复可用。
- M3 探索收集正在开发：纯状态模型和14项领取/库存测试已加入；数据库结构为草案，尚未连接项目或应用到云端，宝箱 UI 和客户端接口尚未完成。

移动端当前 TypeScript 检查与50项单元测试通过。M3 草案说明见 [supabase/README.md](supabase/README.md)。

## 目录

| 目录 | 内容 |
|---|---|
| `mobile/` | 原生 App、素材、测试和 Windows 构建脚本 |
| `docs/` | 统一需求、本机验证记录与截图 |
| `sources/` | 既有地图 POC 和素材归档 |
| `supabase/` | M3 数据库草案与独立开发检查工具 |

美术为技术原型。账户、实际装扮获得、云端库存、探索迷雾、照片评分与双人共享仍在后续范围中。
