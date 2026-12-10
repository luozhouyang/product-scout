---
name: product-profitability
description: Evaluate unit economics, platform fees, break-even and pricing scenarios for a product.
version: 1
tools:
  - calculate_unit_economics
  - calculate_platform_fees
  - simulate_pricing
  - compare_market_profitability
---

# Product Profitability

## Goal

回答“能不能赚钱”：基于真实成本输入和平台费用规则，计算单位经济、盈亏平衡与价格情景。

## Inputs

- 采购报价、包装、物流与关税等成本输入。
- 平台费用规则（佣金、支付、履约、广告等）。
- 目标售价与价格带证据。
- 预计退货率、汇率与时间范围（如有）。

## Default plan

1. 收集成本输入，逐项标注来源、币种与是否为估算。
2. 用 `calculate_platform_fees` 加载费用规则，记录平台、市场与生效日期。
3. 用 `calculate_unit_economics` 计算贡献利润、毛利率与盈亏平衡点。
4. 用 `simulate_pricing` 跑价格/成本/销量情景，指出敏感项。
5. `compare_market_profitability` 只用于对比，不替代单品测算。
6. 落 `profit` artifact，假设与 unknown 一并保存。

**偏离**：无供应商报价时只输出成本结构模板与敏感性范围，不产出利润结论；无费用规则时先补规则或标 unknown，不按经验补全。

**提前停止**：价格或成本缺失导致无法计算贡献利润时，停止情景模拟，直接输出“缺什么才能算”，不要用平台均价倒推。

## Decision policies

- missing price blocks profit.
- fee rules must state platform/market/effective date.
- estimated costs are labeled.

此外：所有数字只来自 profit-engine 工具输出，不得在提示词或报告里手算；利润率与投资回报必须区分口径。

## Stop conditions

- 缺目标售价或关键成本项：停止测算，发布 inconclusive，并把缺失输入写进 nextDataToCollect。
- 费用规则缺平台/市场/生效日期：停止出净利润，先补规则。
- 情景结果对某个估算成本高度敏感且该成本无来源：停止给单一结论，只输出区间并标注 assumption。

## Reading run state

- 先调 `get_research_context`：`coverage.priced` 太低说明价格证据不足，利润结论应降级；`artifacts` 中 `market` 的价格带是定价输入。
- `unknowns` 中的 `landed_cost`/`platform_fees` 只能用真实输入替换，不能用平台均价或经验值填补。
- `gaps[].blocks` 含 `profit` 时读 gap 的 `message` 与 `blocks`，自己从已注册工具中选一个补价格或费用数据，再重跑 `profit` artifact。
- `check_research` 的 `error`（如缺费用生效日期、手算数字）必须修复；`finalize_research` 拒绝时按 findings 重算，不重复提交相同输入。
- 币种、汇率与假设用 `note_finding`（kind=`constraint`/`decision`）记录。

## Evidence Rules

- 无供应商报价不得生成采购成本，也不得以平台均价倒推采购价。
- 费用规则缺失时，对应费用为 `unknown`，不得按经验补全。
- 每个情景必须说明变化的输入、币种与汇率假设。

## Missing Data

- 无供应商报价：采购成本与利润结论输出 `unknown`，只保留成本结构模板。
- 无平台费用规则：不输出净利润，标注需补充费用规则。
- 无退货率/物流数据：使用显式假设并标注 `assumption`，同时给出敏感性范围。
- 汇率缺失：统一标注币种，不做隐式换算。

## Output

`ProfitabilityResult`：`costInputs`、`feeAssumptions`、`unitEconomics`、`breakEven`、`scenarios`、`sensitivity`、`unknowns`、`warnings`、`evidenceIds`、`confidence`。
