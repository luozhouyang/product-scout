---
name: product-discovery
description: Discover product opportunities and emerging niches from marketplace and trend evidence.
version: 1
tools:
  - search_marketplace_products
  - get_keyword_trends
  - discover_emerging_niches
  - get_listing_observations
---

# Product Discovery

## Goal

从 Etsy、Temu、趋势数据与评论中识别值得进一步研究的细分市场和商品机会。

## Inputs

- 用户研究目标、目标市场、时间范围。
- 关键词观测与趋势观测。
- 平台 Listing 与历史观测。
- 评论主题与需求信号。

## Workflow

1. 归一化关键词与商品标题，合并同义词。
2. 按趋势方向筛选候选关键词（rising / stable）。
3. 对候选 Listing 做文本与属性聚类，形成 Niche。
4. 为每个 Niche 计算需求信号、竞争密度与证据覆盖率。
5. 输出 Opportunity Candidates，并标记缺失数据。

## Evidence Rules

- 每个 Niche 的 `demandSignals` 必须引用 `evidenceIds`。
- 趋势方向必须有至少两个时间点；不足两个点输出 `unknown`。
- 不得把评论数当作销量。
- 关键词与 Listing 的归一化规则必须可复现；同一批证据重跑应得到相同 Niche 边界。
- 候选 Niche 至少包含两个可观测 Listing 或一个明确的需求信号；单条 Listing 只能作为观察项。

## Missing Data

- 缺少趋势数据：仍可基于 Listing 聚类发现 Niche，但 `trendDirection = "unknown"`，降低 confidence。
- 缺少销量数据：不生成销量结论。
- 缺少评论数据：只输出 Listing 层面的机会假设，并标注 `customerEvidence = "unknown"`。
- 工具返回 `unsupported`：保留已收集到的候选，不补造平台指标。

## Output

`DiscoveryResult[]`：`nicheId`、`nicheName`、`keywords`、`relatedProducts`、`trendDirection`、`demandSignals`、`opportunityHypothesis`、`confidence`、`evidenceIds`、`missingData`。
