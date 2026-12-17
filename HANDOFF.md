# 项目交接文档：《风铃沙海 · LES DUNES D'EDENA》（3D 莫比乌斯治愈系游戏）

> 本交接包面向接手开发的 AI Agent，包含截至暂停节点前已对齐的全部用户需求、已确认技术决策、完整产品与美术设计方案、已落地的代码契约及剩余开发与验收清单。

---

## 1. 背景与已确认的用户决定（硬性约束）

| 维度 | 已确认决定 |
|---|---|
| **核心目标** | 制作一款**3D 莫比乌斯（Moebius / 法国清线漫画）风格**的**治愈系 / 休闲系**游戏，要求**画面精美到极致、整体细节丰富**。 |
| **核心玩法** | **沙海云翼漫游**（《Sable》×《风之旅人》感）：驾驭悬浮风帆滑行与滑翔、探索淡彩奇观遗迹、点亮古风铃塔、追逐飞鸟群，自由切换晨昏与拍照。 |
| **技术管线** | **纯 Three.js 程序化建模 + 定制莫比乌斯着色器**（无 Blender 依赖，轻量极速迭代）。 |
| **工程形态与部署预期** | **纯静态、零 `node_modules`** 结构（内含本地 Three.js r172 核心文件，离线可跑、零构建依赖，可直接云同步或静态部署）。<br>⚠️ **待用户后续确认项**：用户曾询问“是否可以直接存在云上”。当前为纯静态零依赖包，既适合放 iCloud/网盘同步，也可在用户明确授权目标平台后一键发布到 GitHub Pages / Vercel / Cloudflare Pages（**对外发布 / Git 推送前务必先获用户确认**）。 |
| **交互与 UI 风格** | 默认中文界面，克制画廊级排版、极简低干扰 HUD、避免原生丑陋控件、同屏单焦点。 |

---

## 2. 当前已完成资产与代码状态

```text
moebius-sands/
├── HANDOFF.md                    # 本交接文档
├── vendor/
│   ├── three.module.min.js       # Three.js r172 ES Module (339 KB)
│   └── three.core.min.js         # Three.js r172 Core 依赖 (366 KB)
└── src/
    ├── palettes.js               # 4 套莫比乌斯色板与平滑插值（已完成，未在浏览器实测）
    └── shaders.js                # 定制着色器与三通道清线后处理管线（已完成，未在浏览器实测）
```

> ⚠️ **重要状态说明**：`src/palettes.js` 与 `src/shaders.js` 刚编写完成，**尚未经过浏览器 WebGL 实机编译与视觉验证**。接手后在搭完入口即可优先跑通浏览器渲染，检查 GLSL 编译日志并结合实拍截图精修参数。

### 2.1 `src/palettes.js` 已导出接口
- `PALETTES`: 4 套精选色板对象：
  - `morning`（晨曦砂金 · Édena Aube，默认）
  - `noon`（晴昼碧穹 · Arzach Zénith）
  - `dusk`（玫瑰暮色 · Sable Crépuscule）
  - `night`（星穹秘夜 · Nocturne Étoiles）
- `PALETTE_ORDER`: `['morning', 'noon', 'dusk', 'night']`
- `clonePalette(src)` / `lerpPalette(target, from, to, alpha)`: 平滑渐变色板（含太阳方向 `sunDir`、星辰透明度 `starOpacity`、排线强度 `hatchStrength`、雾效浓度 `fogDensity` 及全部 30 个色彩键）。

### 2.2 `src/shaders.js` 已导出接口与接入契约
- `createSharedUniforms(palette)` / `syncSharedUniforms(u, palette, elapsed)`:
  - 全局共享 uniform 对象；每帧调用 `syncSharedUniforms`，另需由主循环更新 `uPulseOrigin` / `uPulseRadius` / `uPulseStrength`（共鸣风铃光环波）、`uPlayerPos`（用于草浪/旗帜被滑行拨开）及 `uAuroraStrength`（随点亮风塔数 `0..1` 增强天际极光）。
