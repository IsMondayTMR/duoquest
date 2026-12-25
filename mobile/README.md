# DuoQuest mobile

当前版本 0.4.1 统一使用幻想 RPG 地图，支持前台定位和六部位分层换装开发预览。首次打开显示圣何塞幻想示例地图，点击右下角箭头请求前台位置权限；未授权仍可浏览和打开衣橱。定位后显示位置点、精度和当前穿戴角色。跟随时箭头显示为绿底白色。拖动地图后停止跟随，再点箭头即可恢复。App 离开前台即停止位置监听，返回时重新检查权限。

重新开始监听时，App 等待本次监听开始后采集的定位。设备时间按整数毫秒比较，忽略旧缓存、乱序、同一毫秒重复和未来时间戳。等待期间可以浏览地图，不能靠上次坐标搜索或领取。新位置仍须经过独立的宝箱资格校验。

幻想地图保留真实道路、建筑、水域与地名。手绘树冠、蓝绿色水面和浅金色主路帮助辨认方向。村舍、樱树和树林间隔分布，放大后逐步显示暖色屋顶与街道名称。点选探索地图上的具名地标可查看真实地点名称。圣何塞、金门公园和太浩湖为示例区域，浏览示例或标记照片均不授予领取资格。

地图源为 Streets v8 与 Terrain v2 矢量数据，保持纯 2D，矢量山地阴影不启用 3D 地形。分类纹理与装饰只用于视觉表达，不影响领取资格。查看[原始美术、生成提示与打包方法](art/atlas/README.md)和[地图素材说明](assets/map/README.md)。

## 本机地点相册

1. 在探索地图上点选具名地标后点「照片」，或长按任意点。也可以在地点相册里点「使用当前位置」。手动选点无需定位权限。
2. 点「从相册选择」。预览时可修改地点名称，确认坐标与记录时间后点「保存到本机」。地图可用时会自动聚焦新照片。取消不会新增记录。
3. 探索地图直接显示圆形照片。当前位置的照片显示在旅人脚下，离开后标记仍留在保存的位置。其他标记密集或遮挡旅人时，部分照片会暂时隐藏。点照片进入该地点，点左下角相机查看「我的照片地图」。没有照片或地图尚未就绪时，相机直接打开地点相册。
4. 照片地图保留较淡的手绘景物。照片标记之间没有连线。点标记或横滑底部卡片切换地点，蓝圈标出当前照片。多个地点时可点「全部地点」回到总览。点当前照片或卡片查看该地相册，点右上角相机查看全部照片。
5. 在相册中点照片看大图，点「查看地图」可让该次到访的照片显示在地图上。删除记录需确认，仅移除应用内的副本。

系统选图器仅向应用提供选中的图片。地点相册不要求登录，不上传照片与照片记录，不参与宝箱领取。清除应用数据或卸载应用可能丢失本机记录。练习版与标准版各自保存。

系统相册的原图保持不变。应用把选中照片重新编码为 JPEG，长边最多 2048 像素，并生成缩略图。两份图片和地点记录保存在应用文档目录 `duoquest-photos-v1` 下，按记录 ID 分目录。地图按经纬度各四位小数合并同一位置的标记，记录本身保留选点精度。Android 和 iOS 的备份排除项由 [Expo 插件](plugins/withLocalAlbum.cjs)配置。更新依赖后需要重新运行原生 prebuild 和构建。

## 选择旅人与换装

点击地图左下角的衣架，在衣橱顶部选择“女生”或“男生”。两位旅人采用约 16 岁的日系动漫造型，以圆润的脸型和明亮的眼睛突出可爱的神态。首次使用默认选择女生。应用通过 AsyncStorage 将选择单独保存在本机，切换旅人保留当前搭配、收藏和宝箱进度。

头饰、上衣、下装、鞋子、背饰和手持物可独立穿脱。“穿齐森之精灵”一键装备六件，“全部卸下”恢复基础衣着。未连接收藏时，地图角色同步显示当前试穿组合。

