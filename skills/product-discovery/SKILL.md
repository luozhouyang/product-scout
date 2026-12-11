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

## Default plan

1. 归一化关键词与商品标题，合并同义词。
2. 用 `search_marketplace_products` 与 `get_keyword_trends` 收集候选 Listing 与趋势观测。
3. 对候选 Listing 做文本与属性聚类，形成 Niche 候选；`discover_emerging_niches` 用于补漏，不替代聚类。
4. 用 `get_listing_observations` 为候选 Niche 补观测点，计算需求信号、竞争密度与证据覆盖率。
5. 先落 `discovery` artifact，再用 `note_finding` 记录机会假设与待验证点。

**偏离**：趋势工具缺失或返回 `unsupported` 时跳过第 2 步，直接以 Listing 聚类为主，`trendDirection` 记为 `unknown`；预算紧张时先覆盖 2–3 个最相关关键词，不追求全量。

**提前停止**：当每个候选 Niche 已有至少两个 Listing 或一个明确需求信号、且新采集不再改变边界时停止扩充，转入输出并列出未覆盖的维度。

## Decision policies

- niche needs ≥2 listings or one explicit demand signal.
- single listing is an observation, not a niche.
- trend needs ≥2 time points.

此外：同一批证据重跑应得到相同 Niche 边界，归一化规则必须可复现；评论数只能作为需求代理，不得当作销量。

## Stop conditions

- 所有候选都达不到 Niche 门槛：停止扩充，按现有观察发布 inconclusive，并列出需要补充的证据（例如第二个观测点或搜索量）。
- 同一来源连续两次返回空结果或 `EXTRACTION_FAILED`：停止该来源，记录 stopReason，不换关键词反复试探。
- 新证据只重复已有模式且 `coverage.listings` 已覆盖主要价格带：继续采集不增加结论，应停止并输出。

## Reading run state

- 先调 `get_research_context`：`coverage.listings` 与 `coverage.observationPoints` 决定能否谈 Niche 与趋势；`unknowns` 中已列出的维度不要重新编造。
- `gaps[].blocks` 指出缺口阻塞哪些 artifact；读 gap 的 `message` 与 `blocks`，自己从已注册工具中选一个补齐，不要自行构造替代指标。
- `check_research` 的 `error` finding 必须修复（通常是补齐或重跑对应 artifact）；`warning` 可以带进输出，但要写入 unknowns。
- `finalize_research` 返回 `CONTRACT_REFUSED` 时不要重复提交同一状态：按 gap 补证据；用户要求时可用 `allowInconclusive: true` 发布 inconclusive，并把拒绝原因写入 `nextDataToCollect`。
- 假设、边界与排除项用 `note_finding` 落成 note，不要只留在对话里。

## Evidence Rules

- 每个 Niche 的 `demandSignals` 必须引用 `evidenceIds`。
- 页面未展示的字段一律 `unknown`；不得从标题、图片或卖家名称推断销量或需求。
- 工具返回 `unsupported` 时保留已收集到的候选，不补造平台指标。

## Missing Data

- 缺少趋势数据：仍可基于 Listing 聚类发现 Niche，但 `trendDirection = "unknown"`，降低 confidence。
- 缺少销量数据：不生成销量结论。
- 缺少评论数据：只输出 Listing 层面的机会假设，并标注 `customerEvidence = "unknown"`。

## Output

`DiscoveryResult[]`：`nicheId`、`nicheName`、`keywords`、`relatedProducts`、`trendDirection`、`demandSignals`、`opportunityHypothesis`、`confidence`、`evidenceIds`、`missingData`。
