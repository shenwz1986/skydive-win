# MOON BEAT

[简体中文](#zh) · [35-second cut with sound](moon-beat.mp4?raw=true) · [Open Skydive](../../README.md)

### One sentence, three edits · 0.4.0 preview

[Watch the uncut 13-second take](one-sentence.mp4?raw=true) · [Editable scene](one-sentence.excalidraw) · [Try it yourself](../getting-started.md)

In **Moon Beat → Poster**, one Mandarin sentence changes the color, date and sticker. The recording harness types the sentence, presses Enter once, then handles export and opening the file in Excalidraw 0.17.6. The app applies all three changes using local rules. No extra clicks or API calls drive the edits. We reopened the exported file and edited its date to check it. The older desktop recording below uses a different workflow.

### In a separate editor with DeepSeek Vision

[Watch the 8.7-second take](vision-date.mp4?raw=true) · [Original](before.excalidraw) · [Result](vision-date.excalidraw) · [Timeline in milliseconds](vision-date.json)

On an isolated X11 desktop we selected a 680 × 315 area covering the lower part of the poster in Excalidraw 0.17.6 and asked in Mandarin to change **06.14** to **08.24** while keeping the layout. A preference explained double-clicking and Escape in this editor. The test harness chose the workspace, submitted the request and approved the proposals. DeepSeek chose the actions and their coordinates. We compared the four elements and verified their positions, sizes, angles, colors and date font. Two earlier full-screen trials aimed above the date. We stopped them before approving Undo. A smaller workspace helped in this example.

In another live trial on the [sample seating page](seats.html), the model received a description of the color legend and a request for three adjacent seats in the center of row three. With automatic approval for ordinary clicks, the page registered exactly C4, C5 and C6. The ticket pane and selection confirmed three seats, ¥1,140 in total. The app reported completion after 4.604 seconds. This was one trial on a simulated page.

### Original three-part desktop recording

The show starts with one melody. Ask for drums and bass, move the show to August 24, then swap two front-row seats for three together. The short cut trims pauses and zooms in on changes. The individual clips keep the original timing.

| Full-speed recording | Try it yourself |
| --- | --- |
| [Build a beat · 20.8 s](music.mp4?raw=true) | Download [RIPPLE16](instrument.html) and open it in a browser. Click **Drums**, **Bass**, then **Rave**. The first click may also start audio. |
| [Edit the poster · 12.8 s](editor.mp4?raw=true) | Open the [original](before.excalidraw) and [edited scene](after.excalidraw) in Excalidraw. Compare the background, the date and the position of the sticker with the [exported poster](poster.png). |
| [Change seats · 23.3 s](seats.mp4?raw=true) | Download the [sample seating plan](seats.html). Select A4 and A5. Clear the selection, then choose C4 through C6. The page cannot place an order. |

### What drove the desktop

We recorded [Open Skydive 6bc1da7](https://github.com/Valen-Team/open-skydive/commit/6bc1da741c70a5cb0e015bcdea4fea9db91d6f73) on isolated Linux X11 desktops. The two HTML samples run offline. For the music and seating clips, a script played synthetic Mandarin through a virtual microphone. The app transcribed it locally and sent screenshots and instructions to DeepSeek Flash to choose where to click. We checked actual page events. Earlier takes included repeated clicks and a false report of success.

For the poster, a script submitted local commands and approved four actions in the app. Open Skydive interacted with Excalidraw 0.17.6 in Chromium. We enabled automatic approval for ordinary clicks in the isolated demos. Captions follow the intended words, including where speech recognition returned a homophone. We rendered the music from the instrument's recorded switch events and mixed sound effects into the clips.

<a id="zh"></a>

## 夜航音乐现场

[35 秒有声合辑](moon-beat.mp4?raw=true) · [返回中文首页](../../README.zh-CN.md)

### 一句话改三处 · 0.4.0 预览版

[13 秒原速实录](one-sentence.mp4?raw=true) · [可编辑的导出文件](one-sentence.excalidraw) · [跟着做一遍](../getting-started.zh-CN.md)

在「夜航现场 → 海报」里，一句中文同时改底色、改日期、移动贴纸。录制脚本输入这句话并按一次回车，随后操作导出和载入 Excalidraw 0.17.6。三项改动由应用在本地解析完成，中间没有脚本点击或 API 请求。我们还打开导出文件，实际改了一次日期。下面旧版桌面实录使用了另一种操作方式。

### 用 DeepSeek 视觉操作外部编辑器

[8.7 秒原速实录](vision-date.mp4?raw=true) · [原稿](before.excalidraw) · [改后文件](vision-date.excalidraw) · [毫秒级操作记录](vision-date.json)

隔离的 X11 桌面上，脚本框选了 Excalidraw 0.17.6 海报下方 680 × 315 的工作区，输入「把海报的演出日期从 06.14 改到 08.24，保留排版。」偏好设置说明了双击改字和 Esc 退出编辑。DeepSeek 负责决定动作和坐标，测试脚本负责提交指令和确认提议。我们检查了四个元素的位置、尺寸、角度、颜色和日期字体，只有日期文本改变。之前两次全屏测试都点到了日期上方，脚本在确认撤销前停止。缩小工作区改善了这次定位。

另一次在[模拟选座网页](seats.html)上的实测给了模型颜色图例说明，要求第三排中间三个连座。开启普通单击免确认后，页面只收到 C4、C5、C6 三次点击，票根和选中状态都显示三张票，合计 ¥1,140。应用在 4.604 秒后报告完成。这是单次结果，没有产生订单。

### 最初的三段桌面实录

先给旋律加上架子鼓和贝斯，再把海报上的演出日期改到 8 月 24 日。临时多来一位朋友，前排的两个座位也得换了。合辑压缩了等待时间，加入了局部特写。下面三段保留了原速。

| 原速实录 | 自己试试 |
| --- | --- |
| [语音编曲 · 20.8 秒](music.mp4?raw=true) | 下载 [RIPPLE16](instrument.html)，用浏览器打开，依次点 **Drums**、**Bass** 和 **Rave**。有些浏览器要点一下才会出声。 |
| [海报改稿 · 12.8 秒](editor.mp4?raw=true) | 用 Excalidraw 打开[原稿](before.excalidraw)和[改稿](after.excalidraw)，对照[导出的海报](poster.png)看看底色、日期和贴纸的位置。 |
| [临时换座 · 23.3 秒](seats.mp4?raw=true) | 下载[模拟选座页](seats.html)，先选 A4 和 A5，点「清空已选」，再选 C4、C5、C6。演示页面无法下单。 |

### 录制说明

三段都使用 [Open Skydive 6bc1da7](https://github.com/Valen-Team/open-skydive/commit/6bc1da741c70a5cb0e015bcdea4fea9db91d6f73)，在隔离的 Linux X11 桌面录制。两个示例网页可以离线打开。录制编曲和选座时，脚本通过虚拟麦克风播放合成中文口令，应用在本地转写，再把截图和指令发给 DeepSeek Flash 判断点击位置。试录时出现过重复点击和误报完成，成片已核对页面的实际点击记录。

海报片段使用 Chromium 中的 Excalidraw 0.17.6。脚本提交本地指令并在应用里确认四次操作。隔离演示环境开启了普通单击免确认。字幕按原口令书写，语音转写中有个别同音字。音乐根据乐器的实际开关记录重新渲染，后期加入了音效。