- `createMoebiusMaterial(shared, options)`:
  - 三阶水粉感 Cel Shading + 逆光轮廓光 + 世界空间锚定钢笔排线与点刻 + 低频水粉晕染 + 大气透视 + 共鸣波纹。
  - 支持 `USE_INSTANCING`（用于 `InstancedMesh` 草海、飞鸟、遗迹构件）和顶点风动（`windStrength`、`windFreq`，按 `uv.y` 弯曲并响应 `uPlayerPos` 避让）。
  - 可用参数：`lightUniform` / `shadowUniform`（填 `shared` 中的色板键名如 `'uStoneLight'` / `'uTerracottaLight'` / `'uFoliageLight'`，切换晨昏自动联动）、`tint`、`shadowTint`、`rimStrength`、`hatchMult`、`emissive`、`emissiveColor`、`windStrength`、`windFreq`、`doubleSided`、`gouacheStrength`。
- `createDuneMaterial(shared)`:
  - 程序化风纹起伏沙丘着色器（三阶淡彩沙丘明暗 + 迎风光泽 + 阴影排线 + 绿洲湿沙/草岸过渡 + 古道浅色尘路）。
  - **几何体契约**：地形 `BufferGeometry` 需附带顶点属性 `aOasis`（`Float32BufferAttribute`, 0..1）和 `aTrail`（`Float32BufferAttribute`, 0..1）。
- `createWaterMaterial(shared)`:
  - 翡翠绿洲水彩浅滩着色器（透明、有机波纹边缘、手绘白色浪线与日照碎光）。需放入 `excludeFromOutlines`。
- `createSkyMaterial(shared)`:
  - `BackSide` 天穹着色器：四段渐变淡彩天空 + 太阳光晕与日轮 + 莫比乌斯标志性带星环巨型荒漠行星 & 伴月 + 手绘星辰与十字星芒 + 唤醒极光绸带。需放入 `excludeFromOutlines`。
- `MoebiusComposer(renderer, shared, width, height)`:
  - 三通道后处理管线：
    - Pass 1：全场景渲染至 `HalfFloatType` `colorRT`（附带 `DepthTexture`）。
    - Pass 2：使用 `createNormalIdOverrideMaterial()` 渲染视空间法线 + 部件 Surface ID 至 `normalIdRT`（支持 `InstancedMesh`）。
    - Pass 3：全屏合成——带轻微针管笔纸面抖动的 Depth/Normal/ID Roberts-Cross 边缘清线（含视角补偿防止沙丘地面误出黑纹）、随距离淡入霞雾的大气墨色、HDR 柔和辉光、前景暗部交叉排线加强、冷压水彩纸纤维纹理、暖调暗角及 `#include <colorspace_fragment>` sRGB 正确输出。
  - **使用契约**：
    - 给需要清晰分离轮廓的建筑/载具部件设置 `mesh.userData.surfaceId = <0..1 浮点数>`。
    - 调用 `composer.render(scene, camera, excludeFromOutlines)` 时，把天空穹顶、水面、粒子、风流绸带等半透明/特效对象传入 `excludeFromOutlines`，避免产生杂乱描边。
    - 拍照模式可直接调节 `composer.postUniforms.uInkWeight.value`、`uHatchBoost.value`、`uPaperGrain.value`。

### 2.3 本地 ES Module 加载方式
在 `index.html` 中使用 `importmap` 指向本地 `vendor/`，无需打包工具：
```html
<script type="importmap">
{
  "imports": {
    "three": "./vendor/three.module.min.js"
  }
}
</script>
```
本地运行用任意静态服务器即可（例如 `python3 -m http.server 8080`）。

---

## 3. 详细设计与待开发模块蓝图

> 以下设计已向用户完整呈现，作为默认开发蓝图；如接手后用户有补充修改意见，以用户最新指示为准。

### 3.1 `src/terrain.js` — 艺术化起伏沙海地形
- 世界半径约 `340` 单位，外围自然高耸新月沙脊 + 柔风回推边界（类似《风之旅人》，不出现生硬空气墙或地图悬崖）。
- 导出确定性高度/法线/地貌查询函数：`getTerrainHeight(x, z)`、`getTerrainNormal(x, z)`、`getBiomeInfo(x, z)`，并生成高分辨率网格（如 `220 × 220` 分段），烘焙 `aOasis` 与 `aTrail` 属性。
- 预设地貌布局（确保每个视角均有前/中/远景构图与顺滑滑翔路线）：
  - `(0, 0)`：中央环形高台（中央圣所）。
  - `(85, 70)`：柔和下凹盆地（翡翠绿洲浅湖，水面约 `y = 0.2`，湖底平滑下探至 `-2.4`）。
  - `(-95, -65)`：宽阔峡谷通道（巨兽遗骨拱肋长廊，可直接滑翔穿行）。
  - `(105, -80)`：高地砂岩峡谷（浮空日晷高架石拱桥）。
  - `(-105, 85)`：阶梯台地与高空起跳沙坡（云门高坛）。
  - 其余区域：风蚀新月沙丘 S 型曲线与宽缓滑行谷道。

