# 第一次使用 Open Skydive

[English](getting-started.md) · [下载桌面版](../README.zh-CN.md#download) · [从源码运行](../README.zh-CN.md#build)

## 1. 离线改一张海报

**无需账号、密钥、语音包或桌面权限。** 打开 0.6.1，点 **一键体验**。画布会换配色、把标题改成 Golden Hour，再圈出收藏。想自己操作，可以点 **进入练习画布**。[单文件 HTML](open-skydive.html?raw=true) 仅支持页面内练习。

<img src="media/launch-zh.png" width="560" alt="欢迎页可一键体验、设置语音或连接真实桌面">

打开 **♫ 夜航现场 → 海报**，粘贴这句话并按 Enter。

```text
把海报底色换成奶油黄，日期改到8月24日，把 ALL NIGHT 贴纸贴到唱片上
```

检查底色、**08.24** 和唱片上的贴纸。点 **导出** 保存可编辑的 `.excalidraw` 文件，点 **×** 返回画布。这个练习使用本地规则。[看首次打开和上手实录](media/first-run-zh.mp4?raw=true)

## 2. 不用密钥，在浏览器里查找出发时间

1. 下载[示例徒步手册](field-guide-zh.html?raw=true)，用浏览器打开，放在主屏。
2. 在桌面应用的画布点 **控制电脑 → 框选工作区**，框住网页。选择 **本地指令**，关闭 **只标注，不操作**，点 **开启主屏控制**。
3. 点一下网页，让浏览器获得焦点。在浮动控制条输入 `查找，然后输入“日落山脊”`，按 Enter。
4. 核对目标窗口，分别点 **确认执行** 允许查找快捷键和文字输入。浏览器应高亮“日落山脊”，出发时间是 **17:40**。

**框选限制截图和指针范围，键盘输入仍发往焦点窗口。** 目标不对就点 **取消**。执行时移动鼠标可暂停，核对后点 **继续执行**。一秒内按两次 **Esc** 退出桌面控制。按一次 **Esc** 就会中断任务并关闭麦克风。已发出的操作无法撤回。

桌面控制和本地快捷指令开启时，输入「在 Edge 浏览器打开 https://example.com」会把网址直接交给已安装的浏览器。模型建议的点击和输入仍按确认设置执行。

## 3. 让模型看屏幕

<a id="model-setup"></a>

### 配置视觉模型

在首页点 **连接真实桌面**。如果在练习画布中，先点 **返回首页**。切换服务商会清空刚填的密钥。

- 首次连接默认选中 **OpenAI**，使用 `gpt-6.1-terra`。点 **创建 OpenAI API 密钥**，粘贴[在 OpenAI 平台创建的密钥](https://platform.openai.com/api-keys)，再点 **测试连接**。请确认该项目能访问所选模型。要换模型，打开 **更多设置 → 模型连接**，可以选 `gpt-6-luna`、`gpt-6.2-sol` 或 **手动输入模型 ID**。自定义模型需要支持 Responses API 的图片输入和 JSON 输出。
- 选择 **DeepSeek** 会自动使用 DeepSeek V4.1 Flash（`deepseek-flash`）。粘贴[在 DeepSeek 开放平台创建的密钥](https://platform.deepseek.com/api_keys)，点 **测试连接**。
- 接入第三方服务时，选 **自定义服务**，填入 **服务地址**（例如 `https://api.example.com/v1`）、服务商提供的 **主模型** ID 和 **API 密钥**。按服务商文档选择 **API 协议**。**Responses** 的视觉接口为 `/v1/responses`，**Chat Completions** 的视觉接口为 `/v1/chat/completions`。桌面视觉功能需要模型支持图片输入和 JSON 输出。公网地址必须使用 HTTPS。本机和内网 IP 地址可以使用 HTTP，但密钥和请求内容会以明文传输。
- **Anthropic Claude**、**OpenRouter**、**Ollama** 和 **LM Studio** 都有单独的服务商选项。先在本机启动 Ollama 或 LM Studio，再填入已安装的视觉模型 ID，沿用预填的本机地址。如果本机服务无需鉴权，密钥可以留空。

如果已配置视觉模型，下次启动会直接显示悬浮控制栏。需要时点 **解锁已保存的连接**。核对接收方，可先输入指令，再点授权按钮。启动和解锁都不会自动截屏或录音。点 **返回首页** 可回到欢迎页。

### 测试连接并选择共享范围

1. 点 **测试连接**。OpenAI、DeepSeek 和自定义 **Chat Completions** 服务会收到一张内置图片和固定短文本，可能产生 API 费用。其他连接通过固定短文本测试。
2. 共享整个主屏时，核对服务商和权限，点 **允许截图并开启桌面控制**。只想共享部分画面时，打开 **更多设置**，在 **模型连接** 里配置并点 **应用连接**，然后 **框选工作区**，核对范围后点 **允许截图并控制**。
3. 让屏幕显示上面的徒步手册，试试 `圈出出发时间`。确认点击前请核对目标。

密钥默认只在本次运行有效。系统支持加密存储时可以选择记住密钥。应用新连接会替换已保存的记录。[启动环境变量](../.env.example)

**数据与费用**　使用视觉模型时，服务商会收到截图、指令、转写片段和近期操作。开启提前定位后，打开麦克风就会向 DeepSeek 发送一张主屏截图。在 macOS（辅助功能）或 Windows（UI Automation）单脑视觉模式下，若在当前会话中主动勾选 **共享可见控件信息（UIA / 辅助功能）**，还会向所选模型端点发送工作区内可见控件的名称、角色、状态和归一化几何信息；输入框正文与密码字段保留在本机，每次控件点击均需逐次确认。关闭开关、切换模型/范围/连接或设置 `SKYDIVE_AX_TREE=0` 即停止采集。API 请求可能计费。

### 选择单脑或双脑

建议先选 **单脑**，由一个视觉模型直接规划下一步。可以在连接页展开 **执行选项**，也可以在设置的 **执行模式** 中切换。

**合并确认连续键盘输入** 默认关闭。可在 **语音与操作选项** 中为单脑和双脑的桌面文字任务开启。选择 **允许连续输入** 或 **确认点击并允许输入** 后，当前指令可在同一前台应用中连续输入文字、全选或使用 Tab、方向键等导航键。每次点击、按 Enter 或执行提示复核的动作都会单独提示。切换应用、发出新指令或手动接管会重置授权。

**双脑** 默认还会把工作区截图和语音转写发送给 Valen 4B，用于判断语音意图、核对点击目标、评估风险和检查操作结果。两边定位不一致时会取消点击，桌面点击仍需你确认。额外请求可能增加延迟和费用。

安装版使用 Jev 时，启动前设置环境变量 `SKYDIVE_DUAL_DECIDER=jev` 和自己的 `TYPESAFE_API_KEY`，重启后核对接收方为 `https://api.typesafe.ai`。安装包不含内部代理适配器，也不附带密钥。也可以接入[其他决策模型](performance.md#decision-providers)。这项选择独立于文字规划器的 `SKYDIVE_GOAL_DECIDER`。参见[双脑实测及速度分析](dual-decision.zh-CN.md)。

任务中可以说「改口，标题照旧，改选晚场」。一旦识别为修改，待确认的旧动作就会失效，应用按新要求重新观察界面。若希望由同一规划模型复核点击，在 `.env` 设置 `SKYDIVE_DUAL_DECIDER=planner` 后重启。

**从 0.4.0 升级**　新版在本机识别语音，使用麦克风前请安装语音包。新版已移除 Gemini Live 和 OpenAI Realtime 音频直连。原先保存了 Gemini 连接的用户，请到 **更多设置 → 模型连接** 选择受支持的服务商，重新配置并测试连接。

<details>
<summary>DeepSeek Flash 文本模式的可选核验</summary>

在 **自定义服务** 中选择 **Responses** 时，`deepseek-v4.1-flash` 和带四位数字后缀的 ID 沿用原有的 OCR 文本路径。如果这类模型的部署支持图片输入，可以选 **Chat Completions** 使用视觉功能。

开启「用决策模型核对任务结果」后，应用可在本地检查练习画布上的收藏、取消收藏和重置。其他任务由核验模型根据目标和当前 OCR 文字或画布状态判断，同时规划模型准备下一步。证据不足或超时就由规划模型继续。此选项默认关闭。启用后默认使用 Valen，也可配置 `SKYDIVE_GOAL_DECIDER=jev` 和 `TYPESAFE_API_KEY`。执行中或暂停后，可在原窗口用「改口」修改任务。

</details>

## 4. 可选的中英语音

首页点 **设置语音 → 下载语音包**（约 134 MB），下载后自动校验。点 **开始检测**，允许麦克风访问后说几句话，观察音量条。检测只在本机进行，6 秒后自动停止。若权限被拒绝，在系统设置中允许麦克风访问后重试。

点 **去画布试一试**，再点麦克风说出指令。点波形停止收音。音频在本机识别。只想打字可以跳过语音设置。

<a id="demos"></a>

## 5. 跟着实录用语音操作

[按时间查看两段视频的全部口令和动作数](examples/voice-commands.md)。前两段用[源码版](../README.zh-CN.md#build)、英文菜单和带英文数据的 Tesseract。按第 2 节框选应用，打开 **语音与操作选项 → 本地文字定位**，关闭 **只标注，不操作**。把浮动条拖到右下角，点麦克风。每次说一条，核对目标并确认，等动作完成再继续。

**[编辑 PPTX](media/impress-voice.mp4?raw=true)**　用 LibreOffice Impress 打开[原稿副本](examples/Studio.pptx?raw=true)，让第一页的画布获得焦点。

1. 说 `Press tab, then press enter, then select all`，选中标题后说 `Type chasing light, then page down`。
2. 通过 **Slide → Move → Slide Down** 把徒步照片移到湖景之后。菜单顺序会因版本而异，请核对高亮项。
3. 逐页改标题，保存后从头放映。说 `Page down` 翻页，对照[实录保存的文件](examples/Chasing-light.pptx?raw=true)。

**[在 JupyterLab 导出报告](media/jupyter-voice.mp4?raw=true)**　把 [Study.ipynb](examples/Study.ipynb?raw=true) 下载到空目录。需要 pandas 和 Matplotlib，实录使用 Matplotlib 3.10.1 附带的 `Stocks.csv`。

1. 下载版把辅助函数放在最上面的代码格。展开检查，确认可信后运行。点选 `# 01` 左侧的空白区域。
2. 说 `Press up then press enter then select all`，再说 `Type market review, then click run, then press down, then press enter`。
3. 说 `Click Run, then click Run Selected Cell` 读入数据。在空白单元格中用 `Press enter, then type prices, then click run, then press down, then press enter` 查看原始数据。确认变量名为小写 `prices`。
4. 继续逐格运行，等待两张图和 **Saved** 提示。用浏览器打开生成的 `Report.html`，对照[实录导出的报告](examples/Report.html?raw=true)。

**[LibreOffice Calc 计算平均值](media/calc-averages.mp4?raw=true)**　选择 DeepSeek 单脑模式，打开[练习表格](examples/browser-timings.xlsx?raw=true)，选中 **B12**。依次说「计算单脑的平均耗时并填入当前单元格」「按一下右方向键就结束任务」「计算双脑的平均耗时并填入当前单元格」。第三句之前确认选中 **C12**。两条公式应为 `=AVERAGE(B6:B11)` 和 `=AVERAGE(C6:C11)`，结果分别为 **5665.33** 和 **5650.67** 毫秒。数据来自[12 次实测](benchmarks/native-browser.json)。

## 遇到问题

- **无法控制窗口**　macOS 在“隐私与安全性”中允许辅助功能和录屏。Windows 先使用普通权限窗口。Linux 需要 X11、libX11 和 libXtst，Wayland 可用练习画布。
- **连接失败**　检查网络、密钥、额度和模型权限。如果兼容服务通过了文字测试，但视觉任务失败，检查所选接口是否支持图片输入和 JSON 输出。
- **定位不准**　缩小选区并保留目标周围的文字。
- **语音包下载失败**　默认从 GitHub 直连下载。如果速度慢，可在启动前设置环境变量 `SKYDIVE_GITHUB_MIRRORS=auto`，允许安装时并行测速第三方镜像。也可[指定下载源或离线安装](packaging.md#optional-speech-pack)。
