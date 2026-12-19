# skydive-win

**skydive-win** is a Windows-focused fork of [Open Skydive](https://github.com/Valen-Team/open-skydive) (Apache-2.0), rebased on upstream **v0.6.1** and adding:

- **Full-auto mode** — skips every approval for desktop clicks, typing, keys and drags; forces single-brain, removes the countdown and relaxes repeated-action/unchanged-screen guards. Mouse takeover and double-Esc exit stay enabled.
- **Doubao Seed-Realtime screen streaming** — ≤2 FPS JPEG screen frames to `wss://openspeech.bytedance.com/api/v3/realtime` (model `1.3.0.0`), a ~1.07 s spoken “继续” trigger, JSON actions parsed as soon as text completes, `click2` (click two points in one turn), frame-size/backpressure limits, audio priority and idle keep-alive.
- **Two-mode settings** — *Realtime mode* (one switch: desktop control + full auto + Doubao realtime; does not require a normal vision model) and *Custom mode* (all original options). Realtime mode only needs `SKYDIVE_REALTIME_API_KEY`.
- **Game / chess guidance** — for goals mentioning chess/xiangqi the prompt adds red-side `click2` move hints and an optional “Extra instructions” field for board calibration.
- **Pointer shortcuts (inspired by OpenSkydive-Windows)** — `点击这里` / `click here` clicks at the current mouse position; `点击它` / `click it` follows the most recent mark. Available in vision, realtime and full-auto modes.
- **Windows UIA controls, click snapping and UIA-bound Click here** — a persistent Windows PowerShell helper reads the target window's UI Automation tree: single-brain vision modes can select numbered controls (`target:"c1"`), coordinate clicks snap to the center of activation-only UIA controls, and `点击这里` is verified against the named button under the pointer before dispatch. No new Python/Node dependency.
- **Upstream v0.6.1** — Windows HiDPI/UIPI/SendInput fixes, auto-run for routine steps, checkpointed pause/resume, direct browser navigation, Welcome/startup flow, one-line installers, updater, MCP improvements and more. Our full-auto mode remains as the stronger opt-in and disables upstream auto-run/task-review while active.

We downloaded and studied the standalone Windows app `cyanseek/OpenSkydive-Windows` (v0.8.1, C#/WPF) and ported its pointer-guided interaction (`click here` / `click it`). Its native Windows OCR, UIA minimized-window reading/app launch and Excel/PowerPoint chart editing were evaluated but not ported (they require separate native Windows components).

The in-app brand and installer name remain **Open Skydive** for upstream packaging compatibility; the repository and npm package are named **skydive-win**.

## Quick start

```powershell
npm ci
npm start
```

Copy `.env.example` to `.env` and fill keys locally. **Never commit `.env` or paste real keys into source/README/screenshots.**

```dotenv
SKYDIVE_REALTIME_API_KEY=          # Doubao speech console key (not the Ark key)
SKYDIVE_REALTIME_MODEL=1.3.0.0
# Optional normal vision model:
# DEEPSEEK_API_KEY=
```

Realtime mode steps:

1. Quit and reopen the app.
2. Control settings → Mode → **Realtime mode**.
3. Optionally crop the workspace (for board games, crop only the board).
4. Optionally add board/grid hints in **Extra instructions**.
5. Enable and enter a task, e.g. `操作当前开启的中国象棋红方，赢下本局`.

## Windows UIA controls, click snapping and Click here

Windows previously had no control-ID layer (only macOS AX); this version adds **UI Automation (UIA)** through a persistent Windows PowerShell 5.1 helper (`desktop/uia-helper.ps1`, managed by `desktop/uia.mjs`; no new Python/Node dependency).

- **Control IDs (Custom mode → single-brain normal vision)**: enable “Share visible control metadata (Windows UIA / Accessibility)”. The model receives the visible interactive controls of the active window (name, role, states, geometry; at most ~60 controls and 4000 prompt chars) and may return `{"action":"click","target":"c1"}`. The host resolves the ID to the control center; immediately before dispatch it re-enumerates UIA and requires the same RuntimeId/name/rect, enabled, on-screen and in the same window. Changed/moved/stale controls are rejected without a coordinate fallback. It shares the existing `uiControls` prompt, `target` parsing, protected password fields and review flow with macOS AX; every control click still needs confirmation.
- **Coordinate snapping (`uiaSnap`, on by default on Windows)**: for plain coordinate clicks in vision, dual, full-auto and realtime modes, if the point is on or very near (≤10 DIP and ≤35% of the shorter side) an activation-only control — Button, SplitButton, Hyperlink, MenuItem, TabItem, CheckBox, RadioButton, ListItem, TreeItem, ComboBox — the click moves to that control's center. Edits, sliders, documents, list containers and custom canvases/boards are never moved. Disable with `SKYDIVE_UIA_SNAP=0` or `uiaSnap:false`. A UIA timeout/unavailable falls back to the original coordinates.
- **UIA-bound `点击这里`**: on Windows, when UIA is available the pointer must be on a named, visible, enabled activation control (button/link/menu item…); the host records its RuntimeId, rect and target window, re-queries immediately before clicking, and refuses the click if the pointer left, the control changed/moved, or the window changed. The click lands on the control center. No matching control → refuse (`SKYDIVE_UIA_POINTER_STRICT=0` restores the old raw-pointer fallback); helper timeout/unavailable → old behavior. After one successful pointer click the task ends with “clicked” instead of repeating. `SKYDIVE_UIA_DEBUG=1` logs binding/snapshot diagnostics.
- **Limits**: custom-drawn UIs, games and chess boards have no UIA controls, so UIA never "finds squares" or snaps them; they still need screenshots/calibration or a local engine. A cold UIA snapshot is roughly 0.4–1 s (PowerShell startup + UIA enumeration); warm queries are usually tens to a few hundred ms. Low-integrity processes cannot read the UIA tree of higher-integrity windows (they see an empty tree); use the normally launched installed app, not a `--no-sandbox` source instance, for UIA tests. Realtime mode keeps its lightweight flow (no control IDs) but uses coordinate snapping.

## Realtime no-progress guard and click2 first-click check

Realtime mode has no per-action approval. Two generic guards (pure action + visual-change checks, no game-specific rules) keep a model from clicking the same ineffective spot forever:

- **No-progress guard**: each turn compares the previous and current realtime frames with `visualEvidence` / `compareEvidence` and uses only `relevant` (target area / broad body / list change), so JPEG noise and a mere cursor move do not count as progress. When the new action is **exactly the same** as the previous one and the screen has no relevant change:
  - First repeat: the realtime connection is closed and reconnected with corrective feedback in the new session instructions (the rejected action and reason, “the screen did not change; do not repeat; choose a different target/coordinates/action or wait”). The model gets one corrective turn.
  - Second repeat with no change: the task stops with “检测到重复的无效动作…请重新下达任务或换一种说法”.
  - A different action is allowed even when the screen is unchanged; `wait` / `done` never count as repeats; a visible change during `wait` clears the repeat history; missing frame evidence never causes a false stop.
- **click2 first-click check**: before and after the first click of a realtime `click2`, the host compares visual evidence. If the first click produced no `relevant` change (empty square, no selection/hover/focus change, etc.), the **second click is cancelled** and the task stops with “click2 的第一步点击后画面没有变化，已取消第二步点击；请重新下达任务”. A selection highlight, focus change or window activation counts as a change and lets the second click proceed; cursor-only movement and JPEG noise do not. This applies to every realtime `click2`, with no chess special-casing.
- **Limits**: the guard applies to realtime mode only (custom full-auto keeps its existing relaxed `autoApprove` behaviour). `wait` itself never stops (waiting for an opponent is legitimate). A `click2` whose first click genuinely has no visible effect (e.g. clicking an already-selected piece) may be cancelled — use single `click` steps instead. A first click that only activates the window/focus may count as a change, so the guard targets truly empty/invalid first clicks rather than every failed strategy.
- **Measured** (installed app, real realtime key, external WPF test window): a valid `click2` performed both clicks; a blank first click cancelled the second click and ended with the error above; repeated blank clicks triggered `guard.feedback` (automatic reconnect with corrective feedback), after which the model changed target and completed. `guard.eval` / `guard.feedback` / `guard.stop` / `click2.nochange` are written to `realtime.log`; `SKYDIVE_UIA_DEBUG=1` logs the per-turn evidence decision.

## Measured performance (Windows 10, 1920×1080, 125% scaling)

| Metric | Result |
|---|---|
| Spoken trigger | ≈1.07 s |
| Model decision (`turn.start` → JSON) | ≈2–4 s (down to ~2 s warm) |
| Full move (two clicks + settle + next trigger) | ≈4–6 s |
| Live Xiangqi run | 6 legal red moves in ~60 s; session stayed connected |

> The realtime model can play, but its chess strength and coordinate accuracy are limited. It is not guaranteed to win; a local Xiangqi engine would be needed for reliably strong play.

## Testing

```powershell
npm test
```

783 tests: 780 pass, 3 skip, 0 fail on the development machine. The suite includes upstream v0.6.1 tests, realtime action parsing (`click2`), realtime/auto configuration tests, pointer-shortcut tests, and new UIA snapping/protocol/timeout tests and realtime no-progress/click2 guard tests.

## Limitations and safety

- Realtime mode is a turn-based voice-triggered loop at 2 FPS; it is suitable for turn-based/slow games and UI automation, not fast action games. Expect seconds, not sub-second, per move.
- Realtime and full-auto modes execute real mouse/keyboard input without per-action approval. Use only in a controlled environment and keep backups.
- Screen frames and prompts are sent to the selected third-party services; review privacy and billing.
- No real API keys are included; `.env` is git-ignored and `.env.example` contains placeholders only.

## License and credits

Based on [Valen-Team/Open Skydive](https://github.com/Valen-Team/open-skydive), licensed under Apache License 2.0. Original copyrights belong to their respective authors; modifications in this repository are released under the same license. See [LICENSE](../LICENSE) and [skydive-win.zh-CN.md](skydive-win.zh-CN.md) (Chinese, more detail).

## Contributing

Everyone is welcome to contribute via **fork + pull request**; direct push is limited to maintainers. See [CONTRIBUTING.md](../CONTRIBUTING.md) (or [中文指南](../CONTRIBUTING.zh-CN.md)) for workflow, test requirements and secret-handling rules. Use Issues or Discussions for bugs and ideas.