### 3.2 `src/world.js` — 七大莫比乌斯奇观与活态微细节
坚决杜绝“基础方块积木感”，综合运用 `LatheGeometry`、`ExtrudeGeometry`、`TubeGeometry`、`CatmullRomCurve3` 与分层基座/柱头/凹槽/悬铃/飘旗构建丰富剪影：
1. **中央圣所 · 螺旋风铃大圣塔 `(0, 0)`**：三层环形阶梯广场、径向石阶、8 道拱门柱廊、32m 双螺旋圣塔、悬空黄铜共鸣环、摇曳风铃管、迎风朱红丝带、顶端共鸣主晶。
2. **巨兽遗骨 / 沉没星舰拱肋 `(-95, -65)`**：9 道沿弧线排布的巨型渐缩弧形石肋长廊（约 110m 长），饰以雕刻箍环、挂布风幡与中殿石火盆，适合滑翔穿越。
3. **浮空日晷回廊 `(105, -80)`**：7 孔残缺高架石拱桥 + 散落半埋残柱 + 中央断拱间缓缓自转的巨型黄铜翡翠星盘与环绕小石月。
4. **翡翠绿洲与伞状巨树 `(85, 70)`**：水彩浅滩碧湖、阶梯石岸、弧形石拱小桥、灯笼小码头与泊岸小风舟、发光莲灯、14 棵莫比乌斯风格伞冠奇树（弯折沟槽树干 + 多层扇贝伞盖 + 垂坠光须）与螺旋多肉。
5. **5 座古风铃共鸣塔（核心探索循环）**：
   - `晨风观台`（出生视野前方，自然引导首次探索）
   - `巨肋鸣廊`（巨兽遗骨出口制高点）
   - `日晷悬塔`（浮空日晷回廊旁）
   - `翠洲铃亭`（俯瞰翡翠绿洲）
   - `云门高坛`（西南高台起跳点）
   - **互动反馈**：靠近自动提示或按 `E` 敲响共鸣波即可点亮；塔心发光、顶部风标加速旋转、升起可视化**螺旋上升气流风带**（玩家驶入可高飞滑翔）、召唤一群伴飞纸翼飞鸟；5 座全亮触发**大圣塔觉醒**、天际极光全面绽放、巨型**云海巨鳐**降临盘旋。
6. **高密度 GPU Instanced 微细节**：
   - `3500+` 株随风波动且会被滑行拨开的沙丘芦苇/野花（集中于绿洲、遗迹与背风沙谷）。
   - `180+` 块风蚀蘑菇岩与层状砂岩独石。
   - `65+` 组朝圣路标石堆与飘动彩旗杆，沿沙丘自然引导探索视线。
   - `45+` 件陶罐、半埋石拱与石灯笼点缀圣所。
   - `45` 枚发光**星尘（Starlight Motes）**沿优美滑行曲线、拱肋通道、石桥与上升气流排布。
7. **活态天空与生物**：
   - `36` 只振翅滑翔的**纸翼沙海飞鸟**（Boids 群聚行为，绕奇观盘旋，玩家滑翔靠近时结队伴飞）。
   - **云海巨鳐（Sky-Manta）**：多段起伏翼面 + 实时正弦游动着色器 + 拖尾星光绸带，高空缓游，全塔觉醒后降低高度伴游。
   - 层叠手绘感淡彩积云 + 贴地/上升气流可视化半透明风流丝带。

### 3.3 `src/player.js` — 旅人悬浮风帆艇、滑翔物理与尾迹
- **载具与骑手**：流线型陶瓷白/暖金艇身、朱红饰带与黄铜饰件、底部青金悬浮光环、双尾推光环、**离地滑翔时平滑展开的半透明莫比乌斯双翼**、头戴尖顶探索帽/兜帽的披风旅人 + **多段物理摆动朱红长围巾**。
- **操作与手感**：
  - `WASD` / 方向键：轻盈压弯滑行，贴合沙丘法线与柔和弹簧阻尼，转向自然倾侧（Roll Bank）。
  - `Space`：跃起；空中按住展开风翼滑翔（缓慢飘逸下落 + 吃上升气流拉升）。
  - `Shift`：乘风加速（围巾拉直、轻微 FOV 拉宽、翼尖风丝增强）。
  - `E`：释放扩散全场的**共鸣风铃光环**（联动 `uPulseOrigin`/`uPulseRadius`/`uPulseStrength`，唤醒附近风塔、引起鸟群呼应）。
  - 鼠标拖拽旋转视角 + 滚轮缩放，松手后平滑自动回正构图。
