# GPTVis ECharts

[![npm version](https://img.shields.io/npm/v/gptvis-echarts.svg)](https://www.npmjs.com/package/gptvis-echarts)
[![npm](https://img.shields.io/npm/v/gptvis-echarts/latest.svg?label=latest)](https://www.npmjs.com/package/gptvis-echarts)
[![npm downloads](https://img.shields.io/npm/dm/gptvis-echarts.svg)](https://www.npmjs.com/package/gptvis-echarts)

本仓库的 `vis` 语法来自 [GPT-Vis](https://github.com/antvis/GPT-Vis)。模型继续写同一套声明式语法，图由 Apache ECharts 绘制，渲染不经过 AntV。

npm workspaces。库和演示分开安装依赖。

- `packages/gptvis-echarts`：发布用的 ECharts 适配层。用法见 [packages/gptvis-echarts/README.md](packages/gptvis-echarts/README.md)。
- `playground`：演示站。它自己依赖 React 和 ECharts，并通过包入口 `gptvis-echarts` 和 `gptvis-echarts/react` 使用库。

应用侧需要同时安装 ECharts，它是 `gptvis-echarts` 的 peer dependency（`^5.6.0 || ^6.0.0`）：

```bash
npm install gptvis-echarts echarts
```

只做服务端解析时可以从 `gptvis-echarts/syntax` 导入 `parse`、`isVisSyntax` 和 `readConfig`，这个入口不会加载 ECharts 或 React。

```bash
npm install
npm run dev
npm test
npm run build
```

`npm run dev` 先编译库，再打开 http://127.0.0.1:4317 。线上演示：https://gptvis-echarts.netlify.app 。

`npm run build` 把库打到 `packages/gptvis-echarts/dist/`，把演示打到 `playground/dist/`。

等级、档位这类有序分类不要换成数字。`line`、`area`、`column` 用 `axisYCategories`，横向 `bar` 用 `axisXCategories`，`value` 写等级原文。写法见 [packages/gptvis-echarts/skills/chart-visualization/SKILL.md](packages/gptvis-echarts/skills/chart-visualization/SKILL.md)。
