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

## Workflow

1. 用搜索量与需求信号确认需求是否存在。
2. 统计商品数量与供给变化。
3. 分析价格带、评论数量与评分分布。
4. 用至少两个时间点判断增长方向。
5. 检查季节性，并区分“季节性”与“数据缺口”。
6. 输出验证结论、指标口径与缺失数据。

## Evidence Rules

- 销量/销售额仅在来源提供或明确说明估算方法时输出；否则为 `unknown`。
- 指标必须区分搜索量、评论数与销量，不得混用或互相替代。
- 增长结论至少需要两个时间点；不足两个点输出 `unknown`。
- 每个结论引用 `evidenceIds`，并说明样本时间范围。
- 评论数只能作为需求代理指标，不能换算为销量。

## Missing Data

- 无销量/销售额：只输出需求强度与竞争指标，销量字段为 `unknown`。
- 无第二个时间点：增长与季节性均为 `unknown`，不得外推。
- 无搜索量：使用 Listing 与评论信号做弱验证，并降低 confidence。
- 工具返回 `unsupported`：保留已有指标，明确列出无法验证的维度。

## Output

`ValidationResult`：`demandLevel`、`productCount`、`priceRange`、`reviewRange`、`growthDirection`、`seasonality`、`metricDefinitions`、`unknowns`、`warnings`、`evidenceIds`、`confidence`。