- **粒子尾迹**：低空悬浮卷起淡彩沙尘圈，高空滑翔留下细腻翼尖丝带。

### 3.4 `src/audio.js` — 纯 Web Audio 程序化治愈音景
- 零外部音频文件，首次点击“启程漫游”时解锁 `AudioContext`。
- 粉红噪声带通滤波沙风声（频率与音量随滑行速度/飞行高度丝滑变化）。
- 极轻柔呼吸感五度泛音底噪。
- **D 大调九和弦五声音阶风铃/竖琴合成器**（D4/E4/F#4/A4/B4/D5/E5/F#5/A5）：收集星尘奏响清脆泛音、按 `E` 触发空灵风铃和弦、点亮风塔奏响多声部琶音并叠加常驻环境风铃层，全亮触发终章共鸣和弦。支持 `M` 键静音。

### 3.5 `index.html`、`styles.css`、`src/main.js` — 画廊级 UI 与法漫拍照模式
- **开场封面**：全屏实时动态沙海全景作为背景，叠加优雅克制的法漫标题《风铃沙海 · LES DUNES D'EDENA》与“启程漫游”按钮；点击后镜头丝滑俯冲至旅人风帆。
- **极简探索 HUD**：
  - 左上：5 枚手绘风菱形风塔徽标（点亮逐一发光）+ 星尘计数。
  - 右上：4 套色板快捷切换（`晨曦`/`晴昼`/`暮色`/`星夜`，`1`-`4` 键）、静音（`M`）、拍照模式（`P`）、键位提示折叠开关（`H`）。
  - 底部中央：发现地标/点亮风塔时的单行诗意浮现提示（自动淡出、绝不堆叠）。
- **法漫级拍照模式（`P` 键）**：
  - 隐藏 HUD，支持自由镜头环绕/缩放与 4 档构图预设（自由 / 低机位广角 / 旅人特写 / 云端俯瞰）。
  - 实时调节色板、墨线粗细（`uInkWeight`）、排线浓度（`uHatchBoost`）。
  - **法漫乳白裱框开关（`法漫裱框`）**：一键叠加冷压纸边框、双细墨线与法文图版题字（如 `PLANCHE IV · LES DUNES D'EDENA`），**导出 PNG 时用 Canvas 将 3D 画面与法漫裱框直接合成高清成图下载**（记得初始化 `WebGLRenderer` 时开启 `preserveDrawingBuffer: true` 或在截图帧立即读取 `canvas`）。

---

## 4. 接手后的建议执行与视觉验收标准

1. **先打通最小可运行闭环**：完成 `terrain.js` → `world.js` → `player.js` → `audio.js` → `main.js` / `index.html` / `styles.css`。
2. **必须进真实浏览器实机验收与调优（关键！）**：
   - 启动本地静态服务并在 Chromium 中打开，确认控制台 **0 JS 报错、0 WebGL/GLSL Shader 编译警告/报错**。
   - 分别在 **晨曦 / 晴昼 / 暮色 / 星夜** 四套色板下，于多个视角（开场全景、巨兽拱肋穿行、翡翠绿洲与伞树、中央圣所近景、高空滑翔、拍照模式裱框）截图逐帧审视。
   - 重点排查并打磨：
     - 沙丘表面不能出现杂乱黑条/深度自阴影摩尔纹（微调 `shaders.js` 中的 `depthThreshold` 与 `viewGrazing`）。
     - 描边线粗细与柔和度（近景精致清晰，远景巨构淡入霞雾）。
     - 色彩明度与对比度（`#include <colorspace_fragment>` 下是否通透粉彩、不过曝不发灰）。
     - 滑行/起跳/滑翔/上升气流/点亮风塔/收集星尘/拍照导出 PNG 全链路交互验证。
3. **交付时保持目录干净**：不引入 `node_modules` 或构建垃圾文件，保持开箱即用的轻量静态结构。
