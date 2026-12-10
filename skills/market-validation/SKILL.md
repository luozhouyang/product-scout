---
name: market-validation
description: Assess whether demand is real and how the product market is performing over time.
version: 1
tools:
  - estimate_market_demand
  - analyze_market_growth
  - analyze_seasonality
  - search_marketplace_products
---

# Market Validation

## Goal

回答“卖得怎么样”：判断需求是否存在、规模是否足够、增长与季节性是否支持进入。

## Inputs

- Niche 与代表商品集合。
- 搜索量、Listing 数量、价格与评论数据。
- 至少两个时间点的趋势或观测。
- 平台与目标市场。

## Default plan

1. 用 `estimate_market_demand` 确认需求是否存在，并记录所用的代理指标。
2. 统计商品数量与供给变化，给出价格带与评分/评论分布。
3. 用 `analyze_market_growth` 与 `analyze_seasonality` 在至少两个时间点上判断方向与季节性。
4. 写清 `metricDefinitions`（每个数字来自哪个工具、什么口径、什么时间窗）。
5. 落 `market` artifact，并列出无法验证的维度。

**偏离**：只有一个时间点时跳过第 3 步并把增长与季节性记为 `unknown`；无搜索量时只用 Listing 与评论做弱验证，并降低 confidence。

**提前停止**：当需求方向与价格带已经稳定、新采集只重复同一区间时停止；季节性结论缺第二个周期时直接以 unknown 输出，不再等待。

## Decision policies

- search volume, review count and sales are different metrics.
- growth needs two points.
- price band comes from persisted listings only.

此外：销量/销售额仅在来源提供或明确说明估算方法时输出；每个结论引用 `evidenceIds` 并注明样本时间范围。

## Stop conditions

- 销量与增长都无来源、且无第二个时间点：停止补数据，发布 inconclusive，把“补充历史观测/销量来源”写入 nextDataToCollect。
- 工具连续返回 `unsupported`：停止该维度，保留已有指标并明确列出无法验证项。
- 样本量已覆盖主要价格带、新增 Listing 不改变分布：停止采集。

## Reading run state

- 先调 `get_research_context`：`coverage.listings`、`coverage.priced`、`coverage.observationPoints` 分别决定能否谈供给、价格带与增长；`observationPoints < 2` 时增长必须 unknown。
- `unknowns` 中已有的 `sales`/`growth` 等项不要用评论数或排名替代。
- `gaps[].next` 指明的工具优先补齐；`blocks` 含 `market` 的 gap 未解决时不要最终定论。
- `check_research` 的 `error`（例如口径混用、缺时间点）必须先修复；`finalize_research` 拒绝时按 findings 调整，不要重复提交相同指标。
- 口径决定与时间窗用 `note_finding`（kind=`decision`）记录。

## Evidence Rules

- 指标必须区分搜索量、评论数与销量，不得混用或互相替代。
- 评论数只能作为需求代理指标，不能换算为销量。
- 工具返回 `unsupported` 时保留已有指标，明确列出无法验证的维度。

## Missing Data

- 无销量/销售额：只输出需求强度与竞争指标，销量字段为 `unknown`。
- 无第二个时间点：增长与季节性均为 `unknown`，不得外推。
- 无搜索量：使用 Listing 与评论信号做弱验证，并降低 confidence。

## Output

`ValidationResult`：`demandLevel`、`productCount`、`priceRange`、`reviewRange`、`growthDirection`、`seasonality`、`metricDefinitions`、`unknowns`、`warnings`、`evidenceIds`、`confidence`。
