---
name: etsy-marketplace-research
description: Research Etsy search, listing, shop and review pages through the supported adapter without bypassing platform controls.
version: 1
tools:
  - search_marketplace_products
  - get_listing_detail
  - get_seller_detail
  - get_listing_reviews
  - get_listing_observations
---

# Etsy Marketplace Research

## Goal

说明如何通过受支持的 Etsy Adapter 获取可公开观测的证据，并在页面类型、能力边界与阻断条件下保持研究结论真实。

## Inputs

- 研究关键词、Niche 或 Etsy Listing/Shop URL。
- Adapter 返回的页面类型、字段与观测时间。
- 选择器校准日期与 Adapter 版本。

## Platform Page Types

- **Search results**：关键词结果列表，可读取标题、价格、币种、评分、评论数、图片与排名位置。
- **Listing detail**：商品详情，可读取标题、描述、价格、变体、卖家公开名称、评分与评论摘要。
- **Shop page**：公开店铺页，可读取店铺名称、商品列表与公开店铺信息。
- **Review page**：公开评论，可读取评分、评论文本、日期与页面展示的公开信息。

## Adapter Capabilities

- 支持按关键词搜索并返回标准化 Listing。
- 支持读取 Listing 详情、公开卖家资料与公开评论。
- 支持重复观测并保留观测时间，用于价格与评论变化分析。
- 所有字段必须带 `evidenceIds` 与 `observedAt`。
- Adapter 只读取公开页面，不登录、不模拟买家、不写入平台。

## Unavailable Metrics

- 真实销量、订单数、销售额与转化率（平台不公开）。
- 卖家真实身份、联系方式、成本、库存与广告花费。
- 买家个人信息与私密评论。
- 平台搜索排序算法与个性化推荐权重。
- 任何需要登录、购买或调用私有接口才能获得的数据。

## Default plan

1. 先判定页面类型（search / listing / shop / review），再决定可提取字段。
2. 用 `search_marketplace_products` 取搜索结果，筛出候选 Listing。
3. 用 `get_listing_detail`、`get_seller_detail` 与 `get_listing_reviews` 补齐详情、公开卖家与评论。
4. 用 `get_listing_observations` 重复观测需要的 Listing，保留 `observedAt` 形成时间点。
5. 输出 `PlatformEvidence`，把平台不公开的指标列入 `unavailableMetrics`。

**偏离**：评论区不可用时跳过评论页，保留 Listing 与店铺层面证据；搜索结果已足够而无需详情时，不逐条打开 Listing，避免无谓请求。

**提前停止**：已覆盖研究目标所需的关键词与价格带时停止翻页；遇到阻断按 Stop Rules 立即停止该页面。

## Decision policies

- only public pages.
- selector failures → `EXTRACTION_FAILED`.
- never bypass controls.
- observations carry `observedAt`.

此外：评论数只能作为公开互动指标，不得换算为销量；搜索结果排名只是观测时点快照。

## Stop conditions

- 出现验证码、人机校验、登录墙或条款/地区限制：停止该页面，返回 `CONNECTOR_UNAVAILABLE` 与 stopReason，不换 IP、不改请求头重试。
- 连续两次提取为空：停止该页面，标记 `EXTRACTION_FAILED`，不要用旧选择器猜测。
- 新增页面只重复已有字段与价格区间：停止采集，转入输出。

## Reading run state

- 先调 `get_research_context`：`coverage.listings`、`coverage.sellers`、`coverage.observationPoints` 决定还要采集哪些页面。
- `gaps` 中带 `next` 的条目通常就是下一步采集调用（关键词、页面或观测），优先执行。
- `unknowns` 中平台不公开的指标保持 unknown，不要用评论数或排名填补。
- `check_research` 的 `error`（如缺 `observedAt`、越权指标）必须修复；`finalize_research` 拒绝时按 findings 调整或由用户选择 `allowInconclusive`。
- 校准日期过期或页面结构变化时，在输出中记录并用 `note_finding`（kind=`constraint`）标注。

## Selector Calibration

- 选择器校准日期：**2026-12-08**。
- 校准记录必须随 Adapter 版本保存；超过 90 天或页面结构变化时视为过期。
- 选择器过期时返回 `EXTRACTION_FAILED`，不得用旧选择器猜测字段。

## Stop Rules

- 出现验证码、人机校验或登录墙：立即停止该页面，返回 `CONNECTOR_UNAVAILABLE`，不做绕过。
- 收到 **401/403**：立即停止并记录状态码，提示用户检查会话或权限。
- 收到 **429**：立即停止，尊重 `Retry-After`；不得并发重试、切换 IP 或伪造请求头。
- 页面要求同意额外条款或地区限制：停止并说明原因。
- 连续两次提取为空：停止该页面，标记选择器可能过期。

## Evidence Rules

- 搜索结果排名是观测时点快照，不得解释为平台算法结论。
- 页面未展示的字段一律 `unknown`；不得从标题、图片或卖家名称推断。
- 每个平台结论引用具体页面类型与观测时间。

## Missing Data

- 被验证码/403/429 阻断：返回已获得的部分证据与 `stopReason`，不补齐。
- 评论页不可用：评论主题输出 `unknown`，保留 Listing 层面证据。
- 选择器过期：报告提取失败，不生成该页面的字段。
- 卖家页不可用：只保留 Listing 公开字段。

## Output

`PlatformEvidence`：`platform`、`pageType`、`collectedFields`、`unavailableMetrics`、`selectorCalibrationDate`、`observedAt`、`stopReason`、`warnings`、`evidenceIds`。
