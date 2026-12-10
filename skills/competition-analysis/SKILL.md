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

## Default plan

1. 统计供给：商品数、卖家数与上新密度。
2. 构建价格分布，识别低价、主流与高价带。
3. 识别头部商品与头部卖家，记录其 `evidenceIds`。
4. 用 `analyze_seller_concentration` 计算集中度，并用 `analyze_competition` 评估同质化。
5. `discover_product_gaps` 只在样本支持时提出缺口，并给出验证方式。
6. 落 `competition` artifact，warnings 写入样本量限制。

**偏离**：无卖家数据时跳过第 4 步，只做 Listing 层面竞争；样本不足 10 条时把结论降级为方向性提示，不给出确定性缺口。

**提前停止**：当价格带与头部结构稳定、新增 Listing 不改变集中度时停止；缺口必须已有可观察属性差异，否则停止寻找。

## Decision policies

- comment concentration is not sales share.
- top-seller claims cite listing/seller evidence.
- <10 listings is directional only.
- a gap requires observable attribute differences.

此外：卖家名称仅用于公开页面展示，不推断真实销量或经营规模；缺口必须说明如何验证。

## Stop conditions

- 样本少于 10 个 Listing：停止细化结论，输出方向性判断与 sample warning，必要时按 inconclusive 发布。
- 无历史观测：停止讨论“竞争加剧/缓和”，把该维度记为 unknown。
- 缺口只能靠“没有看到”推断：停止断言空白，改为待验证假设。

## Reading run state

- 先调 `get_research_context`：`coverage.listings` 决定样本是否达到 10 条门槛，`coverage.sellers` 决定能否谈卖家集中度。
- `unknowns` 已有项（如 `seller_concentration`）不要用评论集中度顶替。
- `gaps[].blocks` 含 `competition` 时读 gap 的 `message` 与 `blocks`，自己从已注册工具中选一个补样本；没有卖家证据就不要输出 head sellers。
- `check_research` 的 `error`（例如把评论集中度写成销售份额）必须修复后再 `finalize_research`；拒绝时按 findings 修正或由用户选择 `allowInconclusive`。
- 样本边界与排除标准用 `note_finding`（kind=`constraint`）记录。

## Evidence Rules

- 评论集中度不得称为销售份额；必须明确写成“评论集中度”。
- 头部判断必须引用具体 Listing 或卖家 `evidenceIds`。
- 样本不足时输出 `warning`，降低 confidence。

## Missing Data

- 无卖家数据：卖家集中度输出 `unknown`，只分析 Listing 层面竞争。
- 无评论数据：无法计算评论集中度，改用品类分布与价格密度。
- 无历史观测：不给“竞争加剧/缓和”的结论。
- 样本不足：输出 `warning`，不生成确定性缺口。

## Output

`CompetitionResult`：`supply`、`priceBands`、`headListings`、`headSellers`、`reviewConcentration`、`sellerConcentration`、`homogeneity`、`gaps`、`warnings`、`evidenceIds`、`confidence`。
