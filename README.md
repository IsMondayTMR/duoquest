# DuoQuest

真实 GPS 地图上的平面幻想 RPG 原型，使用 React Native、Expo 和 Mapbox。

**0.4.1 开发版** 将真实街区画成日系 2D 幻想世界。打开衣橱，可以从两位约 16 岁的原创动漫旅人中任选一位，搭配六个部位的衣饰。穿齐「森之精灵」后，女生轻抬一腿，伸手迎接金蝶。男生双脚站稳，一手叉腰，一手将蘑菇法杖立在身旁。

完整设计、PRD、48件套装草案、待定项和实现状态见 [docs/PRD.md](docs/PRD.md)。每次完成改动后更新需求源，运行 `node scripts/sync-prd.mjs` 与 `node scripts/sync-prd.mjs --check`，验证后提交并推送 GitHub；持续维护约定见 [AGENTS.md](AGENTS.md)。

<img src="docs/screenshots/atlas-travelers.png" width="560" alt="两位旅人穿齐森之精灵后的专属姿势，美术预览">

## 本地运行

工程与环境配置见 [mobile/README.md](mobile/README.md)。需要 Node.js 22.19+ 和 pnpm 11.25.0。首次克隆需安装依赖、在 `mobile/.env` 配置自己的 Mapbox 公开 token，并准备 Android 工具链后构建 APK。

APK、工具链和缓存不提交到 Git。已有本机安装包时，Windows 可双击 `mobile/start-duoquest.cmd` 启动标准版，或双击 `mobile/start-practice.cmd` 打开独立模拟器练习版。

## 当前开发进度

- 地图以草木、海岸、道路、建筑和地标插图表现真实地理，放大后逐步显示街道名称。[原始美术和生成提示](mobile/art/atlas/README.md)
- 前台 GPS、位置点、相机跟随和拒绝定位后的浏览可用。
- 左下角相机打开本机地点相册。点选地标、长按地图或使用当前位置，选一张照片并确认保存。同一地点的照片共用一个地图标记。无需登录，不上传到云端。
- 在衣橱选择「女生」或「男生」，设备会记住选择。切换旅人保留穿戴和收藏进度。换上旅行帽或咖啡杯等单品，角色会恢复日常站姿。
- M3 开发代码已接入匿名会话、附近宝箱、领取回执、收藏与云端穿戴。本机自由试穿仍独立保存。点击地图左下角的衣架打开衣橱，点击宝箱进入探索，右下角箭头用于定位和恢复跟随。
- 开箱可预览奖励并立即穿戴。衣橱展示部位、主题、稀有度和首获来源与日期。模拟器练习版可本地收集六件「森之精灵」，不创建云端身份，也不向云端发放装扮。

<img src="docs/screenshots/album-landmark.png" width="200" alt="点选地标"> <img src="docs/screenshots/album-draft.png" width="200" alt="确认照片和地点"> <img src="docs/screenshots/album-pin.png" width="200" alt="同一地点的两张照片">

截图使用项目插画演示，更多地图示例见[圣何塞](docs/screenshots/atlas-city.png)、[金门公园](docs/screenshots/atlas-park.png)与[太浩湖](docs/screenshots/atlas-lake.png)。

角色测试覆盖每位旅人的 144 种搭配，共 288 种，检查衣饰、图层顺序和专属姿势的触发条件。原生验证范围见[移动端验收记录](mobile/README.md#验收)。

开发项目已开启[Supabase 匿名登录](supabase/README.md)。标准版已在 Android 模拟器上验证[重启恢复](docs/screenshots/cloud-restored.png)、[空库存](docs/screenshots/cloud-empty-wardrobe.png)和[附近查询](docs/screenshots/cloud-no-events.png)。未登录读取库存返回 401。云端领取仍关闭，尚未发布事件。要体验开箱和穿戴，可使用独立练习版。

## 目录

| 目录 | 内容 |
|---|---|
| `mobile/` | 原生 App、素材、测试和 Windows 构建脚本 |
| `docs/` | 统一需求、本机验证记录与截图 |
| `sources/` | 既有地图 POC 和素材归档 |
| `supabase/` | M3 开发数据库迁移与本地集成测试 |

美术为技术原型。正式账户体系、探索迷雾、照片评分与双人共享仍在后续范围中。
