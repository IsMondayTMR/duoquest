import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const requirements = read('docs/requirements-v1.json');
const context = read('docs/duoquest-context.json');
const mobile = read('mobile/package.json');
const cosmetics = context.latest_cosmetic_design;
const slots = cosmetics.slots;
if (slots.length !== 6 || cosmetics.sets.some(set => set.pieces.length !== slots.length)) {
  throw new Error('The cosmetic draft must retain six named pieces per set.');
}
if (requirements.snapshot.canonical_block_count !== requirements.snapshot.blocks.length) {
  throw new Error('Requirements snapshot block count does not match.');
}
if (requirements.version !== context.requirements_baseline.version) {
  throw new Error('Requirements and context versions differ.');
}

const cell = value => String(value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
const table = (headings, rows) => [
  `| ${headings.map(cell).join(' | ')} |`,
  `| ${headings.map(() => '---').join(' | ')} |`,
  ...rows.map(row => `| ${row.map(cell).join(' | ')} |`),
].join('\n');
const list = values => values.map(value => `- ${value}`).join('\n');
const shiftHeadings = markdown => markdown.replace(/^(#{1,5}) /gm, '$1# ');
const body = requirements.snapshot.blocks.map(block => shiftHeadings(block.markdown)).join('\n\n');
const map = context.established_design.map;
const atlas = context.implementation_verified.mobile_anime_atlas;
const album = context.implementation_verified.local_photo_album;
const prototype = atlas.assets;
const foundation = context.implementation_verified.mobile_adventure_foundation;
const pilot = context.implementation_verified.local_pilot_access;
const login = context.implementation_verified.anonymous_login_review;
const budget = context.implementation_verified.local_signup_budget;
const android = context.implementation_verified.foreground_recheck;
const travel = context.travel_frog_proposal;
const delivery = context.implementation_verified.mobile_fantasy_only;

const sections = [
  '# DuoQuest 完整产品需求与设计',
  `需求基线 **${requirements.version}** · 汇总更新 **${requirements.updated_on}** · 当前 App **${mobile.version}**。`,
  '本稿区分已确认要求、沿用设计、未确认提案、延期内容和实际实现。历史交付记录保留对应版本；当前地图固定为幻想 RPG 风格。',
  '## 当前可运行交付',
  '### 前台定位与宝箱验证',
  android.checks,
  android.local_rehearsal,
  android.hosted_review,
  '[开发库只读检查](../supabase/checks/adventure-access.sql) · [检查范围与复测方法](../supabase/README.md)',
  '### 我的照片地图',
  map.art,
  album.summary,
  '<img src="screenshots/map-explore.png" width="220" alt="探索地图"> <img src="screenshots/photo-overview.png" width="220" alt="三个地点的照片总览"> <img src="screenshots/photo-focus.png" width="220" alt="切换地点后的地图与卡片">',
  album.privacy,
  context.implementation_verified.mobile_photo_map.checks,
  '### 标准版登录与练习版收集',
  foundation.summary,
  login.settings,
  login.behavior,
  login.client_retry,
  login.local_recheck,
  login.verification,
  foundation.checks.android_recheck,
  '[标准版重启恢复](screenshots/cloud-restored.png) · [云端衣橱](screenshots/cloud-empty-wardrobe.png) · [附近事件查询](screenshots/cloud-no-events.png) · [练习版重启恢复](screenshots/practice-one-restored.png)',
  context.implementation_verified.android_auth_smoke.location_limit,
  '### 本机测试包',
  `以下本地测试包版本为 ${android.app_version}（versionCode ${android.version_code}）。安装包不提交 Git。可用文件大小和 SHA-256 区分同版本号的历史构建。`,
  table(['版本', '构建日期', 'Windows 启动入口', '架构', '文件大小（字节）'], [
    ['标准版', android.standard.built_on, '`mobile/start-duoquest.cmd`', android.standard.abis.join(' / '), android.standard.bytes.toLocaleString('en-US')],
    ['独立练习版', android.practice.built_on, '`mobile/start-practice.cmd`', android.practice.abis.join(' / '), android.practice.bytes.toLocaleString('en-US')],
  ]),
  list([android.standard, android.practice].map(build => `\`${build.path}\` · SHA-256 \`${build.sha256}\``)),
  '### 早期地点相册验收',
  '[点选地标](screenshots/album-landmark.png) · [确认照片](screenshots/album-draft.png) · [同一地点的两次到访](screenshots/album-two.png) · [地图照片标记](screenshots/album-pin.png)',
  album.checks,
  '### 早期地图与旅人验收',
  atlas.summary,
  '[两位旅人](screenshots/atlas-travelers.png) · [地图角色](screenshots/atlas-position.png) · [男生衣橱](screenshots/atlas-boy.png) · [女生衣橱](screenshots/atlas-girl.png) · [城市](screenshots/atlas-city.png) · [公园](screenshots/atlas-park.png) · [湖泊](screenshots/atlas-lake.png)',
  atlas.checks,
  '### 先前的图标与练习版验证',
  '[地图与图标按钮](screenshots/map-icon-controls.png)',
  foundation.checks.android_map_controls,
  '[本机练习奖励](screenshots/practice-reward.png) · [重启后恢复衣橱](screenshots/practice-restored.png)',
  foundation.checks.android_practice,
  '### 先前的幻想地图版本',
  `此前已验证 Android 原型为 **${delivery.app_version}**，versionCode **${delivery.artifact.version_code}**，支持 ${delivery.artifact.abis.join(' / ')}，使用本地测试签名。`,
  `当时的安装包：\`${delivery.artifact.path}\`（${delivery.artifact.bytes.toLocaleString('en-US')} bytes）。APK 与工具链不提交到 Git；本地启动入口为 \`mobile/start-duoquest.cmd\`。`,
  list(delivery.checks.native_smoke),
  '[当时的首页](screenshots/fantasy-only-home.png) · [公园地形](screenshots/fantasy-only-park.png) · [定位与穿戴角色](screenshots/fantasy-only-position.png)。',
  '下面的历史安装包与三种模式记录保留其当时版本；当前版本已固定幻想风格。',
  body,
  '## 地图视觉与交互设计补充',
  '本机地点相册已接入地图，搜索、独立评分、探索迷雾和完整人物档案等入口仍在规划中。',
  table(['设计项', '要求或工作方案'], [
    ['美术', map.art], ['真实地理', map.geometry], ['界面方向', map.ui],
    ['缩放密度', map.zoom], ['探索状态', map.exploration], ['定位和共享', map.gps],
    ['风格选择', map.style_control],
  ]),
  '### 完整 POI 幻想映射',
  table(['真实地点类别', '幻想表现'], Object.entries(map.poi_mapping)),
  '图标是现实地点的风格化表达，不改变真实名称、坐标、到访记录或领取资格；大区域装饰随缩放调整。地形分类用于视觉，不直接等同于地域奖励资格。',
  '## 套装分件明细',
  '以下八套、48件、稀有度分配与效果名称均为设计草案。正式发布数量仍由 D3 决定；一套技术验证不代表只发布一套，也不代表八套已经制作完成。',
  ...cosmetics.sets.flatMap(set => [
    `### ${set.name}`,
    `来源方向：${set.source}。稀有度草案：${set.rarity}。完整穿戴效果方向：${set.effect}。`,
    table(['部位', '部件草案'], slots.map((slot, index) => [slot, set.pieces[index]])),
  ]),
  '### 正式资产规划与当前原型',
  table(['项目', '设计规划', '当前技术原型'], [
    ['基础角色', `${cosmetics.planned_assets.base_characters}个人物模板`, `${prototype.base_characters}个共享锚点基底`],
    ['套装部件', `${cosmetics.planned_assets.individual_pieces}件，八套草案`, `${prototype.forest_pieces}件森林套装`],
    ['完整效果', `${cosmetics.planned_assets.set_effect_definitions}种效果定义`, `${prototype.set_poses}种森林套装姿势和${prototype.effect_layers}层光圈`],
    ['混搭验证', '不同主题同槽兼容', `${prototype.mixing_samples.length}件样例：旅行帽、咖啡杯`],
    ['运行资源', '保留分件源与 PNG 运行资源', `${prototype.runtime_layers}张独立透明运行层，${prototype.width}×${prototype.height}`],
  ]),
  `资产规划共${cosmetics.planned_assets.total_design_items}个设计项，实际文件数量随渲染与适配变化。${cosmetics.rendering_plan}。`,
  `运行时按 ${prototype.layer_order.join(' → ')} 的顺序绘制，脚底锚点为 (${prototype.feet_anchor.join(', ')})。日常穿戴按部位叠加，穿齐森林六件后只显示光圈和所选旅人的专属姿势。美术检查用的合成图不参与运行。`,
  '### 尚未确认的装扮扩展',
  list(cosmetics.unconfirmed_extensions),
  '## 自动旅行完整备选提案',
  `状态：${travel.status}。D2 未选定前，不纳入已承诺 V1。`,
  `备选循环：${travel.loop.join(' → ')}。`,
  `双人扩展提案：${travel.duo_features.join('、')}。`,
  `技术方向：${travel.technical_idea}。`,
  `关键未决项：${travel.unresolved}。虚拟到访不能自动等同于真人位置到访。`,
  '## 数据对象与状态边界',
  '以下是工作模型边界，并非全部已实现的数据表。个人收藏与穿戴已接入开发代码，双人关系仍在规划中。',
  table(['对象', '保存边界'], [
    ['个人账户', '个人角色、库存、当前穿戴、领取记录和评分各自归属本人；共享需授权'],
    ['双人关系', '邀请码绑定；共享范围、解绑与历史资料处理继续细化'],
    ['地点 Place 与到访 Visit', '同一地点可多次到访；照片、评分和留言关联具体到访'],
    ['装扮定义', '主题、部位、稀有度、素材与完整效果规则；不因预览而成为个人拥有'],
    ['个人拥有记录', '单件拥有及首次获得来源；重复事件回执与重复部件补偿分别处理'],
    ['当前穿戴', '六槽独立选择；只能正式穿戴已拥有部件；完整效果由当前组合计算'],
    ['地图事件', '稳定事件 ID、真实位置、活动时间、地理类别与服务端掉落池'],
    ['个人领取回执', '按个人与事件唯一结算；领取与入库原子完成，重试返回原回执'],
    ['探索网格', 'H3 工作方案；个人探索与共享视图分开，迷雾关闭不删除探索状态'],
  ]),
  '## M3 当前实现与接入状态',
  foundation ? foundation.summary : 'M3 尚未完成。纯状态模型与数据库草案不等于 App 已具备完整收集流程。',
  foundation ? table(['检查或模块', '实际状态'], [
    ['纯状态模型', `${foundation.checks.state_model_tests}项测试通过；位置、幂等领取、库存、穿戴和严格存档验证`],
    ['移动端检查', `TypeScript ${foundation.checks.typescript}，共 ${foundation.checks.mobile_total_tests} 项测试通过，包含上述纯状态模型测试`],
    ['本地数据库检查', `${foundation.checks.database_smoke_tests}项 PGlite 检查通过；采用本地模拟 Auth`],
    ['本机 PostgreSQL 并发检查', `${pilot.concurrent_tests + budget.concurrent_tests} 项通过，版本 ${pilot.postgres_version}，模拟身份，使用独立数据库连接`],
    ['本机 Supabase Auth 联测', `${budget.integration_tests} 项通过，使用 Auth ${budget.auth_version} 和移动端登录库`],
    ['当前 App', foundation.app_integration],
    ['独立练习版', foundation.practice_integration],
    ['云端', foundation.cloud_integration],
  ]) : '',
  foundation ? list(foundation.remaining_work) : '',
  '### 匿名注册总量限制的本地验证',
  budget.scope,
  budget.behavior,
  budget.verification,
  budget.limits,
  `[本地迁移](../${budget.migration}) · [权限与用量检查](../${budget.review}) · [登录联测](../${budget.test}) · [复测说明](../supabase/README.md#local-auth-integration)`,
  '### 小范围宝箱测试的本地验证',
  pilot.scope,
  pilot.access,
  pilot.client_expiry,
  pilot.validation,
  pilot.concurrency,
  pilot.limits,
  `[本地迁移](../${pilot.migration}) · [配置只读检查](../supabase/checks/pilot-events.sql) · [并发测试](../supabase/tests/concurrent.postgres.mjs) · [复测说明](../supabase/README.md#local-multi-session-checks)`,
  '### 领取开发配置与正式规则',
  '客户端和开发数据库使用60米距离、报告精度大于0且不超过50米、位置不超过30秒作为领取开发验证值。搜索范围暂定1公里。以上数值尚未确认为正式规则。粗略位置可浏览地图，但不必然满足领取条件。',
  '标准版拒绝用带模拟标记的位置搜索和领取。独立练习版允许模拟位置，仅用于本机测试。没有模拟标记也不能证明真人到场。正式事件刷新、范围、概率、保底和重复补偿仍待设计。',
  '## 设计与实现变更记录',
  table(['日期', '变更', '状态或影响'], (context.change_log ?? []).map(entry => [entry.date, entry.change, entry.impact])),
  '## 文档维护与 GitHub 同步',
  '用户要求每次完成设计、功能或文档修改后更新完整 PRD，并同步 GitHub。更新时保留已确认、草案、待定、延期和已验证状态的区别；不能把测试通过写成未发生的云端部署或真机验收。',
  '维护源为 `docs/requirements-v1.json` 的统一需求快照与 `docs/duoquest-context.json` 的详细设计、进度和变更记录。运行 `node scripts/sync-prd.mjs` 生成本文件，再运行 `node scripts/sync-prd.mjs --check` 验证一致性。',
  `需求页面：[${requirements.page.title}](${requirements.page.url})。版本化仓库：[IsMondayTMR/duoquest](https://github.com/IsMondayTMR/duoquest)。完成适当检查后提交并推送；失败必须说明，不能声称已经同步。`,
];

const result = sections.filter(Boolean).join('\n\n') + '\n';
const output = path.join(root, 'docs/PRD.md');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== result) {
    console.error('docs/PRD.md is stale. Run node scripts/sync-prd.mjs.');
    process.exitCode = 1;
  } else console.log(`PRD is current: baseline ${requirements.version}, ${cosmetics.sets.length} set drafts, ${cosmetics.sets.reduce((count, set) => count + set.pieces.length, 0)} named pieces.`);
} else {
  fs.writeFileSync(output, result);
  console.log(`Updated docs/PRD.md (${Buffer.byteLength(result)} bytes).`);
}
