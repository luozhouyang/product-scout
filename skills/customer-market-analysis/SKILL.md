---
name: customer-market-analysis
description: Explain who buys a product, where buyers are, and which scenarios, motivations and pain points drive demand.
version: 1
tools:
  - get_listing_reviews
  - get_listing_detail
  - search_marketplace_products
  - estimate_market_demand
---

# Customer & Market Analysis

## Goal

回答“卖给谁”：用评论、Listing 与市场需求证据还原目标客户、购买场景和核心痛点。

## Inputs

- Niche 或商品集合，以及对应的 Listing 观测。
- 评论原文、评分与评论主题。
- 目标国家/市场与时间范围。
- 已确认的需求与价格证据。

## Default plan

1. 取代表 Listing 的详情与评论，记录样本量与覆盖的 Listing 数。
2. 对评论做主题聚类，提取使用场景、购买动机与痛点；每个主题保留代表性原文与 `evidenceIds`。
3. 只按评论中显式出现的国家标记统计评论来源，并说明这只是评论者分布；语言标签永远不折算为国家分布。
4. 结合价格带与评论中的价格反馈评估价格敏感度。
5. 落 `customer` artifact，`unknowns` 写入无证据的维度（通常含人口统计）。

**偏离**：评论缺失时跳过第 2–3 步，只用 Listing 标题与描述输出场景假设，并标 `customerEvidence = "unknown"`；评论量很大时按 Listing 抽样而不是全量抓取。

**提前停止**：当新增评论不再产生新主题、且已覆盖 2–3 个头部 Listing 时停止采集；样本量不足时直接以假设形式输出，不追求补满。

## Decision policies

- review themes are not sales.
- no reviews → `customerEvidence = unknown`.
- never infer demographics from names.

此外：评论来源只能说明“评论者分布”，不能外推为整体买家分布；价格敏感度必须引用具体价格区间或评论原文。

## Stop conditions

- 无评论可读（页面不可用或样本为 0）：停止客户结论，发布 inconclusive 并写明 `customerEvidence = unknown`。
- 评论主题开始重复、且已达到 `check_research` 所需覆盖：停止追加评论。
- 只能靠名字/头像/语言猜测人群时：停止推断，把对应字段列为 unknown 并说明需要什么证据才能补上。

## Reading run state

- 先调 `get_research_context`：`coverage.reviews` 决定能否谈评论主题；为 0 时客户画像只能是假设。
- `unknowns` 已列出的人口统计项保持 unknown，不要用平台均价或姓名反推收入与性别。
- `gaps` 中与 `customer` 相关的条目（例如 `no_reviews`）：读 gap 的 `message` 与 `blocks`，自己从已注册工具中选一个补数据；不要用市场整体需求替代客户证据。
- `check_research` 的 `error`（如无证据引用的细分）必须修复后再 `finalize_research`；被拒绝时按 findings 调整或按用户要求 `allowInconclusive`。
- 客户细分与痛点用 `note_finding`（kind=`finding`/`hypothesis`）记录，便于后续复用。

## Evidence Rules

- 每个客户细分、场景和痛点都必须引用 `evidenceIds`；无引用只能写作假设。
- 人口统计字段（年龄、收入、性别）无直接证据不得出现。
- 样本量过小时输出 `warning`，并降低 confidence。

## Missing Data

- 无评论数据：客户画像输出 `unknown`，仅保留 Listing 标题与描述支持的机会假设。
- 无国家数据：国家分布输出 `unknown`，不得用语言或货币猜测国家。
- 评论样本不足：标注样本量，结论仅作为待验证假设。

## Output

`CustomerProfile`：`segments`、`countryDistribution`、`scenarios`、`motivations`、`painPoints`、`priceSensitivity`、`unknowns`、`warnings`、`evidenceIds`、`confidence`。
