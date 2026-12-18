# skydive-win

**skydive-win** is a Windows-focused fork of [Open Skydive](https://github.com/Valen-Team/open-skydive) (Apache-2.0), rebased on upstream **v0.6.1** and adding:

- **Full-auto mode** — skips every approval for desktop clicks, typing, keys and drags; forces single-brain, removes the countdown and relaxes repeated-action/unchanged-screen guards. Mouse takeover and double-Esc exit stay enabled.
- **Doubao Seed-Realtime screen streaming** — ≤2 FPS JPEG screen frames to `wss://openspeech.bytedance.com/api/v3/realtime` (model `1.3.0.0`), a ~1.07 s spoken “继续” trigger, JSON actions parsed as soon as text completes, `click2` (click two points in one turn), frame-size/backpressure limits, audio priority and idle keep-alive.
- **Two-mode settings** — *Realtime mode* (one switch: desktop control + full auto + Doubao realtime; does not require a normal vision model) and *Custom mode* (all original options). Realtime mode only needs `SKYDIVE_REALTIME_API_KEY`.
- **Game / chess guidance** — for goals mentioning chess/xiangqi the prompt adds red-side `click2` move hints and an optional “Extra instructions” field for board calibration.
- **Pointer shortcuts (inspired by OpenSkydive-Windows)** — `点击这里` / `click here` clicks at the current mouse position; `点击它` / `click it` follows the most recent mark. Available in vision, realtime and full-auto modes.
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

767 tests: 764 pass, 3 skip, 0 fail on the development machine. The suite includes upstream v0.6.1 tests, new realtime action parsing (`click2`), realtime/auto configuration tests, and the new `click here` / `click it` pointer-shortcut tests.

## Limitations and safety

- Realtime mode is a turn-based voice-triggered loop at 2 FPS; it is suitable for turn-based/slow games and UI automation, not fast action games. Expect seconds, not sub-second, per move.
- Realtime and full-auto modes execute real mouse/keyboard input without per-action approval. Use only in a controlled environment and keep backups.
- Screen frames and prompts are sent to the selected third-party services; review privacy and billing.
- No real API keys are included; `.env` is git-ignored and `.env.example` contains placeholders only.

## License and credits

Based on [Valen-Team/Open Skydive](https://github.com/Valen-Team/open-skydive), licensed under Apache License 2.0. Original copyrights belong to their respective authors; modifications in this repository are released under the same license. See [LICENSE](../LICENSE) and [skydive-win.zh-CN.md](skydive-win.zh-CN.md) (Chinese, more detail).

## Contributing

Everyone is welcome to contribute via **fork + pull request**; direct push is limited to maintainers. See [CONTRIBUTING.md](../CONTRIBUTING.md) (or [中文指南](../CONTRIBUTING.zh-CN.md)) for workflow, test requirements and secret-handling rules. Use Issues or Discussions for bugs and ideas.
