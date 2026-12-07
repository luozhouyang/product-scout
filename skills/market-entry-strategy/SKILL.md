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

## Workflow

1. 汇总前五个 Skill 的结论、置信度与缺失数据。
2. 定义产品概念与目标客户，明确不做什么。
3. 制定差异化方案，并绑定竞争缺口证据。
4. 评估采购与供应商选项；对比报价、MOQ 与交期。
5. 给出定价区间与利润边界，复用 profit-engine 结果。
6. 设计 Listing 要素与上市营销节奏。
7. 列出风险、验证实验与按优先级排序的行动项。

## Evidence Rules

- 每条建议必须引用 `evidenceIds` 或明确标注为 `assumption`。
- 无供应商数据不得虚构供应商名称、价格、MOQ 或产能。
- 定价建议必须落在已验证的价格带内，或说明偏离理由。
- 上游结论缺失时，入口方案标记为 `conditional`，不得假装完整。
- 风险必须对应具体证据或明确假设，不写泛泛而谈的套话。

## Missing Data

- 无利润结果：不给出最终定价与毛利承诺，先列为待验证步骤。
- 无供应商报价：采购与交期输出 `unknown`，行动项改为“获取报价”。
- 无竞争分析：差异化只保留假设，不宣称市场缺口。
- 任一上游 Skill 缺失：在输出中列出缺口及其对方案的影响。

## Output

`MarketEntryPlan`：`concept`、`targetCustomer`、`differentiation`、`sourcing`、`pricing`、`listing`、`marketing`、`risks`、`actions`、`assumptions`、`unknowns`、`evidenceIds`、`confidence`。