只有穿齐“森之精灵”六件，才会显示[专属姿势和光圈](../docs/screenshots/atlas-travelers.png)。女生抬起一条腿，伸手迎接金蝶。男生双脚分开站稳，展开双肩，一手叉腰，一手扶着立在身旁的蘑菇法杖。卸下任一件或换上旅行帽、咖啡杯，旅人就会恢复日常站姿。

地图和衣橱共用 16 张透明 PNG，每张画布为 512×640，脚底锚点为 (256,590)。渲染顺序固定为光圈 → 背饰 → 鞋子 → 上衣 → 下装 → 角色 → 头饰 → 手持物。日常站姿的角色层绘制脸部，衣饰按部位叠加。穿齐套装后，角色层改用对应旅人的整身插画，只保留角色层和光圈可见。衣橱缩略图展示单件特写。`*-composite.png` 仅用于美术检查。

试穿通过 `expo-file-system` 保存在应用私有文档目录，主记录和备份均使用严格版本化格式。成功替换前保留上一份有效记录，主记录损坏时尝试备份恢复。试穿从不写入个人收藏。部件均为技术原型。

## M3 开发版

在本机 `.env` 中设置 `EXPO_PUBLIC_SUPABASE_URL` 与 `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。只使用可公开的客户端密钥。未配置时仍可使用地图和自由试穿。旧 APK 需重新构建，不能用它验证 M3。

1. 点击地图左下角的宝箱图标，再点“开始冒险”创建或恢复匿名身份。启动时只尝试恢复已有会话。清除应用数据或更换设备可能丢失匿名身份。
2. 授权前台定位后点击“搜索附近宝箱”。仅在搜索与领取时向冒险服务提交实时位置。拖动地图和切换示例区域不会改变领取资格。标准版拒绝带模拟标记的定位，但模拟器注入的坐标可能没有该标记。
3. 从列表或地图选择宝箱。客户端在点击时重新判断距离、精度、时效和活动时间，服务端负责最终结算。已领取的宝箱显示绿色打开图标。若断网可刷新收藏或重试同一宝箱。
4. 奖励卡显示新装扮叠加在当前搭配上的预览，收藏同步后可点“立即穿戴”。衣橱的“我的收藏”显示主题、稀有度、部位、首获来源和本地日期。地图以服务端返回的穿戴为准，保存失败后先重新同步确认结果。“自由试穿”仍只写本机记录，连接收藏后不再影响地图角色。

在 `mobile/` 运行 `node --env-file=.env scripts/check-adventure.mjs` 检查匿名登录开关和未登录访问限制。另加 `--create-test-user` 会在允许匿名登录的项目创建一个持久的测试账号，仅在获准时使用。2026 年 12 月 25 日开发项目恢复后，使用 App 配置确认匿名登录已开启，未登录读取背包返回 401。云端领取仍关闭，详见[服务状态](../supabase/README.md)。

如需参加定向测试，标准版读取收藏后，打开宝箱面板并点“查看测试编号”。长按复制本人编号，仅提供给测试组织者。编号用于匹配邀请，领取仍需有效邀请、已开放的宝箱和符合要求的实时位置。切到后台或退出面板会收起编号，练习版不显示编号。

开始冒险后，若仍在读取会话或等待人机验证，关闭面板或切到后台会阻止未发出的注册请求。已有身份仍可恢复。已发出的注册请求会处理返回结果，避免重复注册。

匿名注册返回 HTTP 429 或 `over_request_rate_limit` 时，“开始冒险”在本机暂时停用 60 秒。即使错误码为 `unknown`，也按 429 处理。提示不会猜测是网络还是项目额度触发了限制。倒计时结束后需手动重试，服务端可能仍然限流。可选的 Turnstile 人机验证原型默认关闭，验证失败会单独提示。

倒计时期间仍可浏览地图、自由试穿或点“重新检查已有身份”。恢复失败不会触发新注册，连续点击“开始冒险”共用同一次进行中的请求。App 按项目单独保存重试截止时间，不在这条记录里保存身份、会话或位置。若本机存储不可用，等待期只在当前进程内有效。

宝箱的有效期结束后，地图标记和列表卡片一起消失。回到前台时会重新检查时间。邀请提前撤销后，附近查询或领取响应会更新界面。单个宝箱失效或没有可用奖励时只移除该宝箱。领取全局关闭时清空附近列表。网络中断或距离过远时可重试，已有收藏和回执不受影响。

首次登录或恢复期间若身份发生变化，应用会丢弃旧身份的读取结果。收到开箱回执后，刷新收藏会核对事件、装扮和获得时间。若回执缺失或不一致，应用保留同步提示和原库存。点击“重新读取收藏”只会刷新库存，不会再次提交开箱。

### Android 模拟器本机练习

安装依赖、配置 Mapbox 并生成 Android 工程后，在 `mobile/` 运行以下命令。使用现成练习包时直接双击 `start-practice.cmd`。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-android.ps1 -Practice
.\start-practice.cmd
```

