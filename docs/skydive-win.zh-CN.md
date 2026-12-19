# skydive-win 使用与开发说明

**skydive-win** 是一个面向 Windows 的 [Open Skydive](https://github.com/Valen-Team/open-skydive) 修改版：当前已融合上游 **v0.6.1**，保留原有的语音/文字控制桌面、练习画布与 MCP 能力，并新增全自动执行、豆包 Seed-Realtime 实时屏幕流、双模式设置、鼠标指向快捷指令、**Windows UIA 控件层/点击吸附**以及棋类/游戏自动化支持。

- 许可证：[Apache-2.0](../LICENSE)（与上游一致）
- 上游项目：<https://github.com/Valen-Team/open-skydive>
- 应用内名称与安装包名仍为 **Open Skydive**，目的是保持上游打包、安装路径与升级兼容；仓库和 npm 包名为 **skydive-win**。

## 1. 新增功能

### 1.1 全自动模式（autoApprove）

控制设置 → 自定义模式 → 勾选「全自动模式（跳过全部确认）」：

- 点击、输入、按键、拖拽全部跳过确认，直接执行；
- 强制单脑、关闭倒计时；
- 放宽重复动作和“画面未变化”的拦截；跳过上游每 20 轮/60 步的检查点暂停，轮次上限提升到 500、步数上限提升到 5000；
- 仍保留：目标窗口焦点检查、仅标注模式限制、鼠标移动接管、Esc 连按两次退出。

> 风险提示：全自动模式会直接操作真实桌面，可能误点、误删、误输入。建议只在受控环境或自己明确要操作的窗口中使用。

### 1.2 豆包 Seed-Realtime 实时屏幕流

- 接口：`wss://openspeech.bytedance.com/api/v3/realtime`（豆包语音控制台 API Key，请求头 `X-Api-Key`）
- 模型：`1.3.0.0`
- 屏幕帧：JPEG，≤2 FPS；自动限制在 1280×720（竖屏 720×1280）、单帧 ≤90 KB；提示音发送期间和网络积压时跳过发帧
- 触发：每轮发送约 1.07 秒的“继续”提示音（`desktop/realtime-continue.pcm`），文本 JSON 一完成就立即解析并 `response.cancel`，不再等待语音输出尾
- 动作：文本 JSON，支持 `click` / `click2` / `drag` / `scroll` / `type` / `key` / `wait` / `done`
  - `click2` 一次给出起点和落点，系统依次点击并等待 `wait` 毫秒，适合“先选棋子再点落点”的棋类、菜单操作
- 保活：空闲时发送 `input_audio_mute.commit`，发提示音前 `unmute.commit`，避免服务端因长时间无音频输入断开
- 实时模式不需要配置普通视觉模型；只需要在根目录 `.env` 中提供 `SKYDIVE_REALTIME_API_KEY`

**典型耗时（Windows 10、1920×1080、125% 缩放，实测）：**

| 阶段 | 耗时 |
|---|---|
| 提示音发送 | ≈1.07 秒 |
| 单轮模型决策（`turn.start` → 拿到 JSON，含提示音） | ≈2–4 秒（快时约 2 秒） |
| 完整落子（两次点击 + 1.3 秒等待 + 下一轮提示音） | ≈4–6 秒 |

实测中国象棋：把棋盘框选为 346×382 工作区，并在“补充说明”中给出棋盘网格标定后，60 秒内完成 **6 个合法红方回合**（`1.兵九进一 炮8平5 … 6.车一进一 卒3进1`），实时会话全程未断开。

### 1.3 双模式设置

控制设置最上方只有「使用模式」：

- **实时模式（豆包实时屏幕流 · 全自动）**：一键启用桌面控制、实时屏幕流、全自动、单脑、快速；隐藏模型连接、输入方式、执行模式、逐句执行等详细项；保留操作区域/框选工作区、离线语音状态和可选的“补充说明”。
- **自定义模式**：显示原有全部选项，供手动配置普通视觉模型、语音分步执行、全自动模式等。

### 1.4 棋类 / 游戏支持

- 任务目标包含“象棋/棋/chess”等关键词时，指令会自动追加棋类提示：执红方、用 `click2` 走一步、等对手走完、不要连续走两步等。
- 建议在实时模式下用「框选工作区」只框住棋盘/游戏区域，落点精度会明显提高。
- 实测“能下”，但实时模型棋力有限，不保证赢棋；若要稳定赢棋，建议后续接入本地象棋引擎（视觉只负责识盘和落子）。

### 1.5 上游 v0.6.1 融合

本版本以 Open Skydive **v0.6.1**（2026-12-18 发布）为基线重新合并，完整保留上游的 Windows 改进与新功能，同时保留 skydive-win 的实时/全自动/双模式/棋类能力：

- **Windows 修复**：高分屏物理像素截图、虚拟桌面 SendInput 指针移动/拖拽、UIPI 下安全关闭、输入接管、IME 快捷键等；
- **自动执行**：上游「自动执行常规操作（仅发送与高风险前确认）」与「合并确认连续键盘输入」；本仓库的「全自动模式（跳过全部确认）」作为更强的可选模式保留，开启时会关闭上游这两项；
- **长任务**：检查点暂停/续跑、连续重复与画面未变化的自纠错、更完整的动作与键盘支持；
- **使用体验**：启动欢迎流程/浮窗、新模型连接与测试、`在 Edge 打开 https://…` 网址直达、离线演示重建、一行安装脚本、应用内更新器、MCP 增强；
- **上游 macOS AX（无障碍）**：仅 macOS 生效；Windows 仍以截图/OCR 为主。

### 1.6 鼠标指向快捷指令（融合 OpenSkydive-Windows 思路）

我们下载并研究了独立的 Windows 版 `cyanseek/OpenSkydive-Windows`（v0.8.1，C#/WPF 便携版），把其中最有价值的“鼠标指向”交互移植进了 skydive-win：

- **`点击这里` / `click here`**：点击当前鼠标所在的屏幕位置（按当前工作区换算为 0-1000 坐标）；适合用户已经用手指/鼠标指好的按钮，避免模型从截图猜坐标。
- **`点击它` / `click it`**：点击最近一次标注（`mark`）的位置，可跨任务沿用；清除标注后失效。
- 适用于视觉模式、实时模式与全自动模式；普通视觉模式下仍会弹出点击确认（除非开启全自动/免确认），`点击它` 后鼠标移动到别处也不会改变已记录的目标。
- 实时模式下可直接说/输入“点击这里”“点击它”，不会触发模型规划，延迟更低。

未直接移植的 OpenSkydive-Windows 特性：C#/WPF 便携壳、Windows 原生 OCR、UI Automation 读取最小化窗口/启动 Windows 应用、Excel/PPT 原生图表编辑。其中 UIA 已用于本版本的控件层、点击吸附与 `点击这里` 绑定；其余需要独立 Windows 原生组件，可在后续版本按需接入。

### 1.7 Windows UIA 控件层、点击吸附与 `点击这里` 绑定

Windows 以前只有 macOS AX 有“控件 ID”能力；本版本补上 **Windows UI Automation（UIA）** 这一层。使用系统自带的 Windows PowerShell 5.1（`desktop/uia-helper.ps1`，由 `desktop/uia.mjs` 管理为常驻子进程）读取目标窗口的 UIA 控件树，不需要新 Python/Node 依赖。

- **控件 ID（自定义模式 → 单脑普通视觉）**：勾选“共享可见控件信息（Windows UIA / 辅助功能）”后，会向模型附带当前窗口的可见交互控件列表（名称、角色、状态、几何位置，最多约 60 个、受 4000 字符上限约束）；模型可返回 `{"action":"click","target":"c1"}`，由宿主映射到控件中心。点击前会重新确认同一控件（RuntimeId/名称/矩形/可见性）与目标窗口；控件变化、移动或不在原位置即拒绝，不降级乱点。UIA 与 macOS AX 共用 `uiControls` prompt、`target` 解析、受保护密码框与确认流程；该模式仍为单脑、每次控件点击需确认。
- **坐标吸附（`uiaSnap`，Windows 默认开启）**：普通视觉、双脑、全自动、实时模式中，模型给出 x/y 坐标后、真正点击前，如果落点在 **激活类控件**（Button、SplitButton、Hyperlink、MenuItem、TabItem、CheckBox、RadioButton、ListItem、TreeItem、ComboBox）内或非常靠近（≤10 DIP 且 ≤控件短边 35%），会改点该控件中心；编辑框、滑块、文档、列表容器、自绘界面/棋盘不会被移动。`SKYDIVE_UIA_SNAP=0` 或 configure 传 `uiaSnap:false` 可关闭。UIA 超时/不可用时自动退回原始坐标，不阻塞普通点击。
- **`点击这里` 升级**：Windows 上 UIA 可用时，鼠标下必须是**有名称、可见、可用**的按钮/链接/菜单项等激活控件；记录 RuntimeId、矩形与目标窗口，真正点击前再次查询，若鼠标移开、控件变化、控件移动或目标窗口变化则不发送点击；点击落在控件中心。UIA 未找到控件时拒绝（`SKYDIVE_UIA_POINTER_STRICT=0` 可退回旧的“按原鼠标坐标点击”）；UIA 辅助进程超时/不可用时自动退回旧行为。成功后该任务以“已点击”结束，不会连续重复点击。`SKYDIVE_UIA_DEBUG=1` 可输出 UIA 绑定/快照调试日志。
- **安全/限制**：
  - 自绘界面、游戏、象棋棋盘不会出现在 UIA 树里，因此 UIA 不会帮棋盘“找格子”，也不会误吸附棋盘；象棋仍需靠截图/标定或本地引擎。
  - 首次 UIA 快照可能需要约 0.4–1 秒（PowerShell 启动 + 控件枚举）；之后同一进程通常几十到几百毫秒。只有 `uiaSnap` 的点击 / AX 模式需要时才查询，查询失败不影响视觉点击。
  - 权限/完整性：低完整性进程无法读取更高完整性窗口的 UIA 树（会得到空树而不是报错）；请用正常启动的安装版（不要用带 `--no-sandbox` 的源码调试实例做 UIA 测试）。目标以管理员身份运行时也可能读不到，建议同权限运行。
  - 该层只在 Windows 生效；macOS 仍用原有 AX。实时模式不启用控件 ID（保持 2 FPS 轻量流程），但会使用 `uiaSnap` 吸附坐标。

## 2. 配置

复制 `.env.example` 为 `.env`，按需填写。**不要提交 `.env`，不要把真实 Key 写进代码、README 或截图。**

```dotenv
# 可选：豆包 Seed-Realtime（实时模式必须；与火山方舟 Key 不同）
SKYDIVE_REALTIME_API_KEY=
SKYDIVE_REALTIME_MODEL=1.3.0.0

# 可选：普通视觉模型（自定义模式 / 非实时模式）
DEEPSEEK_API_KEY=
# 或任意 OpenAI 兼容服务：
# BASE_URL=https://ark.cn-beijing.volces.com/api/v3
# AUTH_TOKEN=
# SKYDIVE_MODEL=
```

- 实时模式的 Key 来自**豆包语音控制台**，不是火山方舟 Key；后者直接连实时接口会报 401 `Invalid X-Api-Key`。
- 更多变量说明见 `.env.example`。

## 3. 从源码运行 / 测试

要求：Node.js ≥ 22.12（Windows 上建议 Node 24），Windows 10/11 x64；上游也支持 macOS/Linux，但本仓库的实时模式与全自动模式主要在 Windows 上验证。

```powershell
npm ci
npm start
```

测试：

```powershell
npm test
```

- 全量单元测试：**773 项，770 通过、3 跳过、0 失败**（本机实测；含上游 v0.6.1 测试、实时动作解析测试、指针快捷测试，以及新增的 UIA 吸附/协议/超时测试）
- 桌面练习画布 E2E：`npm run test:desktop`（需要可用的 Electron 环境）
- 实时模式设置页检查由本地开发脚本覆盖（未随仓库发布）

## 4. 实时模式使用步骤

1. 完全退出并重新打开 Open Skydive。
2. 控制设置 → 使用模式选 **「实时模式（豆包实时屏幕流 · 全自动）」**。
3. 需要时点「框选工作区」；棋类任务建议**只框住棋盘本身**。
4. 可选：在「补充说明（可选）」中补充走法或坐标提示（例如棋盘九列/十行坐标标定）。
5. 点「启用实时模式」，在输入框输入任务，例如：  
   `操作当前开启的中国象棋红方，赢下本局`
6. 鼠标移动可接管暂停；Esc 连按两次退出桌面控制。

## 5. 已知限制与安全说明

- 实时模型是对话式音视频模型，需要每轮音频触发；2 FPS + 语音回合只适合**回合制/慢节奏游戏、界面自动化**，不适合 FPS/动作类实时游戏。
- 每轮模型决策约 2–4 秒；完整落子约 4–6 秒；不是“1 秒内连续操作”。
- 实时模型下棋棋力有限，且落点精度依赖画面裁剪与标定；不保证赢棋。
- 实时模式与全自动模式会跳过全部人工确认并直接控制键鼠；请自行评估误操作风险。
- 屏幕画面与语音提示会发送到对应第三方服务（豆包语音 / 所选视觉模型）；隐私与计费自行评估。
- 本仓库不包含任何真实 API Key；`.env` 已被 `.gitignore` 忽略；`.env.example` 仅含占位符。

## 6. 修改文件概览

| 文件 | 作用 |
|---|---|
| `desktop/realtime-video.mjs` | 豆包 Seed-Realtime WebSocket 规划器、动作解析、`click2`、提示音/保活/限流 |
| `desktop/realtime-continue.pcm` | 约 1.07 秒“继续”提示音（16 kHz PCM） |
| `desktop/main.mjs` | 实时规划接入、帧裁剪/压缩、日志、棋类提示、会话清理 |
| `desktop/native-route.mjs` | 全自动模式与实时模式配置（实时模式不依赖普通视觉模型） |
| `desktop/setup.mjs` | 保存连接后保留 `.env` 中的实时 Key/模型 |
| `ui/index.html`、`ui/app.mjs`、`ui/language.mjs` | 双模式设置、实时模式补充说明、全自动选项 |
| `tests/realtime-video.test.mjs`、`tests/native-route.test.mjs` | 实时动作解析、`click2`、实时配置与全自动配置测试 |
| `desktop/realtime-video.mjs` 等 | 实时帧大小限制、音频保活、错误处理与提前解析 |

## 7. 致谢与许可

本项目基于 [Valen-Team/Open Skydive](https://github.com/Valen-Team/open-skydive)，遵循 Apache License 2.0。原始项目与贡献者版权归其各自作者所有；本仓库的修改部分同样以 Apache-2.0 发布。

## 8. 参与贡献

公开仓库允许任何人 **Fork + Pull Request**；直接 push 只限维护者。流程、测试要求与密钥安全规范见 [CONTRIBUTING.zh-CN.md](../CONTRIBUTING.zh-CN.md)；问题与想法可通过 [Issues](https://github.com/shenwz1986/skydive-win/issues) 或 [Discussions](https://github.com/shenwz1986/skydive-win/discussions) 提出。
