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

## Workflow

1. 按国家分布统计可观察的买家/评论来源，记录样本量与偏差。
2. 对评论做主题聚类，提取使用场景、购买动机与痛点。
3. 将场景/动机/痛点映射到客户细分，并给出每个细分的证据引用。
4. 结合价格带与评论中的价格反馈评估价格敏感度。
5. 输出客户画像、未覆盖细分与缺失数据。

## Evidence Rules

- 人口统计字段（年龄、收入、性别）无证据不得出现；需要时输出 `unknown`。
- 每个客户细分、场景和痛点都必须引用 `evidenceIds`。
- 评论来源只能说明“评论者分布”，不能外推为整体买家分布。
- 价格敏感度必须引用具体价格区间或评论原文；不得凭常识推断。
- 样本量过小时输出 `warning`，并降低 confidence。

## Missing Data

- 无评论数据：客户画像输出 `unknown`，仅保留 Listing 标题与描述支持的机会假设。
- 无国家数据：国家分布输出 `unknown`，不得用语言或货币猜测国家。
- 无人口统计证据：对应字段全部为 `unknown`，不以平台均价代替收入。
- 评论样本不足：标注样本量，结论仅作为待验证假设。

## Output

`CustomerProfile`：`segments`、`countryDistribution`、`scenarios`、`motivations`、`painPoints`、`priceSensitivity`、`unknowns`、`warnings`、`evidenceIds`、`confidence`。
