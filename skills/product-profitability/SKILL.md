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

## Workflow

1. 收集成本输入，逐项标注来源与币种。
2. 加载平台费用规则，并记录规则版本与生效日期。
3. 计算单位贡献利润、毛利率与盈亏平衡点。
4. 运行价格/成本/销量情景模拟，展示敏感项。
5. 对比同类市场盈利能力，并输出假设与缺失数据。

## Evidence Rules

- 所有数字只来自 `profit-engine` 工具输出；不得在提示词或报告里手算费用。
- 无供应商报价不得生成采购成本，也不得以平台均价倒推采购价。
- 费用规则缺失时，对应费用为 `unknown`，不得按经验补全。
- 每个情景必须说明变化的输入、币种与汇率假设。
- 利润率与投资回报必须区分口径，不能混用。

## Missing Data

- 无供应商报价：采购成本与利润结论输出 `unknown`，只保留成本结构模板。
- 无平台费用规则：不输出净利润，标注需补充费用规则。
- 无退货率/物流数据：使用显式假设并标注 `assumption`，同时给出敏感性范围。
- 汇率缺失：统一标注币种，不做隐式换算。

## Output

`ProfitabilityResult`：`costInputs`、`feeAssumptions`、`unitEconomics`、`breakEven`、`scenarios`、`sensitivity`、`unknowns`、`warnings`、`evidenceIds`、`confidence`。
