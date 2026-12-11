---
name: market-entry-strategy
description: Combine discovery, customer, validation, competition and profit findings into an evidence-backed market entry plan.
version: 1
tools:
  - generate_market_entry_plan
  - search_suppliers
  - compare_supplier_quotes
  - generate_product_concepts
  - recommend_differentiation
---

# Market Entry Strategy

## Goal

回答“怎么进入市场”：综合前五个 Skill 的结论，形成产品概念、差异化、采购、定价、Listing、营销、风险与行动方案。

## Inputs

- Product Discovery、Customer、Validation、Competition、Profitability 的结构化结果。
- 供应商搜索与报价对比结果（如有）。
- 平台、目标国家、预算与时间窗口。
- 用户约束（合规、品牌、物流方式等）。

## Default plan

1. 读取已有 artifact 的结论、置信度与 unknowns，缺哪块先标记而不是重算。
2. 用 `generate_product_concepts` 定义产品概念与目标客户，明确不做什么。
3. 用 `recommend_differentiation` 制定差异化，并绑定竞争缺口证据。
4. 用 `search_suppliers` 与 `compare_supplier_quotes` 评估采购选项（报价、MOQ、交期）。
5. 定价复用 `profit` artifact 的区间与利润边界。
6. 用 `generate_market_entry_plan` 组装 Listing、营销节奏、风险与行动项。
7. 落 `entry` artifact，assumptions 与 unknowns 同时输出。

**偏离**：上游 artifact 缺失（尤其 `profit`）时把方案标为 `conditional`，先输出验证步骤而不是完整计划；无供应商数据时跳过第 4 步，把“获取报价”列为行动项。

**提前停止**：当关键上游结论缺失且无法在本轮补齐时，停止拼装完整方案，改为输出缺口清单与下一步实验。

## Decision policies

- strategy is assembled from artifacts.
- no supplier or margin claim without evidence.
- unverified assumptions are listed.

此外：定价建议必须落在已验证价格带内，或说明偏离理由；风险必须对应具体证据或明确假设。

## Stop conditions

- `profit` artifact 缺失或 stale：停止最终定价与毛利承诺，发布 conditional/inconclusive 方案。
- 无供应商数据：停止采购与交期建议，只保留“获取报价”的行动项。
- 差异化只能靠假设且无竞争证据：停止宣称市场缺口，把差异化降级为待验证假设。

## Reading run state

- 先调 `get_research_context`：`artifacts` 的 kind 与 `status` 决定哪些上游可用；`stale` 需要重算后再引用。
- `unknowns` 汇总自上游，必须原样传递到方案的 assumptions/unknowns，不得丢弃。
- `gaps[].blocks` 含 `entry` 时读 gap 的 `message` 与 `blocks`，自己从已注册工具中选一个补上游 artifact，不要另起路径。
- `check_research` 的 `error`（如引用 stale artifact、无证据的供应商断言）必须修复；`finalize_research` 拒绝时按 findings 调整或征得用户同意后 `allowInconclusive`。
- 方案假设与不做什么用 `note_finding`（kind=`decision`）记录，供下一轮复用。

## Evidence Rules

- 每条建议必须引用 `evidenceIds` 或明确标注为 `assumption`。
- 无供应商数据不得虚构供应商名称、价格、MOQ 或产能。
- 上游结论缺失时，入口方案标记为 `conditional`，不得假装完整。

## Missing Data

- 无利润结果：不给出最终定价与毛利承诺，先列为待验证步骤。
- 无供应商报价：采购与交期输出 `unknown`，行动项改为“获取报价”。
- 无竞争分析：差异化只保留假设，不宣称市场缺口。
- 任一上游 Skill 缺失：在输出中列出缺口及其对方案的影响。

## Output

`MarketEntryPlan`：`concept`、`targetCustomer`、`differentiation`、`sourcing`、`pricing`、`listing`、`marketing`、`risks`、`actions`、`assumptions`、`unknowns`、`evidenceIds`、`confidence`。
