# 参与贡献 skydive-win

欢迎参与！**skydive-win** 是 [Open Skydive](https://github.com/Valen-Team/open-skydive) 的 Windows 修改版。任何人都可以通过 GitHub 标准的 **Fork + Pull Request** 流程贡献代码。

> GitHub 个人仓库没有“对所有人开放直接写权限”的开关：直接 `git push` 只限维护者（被加为 Collaborator/Write 的人）；其他人通过 Fork 本仓库、修改后向 `main` 提 Pull Request 来贡献，由维护者审核合并。English guide: [CONTRIBUTING.md](CONTRIBUTING.md)。

## 贡献流程

1. 在 GitHub 上 Fork 本仓库：<https://github.com/shenwz1986/skydive-win>。
2. 克隆你的 Fork，并添加上游仓库：

   ```powershell
   git clone https://github.com/<你的用户名>/skydive-win.git
   cd skydive-win
   git remote add upstream https://github.com/shenwz1986/skydive-win.git
   git fetch upstream
   git switch -c fix/short-topic upstream/main
   ```

3. 安装依赖并修改：

   ```powershell
   npm ci
   npm start
   ```

4. 运行相关检查：

   ```powershell
   npm test
   # 如果改了 UI 源文件或离线演示文档：
   npm run build:demo -- --docs
   # 如果改了 Playwright/UI 测试：
   npm run test:ui
   ```

5. 提交并推送到你的 Fork，然后向 `main` 提 Pull Request，填写 PR 模板，说明改了什么、怎么验证的。
6. CI（Ubuntu + Windows 单元测试、离线画布 UI 检查）通过后由维护者合并。

## 千万不要提交密钥

`skydive-win` 会控制真实 Windows 桌面，并可能调用付费模型 API。请务必把密钥留在本地：

- **不要**提交 `.env`、`.env.*`（`.env.example` 除外）、API Key、token、Cookie、日志或含密钥的截图。
- 用 `.env.example` 作为模板，真实 Key 只放在本地被 `.gitignore` 忽略的 `.env` 里。
- 不要在 Issue、PR、Discussion、commit message 或截图里粘贴 API Key / 访问 token；先打码。
- 如果不小心泄露，立刻去对应平台吊销并重新生成。GitHub token 泄露请立即 revoke 并新建。
- `npm test` 里的实时/模型相关测试均使用本地测试夹具，不需要真实 Key。手工联调时请只在本地保存凭据。

## 生成文件

- `docs/open-skydive.html`、`docs/field-guide.html`、`docs/field-guide-zh.html` 由 `npm run build:demo -- --docs` 从 UI 源文件生成。若你的改动影响离线演示，请重新生成并提交；CI 会校验一致。
- 不要提交 `node_modules/`、`dist/`、`out/`、`*.log`、`test-results/`、`.playwright/`（已在 `.gitignore` 中忽略）。

## 范围与风格

- 一个 PR 聚焦一个主题，避免混入无关改动。
- 保留上游版权、`LICENSE`、`NOTICE` 和署名；修改部分同样以 Apache-2.0 发布。
- 涉及用户可见行为时，同步更新文档（`README.md`、`README.zh-CN.md`、`docs/skydive-win.md`、`docs/skydive-win.zh-CN.md`）。
- 新增依赖尽量少，并在 PR 里说明必要性。
- 实时模式/棋类相关改动请附上实测耗时和测试条件（Windows 版本、屏幕分辨率/缩放、是否框选工作区）。
- 大功能建议先开 Issue/Discussion 对齐方案，再动手实现。

## 报告问题

请使用 GitHub Issue 模板，并尽量提供：

- Windows 版本、屏幕分辨率与缩放、Node/Electron 版本；
- 复现步骤、期望结果与实际结果；
- 已脱敏的日志（实时模式日志：`%APPDATA%\Open Skydive\realtime.log`）；
- 必要的截图（请先去掉密钥与个人信息）。

一般问题与想法可以在 [Discussions](https://github.com/shenwz1986/skydive-win/discussions) 或 Issue 里讨论。

## 许可证

提交贡献即表示你同意以 Apache License 2.0 授权你的贡献，与本仓库许可证一致。
