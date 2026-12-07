---
name: competition-analysis
description: Measure competitive intensity, seller concentration and product gaps in a niche.
version: 1
tools:
  - analyze_competition
  - analyze_seller_concentration
  - discover_product_gaps
  - search_marketplace_products
---

# Competition Analysis

## Goal

回答“竞争大不大”：评估供给密度、价格竞争、头部卖家与同质化程度，并找出可验证的产品缺口。

## Inputs

- Niche 与代表 Listing 集合。
- 价格、评分、评论数与卖家信息。
- 历史观测（如有）。
- 平台与目标市场。

## Workflow

1. 统计供给：商品数、卖家数与上新密度。
2. 构建价格分布，识别低价、主流与高价带。
3. 识别头部商品与头部卖家，记录其证据。
4. 计算评论集中度与卖家集中度，标注指标口径。
5. 评估同质化：标题、属性、图片主题与卖点重复度。
6. 只在样本支持时提出产品缺口，并给出验证方式。

## Evidence Rules

- 评论集中度不得称为销售份额；必须明确写成“评论集中度”。
- 头部判断必须引用具体 Listing 或卖家 `evidenceIds`。
- 样本不足（例如少于 10 个 Listing）输出 `warning`，结论仅作方向性提示。
- 缺口必须由可观察属性差异支持；不得仅凭“没有看到”断言市场空白。
- 卖家名称仅用于公开页面展示，不推断真实销量或经营规模。

## Missing Data

- 无卖家数据：卖家集中度输出 `unknown`，只分析 Listing 层面竞争。
- 无评论数据：无法计算评论集中度，改用品类分布与价格密度。
- 无历史观测：不给“竞争加剧/缓和”的结论。
- 样本不足：输出 `warning`，降低 confidence，不生成确定性缺口。

## Output

`CompetitionResult`：`supply`、`priceBands`、`headListings`、`headSellers`、`reviewConcentration`、`sellerConcentration`、`homogeneity`、`gaps`、`warnings`、`evidenceIds`、`confidence`。
