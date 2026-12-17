# 风铃沙海 · LES DUNES D'EDENA

> A pure-static, zero-dependency 3D French *Bande Dessinée* (Moebius × *Sable* × *Zelda: Breath of the Wild*) open-desert exploration game built with Three.js r172 (WebGL2), Rapier3D WASM physics, Blender 4.3.2 sculpted assets, and original seamless dual-track acoustic BGM.

**[▶ 在线直接试玩 · Play Live on GitHub Pages](https://johnxiong123.github.io/moebius-sands/)**

![Cover Screen](docs/screenshots/cover_screen.png)

---

## 视觉与玩法亮点 · Highlights

- **洁净清线法漫渲染器（WebGL2 MSAA + 3-Cascade CSM）**
  - 自定义 `MoebiusComposer`：2×/4× MSAA HalfFloat 主渲染 + 八面体法线/表面 ID G-Buffer + 0.15 mm 针管笔极细清线 + 柔和 SSAO + 3 级级联阴影（`2048 / 1024 / 1024`）+ 实时绿洲水面倒影与多层同心毛细水波纹。
  - 支持 **晨曦 / 晴昼 / 暮色 / 星夜** 四套全场景光影色板实时切换，并内置法漫装帧 **拍照模式（`P`）** 导出 PNG。
- **Blender 4.3.2 离线精雕资产 + 25 张 1024px 无缝 PBR 贴图**
  - 33 骨骼蒙皮主角旅人（`hero_traveler.glb`）、可展翼悬浮风帆艇（`simoon_skiff.glb`）、绿洲石桥（`oasis_bridge.glb`）、分层叶簇伞树（`umbrella_tree_{a,b,lod1}.glb`）以及 3 套精雕场景 NPC（提灯摆渡人、绿洲写生旅人、圣殿守钟长老）。
- **全域 Rapier3D 物理 + 驾艇/徒步双态无缝切换**
  - `768×768` 全域地形高度场 + 实景石桥/木栈桥/18.96 m 沙漠高架石廊桥面与引道碰撞 + 30 个可撞飞/浮水的动态刚体道具（陶罐、滚石、浮灯）。
  - 随时按 **`F`** 下艇徒步漫游（33 骨骼步态、42,000 株 GPU 实例化草海实时脚边分草），走远后按 **`G`** 自动唤回风帆艇，靠近 NPC 按 **`E`** 展开中法双语诗意对话。
- **原创无缝双轨原声配乐 + 物理声学音效**
  - [tools/compose_bgm.py](tools/compose_bgm.py) 离线合成两首无缝循环 MP3 配乐（[翡翠绿洲](assets/audio/bgm_oasis.mp3) 竖琴与风笛 / [无垠沙海](assets/audio/bgm_dunes.mp3) 大提琴与风铃），随绿洲距离平滑交叉淡入淡出，搭配石/木/陶罐撞击声、层次水花与 5 种地表脚步声。
- **纯静态零构建运行**
  - 零 `node_modules`、零打包步骤，内置 Three.js r172 与单文件 Rapier3D WASM，任意静态 HTTP 服务或 GitHub Pages 均可离线/在线即开即玩。

| 绿洲水波与码头摆渡人 | 石桥与徒步探索 | 登顶 18.96 m 日晷高架桥 |
| :---: | :---: | :---: |
| ![Ferryman Dialogue](docs/screenshots/onfoot_ferryman_dialogue.png) | ![Oasis Bridge](docs/screenshots/oasis_bridge_ramp.png) | ![Sundial Aqueduct](docs/screenshots/driving_on_sundial_bridge.png) |

---

## 操作说明 · Controls

| 按键 / Key | 作用 / Action |
| :--- | :--- |
| `W` `A` `S` `D` / 方向键 | 驾艇滑行 / 徒步移动 |
| 鼠标拖动 / Mouse Drag | 环绕镜头视角 |
| `Shift` | 风帆艇加速 / 徒步奔跑 |
| `Space` | 跳跃 / 空中按住展开滑翔翼（可借风场与断桥气流拉升） |
| `F` | 下艇徒步 / 靠近风帆艇重新登艇 |
| `G` | 徒步时远程自动召回风帆艇 |
| `E` | 靠近 NPC 展开/翻页诗意对话；平时敲响风铃共鸣波唤醒风铃塔 |
| `1` – `4` | 实时切换 晨曦 / 晴昼 / 暮色 / 星夜 光影色板 |
| `P` | 开关法漫拍照模式（支持自由构图、调墨线/排线与导出 PNG） |

---

## 本地运行 · Run Locally

```bash
git clone https://github.com/johnxiong123/moebius-sands.git
cd moebius-sands
python3 -m http.server 8188
```

然后在浏览器打开 `http://127.0.0.1:8188/`（建议使用支持 WebGL2 的 Chrome / Edge / Safari 桌面端浏览器）。

---

## 目录结构 · Project Structure

```text
moebius-sands/
├── index.html               # 法漫精装封面、顶部星盘罗盘、对话框与 ES importmap
├── styles.css               # 法漫出版级排版、书签与 HUD 样式
├── src/
│   ├── main.js              # 主循环、输入路由、镜头、拍照与音频/UI 联动
│   ├── shaders.js           # MoebiusComposer、3 级 CSM、PBR 清线与水波着色器
│   ├── terrain.js           # 420×420 非对称新月沙丘、风纹与沙幔
│   ├── physics.js           # Rapier3D 全域物理、桥面/引道碰撞、徒步胶囊与唤艇
│   ├── player.js            # 33 骨骼主角动画、风帆艇动力学与双态切换
│   ├── world.js             # 七大奇观、五座风铃塔、风场与世界组装
│   ├── architecture.js      # 日晷高架桥、中央圣所、巨兽遗骨、云门高坛
│   ├── oasis_props.js       # 绿洲石桥引道、木栈桥、层状岩块与动态陶罐/浮灯
│   ├── desert_rocks.js      # 风蚀岩柱、天然石拱、碎石与灌木群落
│   ├── grass.js             # 42,000 株 GPU 实例化草海与 1,400 朵野花
│   ├── foliage.js           # 伞树细节、树冠光束、落叶与水面光斑
│   ├── npcs.js              # 7 位场景 NPC 异步替换、朝向交互与双语诗意对话
│   ├── vfx.js               # 沙雾、水花同心毛细波纹、云朵、飞鸟与星光
│   ├── audio.js             # 双轨 BGM 交叉混音与 WebAudio 物理声学音效引擎
│   ├── assets.js            # GLB + 25 张 1024px PBR 贴图加载与材质绑定
│   ├── cover_art.js         # 顶部罗盘、对话卡片与浮动按键提示控制器
│   └── palettes.js          # 晨曦 / 晴昼 / 暮色 / 星夜四套法漫色板
├── assets/
│   ├── models/              # 9 个 Blender 4.3.2 烘焙 .glb 精模
│   ├── textures/            # 25 张 1024×1024 无缝 PBR PNG 贴图
│   └── audio/               # 原创双轨无缝循环 BGM（bgm_oasis.mp3 / bgm_dunes.mp3）
├── tools/                   # Blender 建模脚本（*.py）与离线 BGM 合成脚本
└── vendor/                  # 本地打包的 Three.js r172 与 Rapier3D WASM
```