1. 确认左上角显示“本机练习”，点左下角宝箱，再点“开始练习”。如未定位，点“定位模拟器”，允许前台位置。
2. 点“寻找练习宝箱”和“打开宝箱”。点“立即穿戴”试用新部件，或继续寻找下一只。收齐六件可一键穿齐“森之精灵”。无需实际移动。
3. 关闭并重开应用，点衣架查看“练习收藏”。返回地图会保留进度。在宝箱面板选择“清空练习记录”并确认，才会删除练习收藏和穿戴，恢复自由试穿。

`-Practice` 仅构建 x86_64 的 `dist/DuoQuest-emulator.apk`，使用独立包名 `com.duoquest.mobile.emulator` 和入口 `index.practice.ts`。练习模式不加载 Supabase 客户端。地图仍需 Mapbox。练习只使用模拟器实时前台定位，临时宝箱锚点仅在内存中保留，存档只包含回执和穿戴。练习采用固定顺序，不能用来验证实地资格、正式掉落或云端结算。

## 安装与检查

需要 Node.js 22.19+、pnpm 11.25.0。

```powershell
cd mobile
pnpm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# 在 .env 填写 EXPO_PUBLIC_MAPBOX_TOKEN=pk.你的公开token
pnpm check:env
pnpm check:mapbox
pnpm typecheck
pnpm test
pnpm check:expo
```

