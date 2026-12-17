# Your first session with Open Skydive

[简体中文](getting-started.zh-CN.md) · [Download the app](../README.md#download) · [Run from source](../README.md#build)

## 1. Edit a poster offline

**No account, key, speech pack or desktop permissions needed.** Launch 0.5.0 and choose **Open practice canvas**. The [standalone HTML](open-skydive.html?raw=true) supports in-page exercises only.

Open **♫ Moon Beat → Poster**, paste this command and press Enter.

```text
Make the poster butter yellow, move the date to August 24, and put the sticker on the record
```

Check the yellow background, **08.24** and the sticker. **Export** saves an editable `.excalidraw` file. Click **×** to return. This exercise uses local rules. [Watch the first-run recording](media/first-run-en.mp4?raw=true)

## 2. Find a departure time without an API key

1. Download the [sample field guide](field-guide.html?raw=true). Open it in a browser on your primary display.
2. In the desktop app, choose **Control desktop → Select area** and drag around the page. Choose **Local commands**, turn off **Guide only** and click **Enable desktop**.
3. Click the page to focus it. Enter `find then type "Sunset Ridge"` in the floating bar. Press Enter.
4. Check the target window. **Approve** the Find shortcut and text separately. Look for “Sunset Ridge” highlighted beside **17:40**.

**The selection limits screenshots and pointer targets. Keystrokes go to the focused window.** Choose **Cancel** for a wrong target. Move the mouse to pause, then click **Resume**. Press **Esc twice within one second** to exit. One **Esc** stops the task and mutes the mic. Completed actions stay in effect.

## 3. Let a model see your screen

In 0.5.0, click **Home** on the canvas. Start with **Single** to let one vision model plan the next step.

**Dual** also sends workspace screenshots and speech transcripts to Valen 4B by default. It checks intent, targets, risk and visible results. A disagreement blocks the click. Desktop clicks still require your approval. Extra requests can add latency and cost.

For Jev, set `SKYDIVE_DUAL_DECIDER=jev` and your own `TYPESAFE_API_KEY` in the launch environment. Restart and check that the displayed recipient is `https://api.typesafe.ai`. Installers contain neither an API key nor the internal decision proxy adapter. See [decision providers](performance.md#decision-providers) for custom models. The text planner has its own `SKYDIVE_GOAL_DECIDER` setting.

During a task, say “Revise: keep the title but use the evening slot.” A recognized revision invalidates pending approvals and starts a new plan from the current screen. To use the original planner for the second click check, set `SKYDIVE_DUAL_DECIDER=planner` in `.env` and restart.

**Upgrading from 0.4.0?** Speech recognition now runs locally. Install the speech pack to use the microphone. Direct audio connections to Gemini Live and OpenAI Realtime have been removed. If you saved a Gemini connection, choose a supported provider in **More settings → Model connection** and test the new connection.

**Choose what to share**

- **Selected area** — Start with **More settings → Model connection**. Choose a provider, enter your key and click **Test connection → Use connection**. Choose **Select area**, check the selection and click **Allow screenshots & control**.
- **Entire primary display** — Enter your **DeepSeek API key** on the launch screen. Verify the provider and click **Allow screenshots and desktop control**.

With the field guide visible, try `Circle the start time`. Review each proposed click before approving.

<img src="media/launch-en.png" width="560" alt="Current launch screen with Single, Dual, speech download and practice canvas">

**Privacy** — The connection test sends a fixed text. Vision tasks share screenshots, commands, partial transcripts and recent actions with your provider. Enabling early location sends DeepSeek a screenshot when the mic opens. API fees may apply. Keys last until you quit by default. Applying a new connection replaces any saved one.

<details>
<summary>Optional goal checks for DeepSeek Flash text mode</summary>

When goal checks are enabled, the app can verify favorite, unfavorite and reset actions locally on the practice canvas. For other tasks the verifier evaluates the goal against current OCR text or canvas state while the planner prepares the next step. The planner continues on timeout or insufficient evidence. Checks are off by default. Enabling them uses Valen unless you configure `SKYDIVE_GOAL_DECIDER=jev` and `TYPESAFE_API_KEY`. In the original window, start a correction with `Revise:` while a task is active or paused.

</details>

## 4. Optional English and Mandarin speech

Choose **Set up speech → Download speech pack** on the canvas or **Download · 134 MB** on the launch screen. Click the mic, allow access and speak. Click the waveform to stop. Audio stays local. Scrolling can start as you finish saying “Scroll down, then circle the start time.”

<a id="demos"></a>

## 5. Repeat the voice demos

[View the timestamped commands and action counts](examples/voice-commands.md). For the first two recordings, use the [current source](../README.md#build), English menus and Tesseract with English data. Select the app as in section 2. Under **Speech and action options**, enable **Find labels with local OCR** and turn off **Guide only**. Drag the bar to the bottom right and start the microphone. Check each target before approval and let each command finish.

**[Edit a PPTX](media/impress-voice.mp4?raw=true)**　Open a copy of the [original deck](examples/Studio.pptx?raw=true) in LibreOffice Impress. Focus the first slide.

1. Say `Press tab, then press enter, then select all`. With the title selected, say `Type chasing light, then page down`.
2. Use **Slide → Move → Slide Down** to put the hiker after the lake. Check the highlighted item as menu order varies by version.
3. Edit the remaining titles, save and start the slide show from the beginning. Say `Page down` to advance. Compare with the [saved presentation](examples/Chasing-light.pptx?raw=true).

**[Export a JupyterLab report](media/jupyter-voice.mp4?raw=true)**　Download [Study.ipynb](examples/Study.ipynb?raw=true) into an empty directory. Use pandas and Matplotlib. The recording uses `Stocks.csv` from Matplotlib 3.10.1.

1. The download includes the helpers in the first code cell. Expand and review it, then run it if you trust the code. Click the left margin of cell `# 01`.
2. Say `Press up then press enter then select all`, followed by `Type market review, then click run, then press down, then press enter`.
3. Say `Click Run, then click Run Selected Cell` to load the data. In the empty cell, say `Press enter, then type prices, then click run, then press down, then press enter`. Check that the variable is lowercase `prices`.
4. Run the remaining cells one at a time. Look for two charts and **Saved**. Open `Report.html` and compare it with the [recorded export](examples/Report.html?raw=true).

**[Calculate averages in LibreOffice Calc](media/calc-averages.mp4?raw=true)**　Choose DeepSeek in Single mode. Open the [workbook](examples/browser-timings.xlsx?raw=true) and select **B12**. The recording uses three Mandarin requests. In English, try `Calculate the average time for Single in the selected cell`, `Press Right once and finish the task`, then `Calculate the average time for Dual in the selected cell`. Check that **C12** is selected before the last request. Look for `=AVERAGE(B6:B11)` and `=AVERAGE(C6:C11)`. For [these 12 trials](benchmarks/native-browser.json), the averages are **5665.33** and **5650.67** ms.

## Troubleshooting

- **Window won't respond.** macOS requires Accessibility and Screen Recording under Privacy & Security. Use a non-elevated window on Windows. Linux needs X11, libX11 and libXtst. Use the canvas on Wayland.
- **Connection fails.** Check network access, key, quota and model permissions. A successful test only verifies a text response.
- **Wrong target.** Narrow the selection while keeping nearby labels visible.
- **Speech download fails.** Downloads use GitHub directly. If it is slow, [enable mirror selection or install offline](packaging.md#optional-speech-pack).
