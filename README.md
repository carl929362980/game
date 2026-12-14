# 《余烬世界 (EmberWorld)》桌面自动挂机与市场监控助手

> 分支：`emberworld`  
> 技术栈：Node.js + `playwright-core`（零下载复用本机 Chrome）+ 双热更新控制台（`engine.js` + `ui.html`）

## 目录结构
- `启动余烬助手.bat`：一键启动脚本（首次自动安装 `playwright-core`）
- `app/bot.js`：常驻外壳（持久化 Chrome 登录态 + 本地控制台服务 + 文件热重载）
- `app/engine.js`：热更新核心引擎（推图/连刷 FSM、自动领邮件/启程奖励、4 人满编、一键配装/加点/清包、24h 市场监控与自动买卖）
- `app/ui.html`：双页签桌面控制台（自动刷本 / 自动买卖）
- `emberworld_autostart.user.js`：早期油猴极简版脚本
- `01_技术摸底与可行性报告.md` / `02_程序架构与全流程规划.md` / `03_玩法升级装备任务全攻略.md`：项目调研与攻略文档

## 快速使用
1. 确保本机已安装 Node.js（v18+）与 Google Chrome（或 Edge）。
2. 双击 `启动余烬助手.bat`，弹出游戏窗口与侧边控制台。
3. 在游戏窗口中扫码登录一次（登录态存在本地 `app/profile/`，已加入 `.gitignore`，绝不上传仓库）。
4. 在控制台点击「▶ 启动自动挂机」或切到「📈 自动买卖」配置监控/交易规则。

## 安全说明
- `.gitignore` 已强制排除 `app/profile/`、`app/logs/`、`app/config.json`、`app/node_modules/`，防止泄露本地登录态与个人配置。
- 遇到游戏人机验证弹窗（`.ew-human-check`）时程序会立即全局停手并响铃提示，由人工手动完成后自动继续。