公开 token 可以从 [Mapbox 账号](https://console.mapbox.com/account/access-tokens/) 获取。`.env` 已忽略；不要把 `sk.` 私密 token 放入 App 或 EXPO_PUBLIC_ 变量。公开变量会进入客户端构建。原生 SDK 若需要下载凭证，只能按 [RNMapbox 安装指南](https://rnmapbox.github.io/docs/install) 配置在构建侧。

## 设备运行

本机已有工具链和安装包时，在仓库根目录使用 PowerShell 运行：

```powershell
cd mobile
.\start-duoquest.cmd
```

也可以在资源管理器中双击 `mobile/start-duoquest.cmd`。入口使用仅对当前子进程生效的 PowerShell 执行策略参数，不修改用户或系统的长期策略，避免“running scripts is disabled”错误。也可直接运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-local.ps1`。

脚本会打开可见的 Android 模拟器，等待系统启动，安装现有 APK 并打开 DuoQuest。首次冷启动稍慢；安装包内嵌 JavaScript，不需要启动 Metro。这个命令运行已构建版本；修改源码后，先用 `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-android.ps1 -OutputName DuoQuest-fantasy-test.apk` 重建，再运行启动入口。

Mapbox 包含原生代码，需要 Development Build；Expo Go 不支持。

### Windows 工作区内构建

仓库提供本地工具链脚本，下载文件会校验官方哈希。JDK、SDK 存放在项目 `.tools`，缓存存放 `.cache`；环境变量只在当前进程内设置。首次克隆或原生配置变更后，需要生成 Android 工程。

```powershell
.\scripts\setup-android.ps1
pnpm exec expo prebuild --platform android --no-install
.\scripts\build-android.ps1
```

当前幻想地图版本可指定输出文件名：`.\scripts\build-android.ps1 -OutputName DuoQuest-fantasy-test.apk`。

默认输出为 `mobile/dist/DuoQuest-fantasy-test.apk`，包含 JavaScript，支持 arm64 手机和 x86_64 模拟器。它使用本地测试签名，可用于安装验证，不用于商店发布。SDK 初次安装和原生编译需要下载较多依赖。

若仅测试 arm64 手机，可使用 `.\scripts\build-android.ps1 -Architectures arm64-v8a`。

如果使用工作区 Android 模拟器，还需安装 `emulator` 和 `system-images/android-36/google_apis/x86_64`，然后运行 `.\scripts\start-emulator.ps1`。脚本启动无窗口的专用虚拟设备，ADB 地址为 `emulator-5560`；已运行时会复用。可用 `adb -s emulator-5560 emu kill` 关闭。

安装测试 APK：

```powershell
. .\scripts\android-env.ps1
adb -s emulator-5560 install -r .\dist\DuoQuest-fantasy-test.apk
adb -s emulator-5560 shell am start -n com.duoquest.mobile/.MainActivity
```

### 已有 Android 开发环境

Android 本地需要 Android Studio / SDK、JDK 17 和已启用 USB 调试的设备或模拟器：

```powershell
pnpm android --device
```

iOS 本地需要 Mac、Xcode 和相应签名。Windows 可使用 EAS 云构建；首次需要 Expo 账号、项目关联、Apple 开发者账号及设备注册。完成这些配置后：

```powershell
pnpm dlx eas-cli build --platform ios --profile development
pnpm start
```

EAS 构建环境也需要配置 EXPO_PUBLIC_MAPBOX_TOKEN。`ios-simulator` 配置只适用于模拟器，不是 iPhone 真机。原生插件配置变化后需要重新构建。

EAS 配置固定 Node 22.19.0 和 pnpm 11.25.0，避免默认云构建镜像使用不兼容的包管理器版本。

## 验收

2026 年 12 月 22 日，TypeScript、115 项移动端测试、标准版和练习版 Android 构建通过。用 [本机 Supabase Auth](../supabase/README.md#local-auth-integration) 和 App 的登录库在 Node 中验证了超额拒绝、已有身份刷新，以及模拟等待结束后的手动重试。未向云端发起注册，本次未在设备上重测新安装包。

2026 年 12 月 18–21 日，Android API 36 模拟器覆盖安装后，标准版恢复空库存，练习版保留 1/6 收藏。独立测试包使用模拟响应验证了限流后重启保留剩余时间、倒计时结束后手动重试、被拒绝的宝箱卡片移除，以及前台到期和从后台恢复时的列表更新。没有向云端发起测试领取。TypeScript、115 项移动端测试、两版 Android 构建和 iOS JavaScript 打包通过。真机和原生 iOS 仍待验证。

2026 年 12 月 17 日，标准版更新后在 Android API 36 模拟器上覆盖安装并冷启动，两次都恢复到“已收藏 0 件”。检查前后均为 1 个匿名用户、1 个会话，云端领取关闭。TypeScript、109 项移动端测试、Android 标准版构建和 iOS JavaScript 打包通过。登录限流和人机验证失败使用模拟响应验证，未向开发项目批量发起注册。

2026 年 12 月 16–17 日，Android API 36 模拟器的标准版与练习版切回前台后均先等待定位，再跟随新注入的坐标。自动化测试覆盖后台恢复、离开宝箱后收到旧坐标、重复回传和未来时间戳。TypeScript、105 项移动端测试、两版 Android 构建及 iOS JavaScript 打包通过。模拟坐标不能证明真人到场。

2026 年 12 月 16 日，Android API 36 模拟器标准版验证了圣何塞、金门公园、具名地标及空相册入口。练习版用项目插画与模拟坐标验证了[旅人和照片避让](../docs/screenshots/map-explore.png)、[三个地点四张照片](../docs/screenshots/photo-overview.png)、[横滑卡片切换地点](../docs/screenshots/photo-focus.png)、保存后聚焦、历史照片回看与重启恢复。TypeScript、102 项移动端测试、两版 Android 构建和 iOS JavaScript 打包通过。原生 iOS 和真机待验证。

2026 年 12 月 14 日，使用仓库默认配置构建标准版与练习版。Android API 36 模拟器上的标准版加载了圣何塞和金门公园地图，支持旅人切换和长按选点打开地点相册。标准版通过匿名登录、[重启恢复](../docs/screenshots/cloud-restored.png)、[读取空库存](../docs/screenshots/cloud-empty-wardrobe.png)和[附近查询](../docs/screenshots/cloud-no-events.png)。结束进程及重启模拟器后仍只有一个匿名用户、一个会话。练习版领取花叶头环、立即穿戴并[重启恢复](../docs/screenshots/practice-one-restored.png)后，云端库存仍为空。TypeScript、96 项移动端测试、11 项本地数据库测试及双平台 JavaScript 打包通过。云端领取、真实到场、云端穿戴写入和原生 iOS 仍待验证。

2026 年 12 月 13 日，Android API 36 练习版用项目插画验证了[点选地标](../docs/screenshots/album-landmark.png)、长按选点、[照片预览](../docs/screenshots/album-draft.png)、取消、保存、查看大图、[同址多次到访](../docs/screenshots/album-two.png)、[地图标记](../docs/screenshots/album-pin.png)、重启恢复及删除后原图保留。TypeScript、92 项移动端测试、11 项本地数据库测试和双平台 JavaScript 打包通过。原生 iOS、真机和系统备份还原待验证。

2026 年 12 月 13 日，TypeScript 检查、86 项移动端测试、11 项本地数据库测试以及 Android 和 iOS 的 JavaScript 打包通过。在 Android API 36 x86_64 练习版上，重启后仍选中[男生和森林六件](../docs/screenshots/atlas-boy.png)。[卸下头饰](../docs/screenshots/atlas-partial.png)恢复日常站姿，穿齐后切换[女生](../docs/screenshots/atlas-girl.png)保留六件。模拟定位时，[地图角色](../docs/screenshots/atlas-position.png)显示所选旅人的专属姿势。本机练习包使用专用于模拟器的 Mapbox 证书配置，正式工程不包含此配置。物理真机和 iOS 原生运行仍待验证。

运行 `node --test tests/traveler.test.mjs tests/traveler-preference.test.mjs` 检查素材与旅人选择。两位旅人各有 144 种搭配，共 288 种。测试逐一检查图层顺序、基础衣着、当前部件和专属姿势，并单独验证选择的保存与恢复。

12 月 13 日的标准包在当时的模拟器上出现 `CertPathValidatorException`，重试后仍无法验证地图证书链。12 月 14 日使用默认配置复测时未复现。仓库不包含本机证书。

在设备上开启定位，未连接收藏时先在自由试穿中穿齐套装，已连接时则在收藏中穿齐。切换旅人，检查衣橱与地图角色是否同步换姿。卸下一件后应恢复日常站姿。重启应用后应保留所选旅人和原有穿戴。

### 历史构建记录

2026年12月13日，加入旅人选择前，Android API 36 x86_64 模拟器验证了[地图图标](../docs/screenshots/map-icon-controls.png)、三个按钮的读屏标签、衣橱与探索面板、点击箭头请求一次性定位、拖动切换至自由浏览和再点箭头恢复跟随。定位来自模拟器，物理真机和 iOS 原生运行仍待验证。

2026年12月11日，0.4.1 按用户要求固定为完整幻想风格，移除风格切换栏与标准/纯配色分支。Android 模拟器已确认首次加载、示例区域的真实纹理及地标、衣橱已保存穿戴，以及定位角色与跟随正常。TypeScript、36项现有测试通过；两种矢量源和两种字重的字体接口均 HTTP200。

当时的安装包为 `mobile/dist/DuoQuest-fantasy-test.apk`（98,674,694 bytes，versionCode5）。SHA256：`3D95CB7CB3332C0B3BC704A1818D031584F3F69AAFB506C24AF3D25A6B801BA4`。本地启动入口已指向该版本；截图见 `docs/screenshots/fantasy-only-home.png`、`fantasy-only-park.png` 和 `fantasy-only-position.png`。

2026年12月10日，换装版本0.4.0在 Android API36 x86_64 模拟器（host 图形模式）通过单套与混搭渲染、六槽逐个卸下即关闭套装效果、地图角色同步、混搭后强制结束进程并重启恢复。TypeScript、Expo 依赖检查和36项单元测试通过，其中12项覆盖主记录部分写入失败、备份写入失败和损坏记录恢复。10张运行层的画布、透明通道、锚点与 manifest 哈希核对通过。

换装安装包为 `mobile/dist/DuoQuest-wardrobe-test.apk`（98,675,722 bytes，versionCode 4，arm64-v8a / x86_64，本地测试签名）。SHA256：`74EE330264DB8B5958AE43279780A48C743362D3F6390A84D3C943C201A251D3`。截图见 `docs/screenshots/wardrobe-final-forest.png`、`wardrobe-final-mixed.png`、`wardrobe-final-map-forest.png`、`wardrobe-final-map-mixed.png`、`wardrobe-final-restored.png`。真机与 iOS 仍待回归；下一步是 M3 宝箱、单件入库和穿戴保存闭环。

2026年12月9日，RPG 版本 0.3.0 在 Android API36 x86_64 模拟器（host 图形模式）通过：真实地图及三种模式渲染、自由浏览时切换模式保留地理位置、公园分类纹理和真实地点图标、太浩湖水纹与矢量山地阴影、地标点击显示真实名称、GPS 角色随注入坐标移动，切换三种模式后继续跟随。首次预览没有位置角色。TypeScript 和16项单元测试通过；官方样式规范校验无错误，样式、两个矢量源和两种字重的 glyphs 接口均 HTTP 200。

该版本安装包为 `mobile/dist/DuoQuest-rpg-test.apk`（98,555,880 bytes，arm64-v8a / x86_64，本地测试签名）。SHA256：`2ECF955123D824357E70AF1D3E0A1C1EB3EEF74C293564BF459623F8192C3013`。截图见 `docs/screenshots/rpg-final-initial.png`、`rpg-final-follow.png`、`rpg-final-place.png` 和 `rpg-lake.png`。原型图标尚需美术精修；ARM64 真机、物理 GPS、双指手势及 iOS 原生仍待回归。后续单套换装验证见上方0.4.0记录。

2026年12月9日，GPS 版本在 Android API36 x86_64 模拟器通过以下验证：首次启动无授权弹窗、拒绝仍可浏览、精确与粗略授权、坐标注入与跟随、拖动后自由浏览、回到当前位置、定位关闭与恢复、后台返回、永久拒绝后的设置入口及恢复。APK 没有后台定位和定位前台服务权限，iOS 配置没有后台定位模式。

TypeScript、Expo 依赖检查和13项单元测试通过。坐标来自模拟器 GNSS 注入；精度为接口报告值，物理设备 GPS 精度、双指手势及 iOS 原生构建仍需回归。GPS 安装包是 `mobile/dist/DuoQuest-gps-test.apk`。

2026年12月4日实测：Android API36 x86_64 模拟器，host 图形模式，独立 APK 安装启动、真实底图、拖动、断网错误提示及恢复网络后重试通过。ARM64 架构已打包；物理真机、双指手势和 iOS 原生构建仍待回归。此机的 SwiftShader 图形模式因着色器容量限制未能完整绘制地图，host 模式正常。

- 安装启动后，地图道路和地名实际可见，Mapbox 标识及 attribution 可访问。
- 拖动正常，双指缩放已启用但仍待真机回归；首次启动不弹出 GPS 权限，点击定位后才请求。
- token 未配置时显示设置提示。
- 无效 token、断网或 30 秒未完成首次渲染时显示错误，按钮能重新加载。
- 快速重复重试时，旧地图回调不会改变新地图的状态。

`pnpm export:android` / `pnpm export:ios` 仅验证 JavaScript 打包，不生成 APK / IPA，也不能证明原生地图渲染通过。

版本依据：[Expo SDK 55](https://expo.dev/changelog/sdk-55)、[SDK 55 依赖表](https://github.com/expo/expo/blob/sdk-55/packages/expo/bundledNativeModules.json)、[RNMapbox 10.3.12](https://github.com/rnmapbox/maps/releases/tag/v10.3.12)。
