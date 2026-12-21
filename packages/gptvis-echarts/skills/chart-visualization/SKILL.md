---
name: chart-visualization
description: Choose a chart and write GPT-Vis syntax for the ECharts renderer in this repo. Use when a user asks to visualize data, pick a chart, or emit a vis block.
---

# Chart visualization

Write a `vis` block. Do not write an ECharts `option`, and do not write JavaScript. The runtime parses the block, drops an unfinished last line while streaming, and renders with Apache ECharts.

## Output

Put the block in a `vis` fence. The first line is `vis <type>`. Properties are `key value` or `key: value`. Quote values that contain spaces. Quoted values stay strings.

```vis
vis line
title 月度销售额
axisXTitle 月份
axisYTitle 万元
data
  - time 1月
    value 128
    group 华东
  - time 2月
    value 116
    group 华东
```

有序等级不要换成序号。纵轴从低到高写出全部刻度：

```vis
vis line
title 年度绩效
axisYTitle 等级
axisYCategories
  - B
  - A-
  - S
data
  - time 2019年末
    value B
  - time 2020年末
    value S
```

同一组刻度也可以写在一行：`axisYCategories B,A-,S`。横向条形图把字段换成 `axisXCategories`。完整绩效等级从 `D-` 排到 `S+`。

`theme` is `default`, `light`, `academy`, or `dark`. Colors go under `style`, and only as real colors (`#rrggbb`, `rgb()`, or a CSS color name):

```vis
vis bar
style
  palette
    - #0f6e6b
    - #d4652f
```

## Which chart

| Question | type | Data |
| --- | --- | --- |
| 时间趋势 | `line` or `area` | `time`, `value`, optional `group`. `stack true` on area. Ordered grades use `axisYCategories` |
| 类目比较 | `column` (vertical) or `bar` (horizontal) | `category`, `value`, optional `group`. `stack true` to stack. Ordered grades use `axisYCategories` on `column` and `axisXCategories` on `bar` |
| 占比 | `pie` | `category`, `value`. `innerRadius 0.6` for a donut |
| 两个数值的关系 | `scatter` | `x`, `y`, optional `group` |
| 多维评分 | `radar` | `name`, `value`, optional `group` |
| 阶段转化 | `funnel` | `category`, `value` |
| 从合计到合计的增减 | `waterfall` | `category`, `value`. Mark totals with `isTotal true` |
| 两个单位 | `dual-axes` | `categories` list, then `series` of `type line` or `type column`, each with `data` and `axisYTitle` |
| 数值分布区间 | `histogram` | a list of numbers, optional `binNumber` |
| 分布与离群 | `boxplot` or `violin` | repeated `category` / `value` rows |
| 两三个集合的重叠 | `venn` | `sets` as a comma-separated string, plus `value` |
| 流量拆分 | `sankey` | `source`, `target`, `value` |
| 层级面积 | `treemap` | `name`, `value`, nested `children` |
| 词频 | `word-cloud` | `text`, `value` |
| 一个百分比 | `liquid` | `percent` from 0 to 1. Optional `shape` `circle`, `rect`, `triangle`, or `pin` |
| 步骤 | `flow-diagram` | `data` with `nodes` (`name`) and `edges` (`source`, `target`, optional `name`) |
| 关系网 | `network-graph` | same nodes and edges. Optional `layout` `force`, `circular`, `grid`, `radial`, `concentric`, or `dagre` |
| 原因拆解 | `mindmap` or `fishbone-diagram` | one root `name` and nested `children` |
| 名单层级 | `indented-tree` | root `name` and `children` |
| 上下级 | `organization-chart` | root `name` and `children` |
| 明细 | `table` | one object per row; keys become columns |
| 结论 | plain markdown, no `vis` line | headings, lists, **bold**, and entities such as `[174 万](metric_value)` or `[+7%](delta_value, assessment="positive")` |

Prefer `line`, `column`, `bar`, `pie`, `dual-axes`, `waterfall`, or `table` for business questions. Use a relationship chart only when the structure itself is the answer.

## Rules

- Keep field names in the table above. `time` is for line and area. `category` is for column, bar, pie, funnel, waterfall, boxplot, and violin.
- One row is one observation. Repeat `group` on every row of a multi-series chart.
- Numbers are bare. Quote a year or code only when it must stay text, for example `"2026-01"`.
- 等级、档位这类有序分类数据用 `axisYCategories` 声明从低到高的刻度，横向 `bar` 用 `axisXCategories`。`value` 写等级原文，不要换算成数字。刻度可以写成列表，也可以一行用逗号分隔。
- 等级轴上的 `stack true` 会被忽略。不在刻度表里的值会追加到刻度顶端，并给出 warning。
- Do not invent a chart type outside the table. There is no `heatmap` in this renderer.
- Do not emit scripts, URLs, or event handlers inside labels. Labels are text.
- For a waterfall, a total row sets the running height. A following total without `value` uses the running sum.
- A mind map opens to both sides unless `direction` is `LR` or `RL`. A fishbone puts the result on the right and causes on both sides.
- Venn diagrams support two or three sets.
