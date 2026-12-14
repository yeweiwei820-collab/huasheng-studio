# 花生工作台 (Huasheng Studio)

完整接入 [huasheng-cli (`hs`)](https://github.com/huasheng-labs/huasheng-cli) 的跨平台可视化视频创作工具。零外部 npm 依赖，基于 Node.js 18+ 内置模块直接驱动本地 `hs` 二进制。

## 核心功能

- **视频工坊**：支持标准版编辑器与工作流模式 (`--flow`)、文稿 (`--script`) / 真人录音 (`--audio`)、画幅/语言/音色/风格偏好/附件上传，实时预览对应 `hs` 命令，支持先建草案看报价 (`hs project create`) 或一键流式制作 (`hs make`)。
- **项目与分镜编辑器**：生命周期状态追踪 (`hs wait`)、问题批量回答 (`hs chat answer`)、指令对话与实时 NDJSON 监听 (`hs chat watch --live`)、分镜方案与 `--estimate` 报价确认、逐镜旁白编辑/拆分/合并/重录、候选画面视觉挑选 (`hs clip candidates --captions`)、本地素材替换、AI 视频生成 (`hs video generate`)、MG 动效与外观样式配置 (`hs mg` / `hs style`)、编辑历史撤销重做 (`hs history`)、MP4 免费导出与 B 站投稿预览/确认 (`hs export` / `hs publish`)。
- **工作流广场**：免登录实时浏览全部公开工作流 (`hs flow ls` / `hs flow show`)、按标签与关键词筛选、一键载入创作，以及 `hs flow ls --mine` 与本地开发打包 (`init` / `pack` / `upgrade --check`)。
- **素材库、音色与账单**：素材文件夹管理与入库前 `--estimate` 询价、风格偏好维护、配音音色试听、B 站官方授权登录 (`hs auth login --no-browser` + 回调码)、积分批次与账单流水。
- **CLI 控制台与离线指南**：内置 `hs` 交互式命令行、实时底部 CLI 调用审计抽屉，以及免登录双语离线文档阅读器 (`hs docs`)。

## 本地运行

确保已安装 Node.js 18+ 和 `hs` 命令行（参考 `huasheng-cli` 安装脚本）：

- **macOS / Linux**：`chmod +x start.sh && ./start.sh`（或 `npm start`）
- **Windows**：双击 `start.bat` 或运行 `npm start`

默认监听端口 `3456`（可通过环境变量 `PORT=8080` 修改，自定义 `hs` 路径可设置 `HS_BIN`）。
