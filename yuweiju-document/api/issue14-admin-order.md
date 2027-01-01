# Issue 14: administrator order read compatibility

Supplement to 余味居-管理端接口.html for GET `/admin/order/conditionSearch` and GET `/admin/order/details/{id}`. No endpoint, schema, response envelope, field name/type or authentication change. User `/user/order/orderDetail/{id}` retains ownership checks and existing amount/image behavior.

Existing optional risk fields: `riskScore` (nullable integer), `riskLevel` (nullable string), `riskReasons` (nullable string), `modelVersion` (nullable string). Missing result or failed optional risk lookup/assembly returns:

```json
{"riskScore":null,"riskLevel":"UNAVAILABLE","riskReasons":"风险结果暂不可用，请稍后重试","modelVersion":null}
```

`UNAVAILABLE` is a response sentinel, never a persisted risk level or supported risk filter. Management list and standalone detail show 风险暂不可用; clients must not interpret null or UNAVAILABLE as LOW or score zero. Existing list dialog does not display risk. No miniapp risk consumer exists for these administrator endpoints.

## #93 管理端复核状态

`GET /admin/order/conditionSearch` 的每条记录和 `GET /admin/order/details/{id}` 增加可选的 `decisionStatus`。提交仍用 [#18 原反馈接口](issue18-order-risk.md)。复核人和反馈备注留在后台。

| 读到的记录 | 复核状态 |
| --- | --- |
| 已有人工反馈 | 每单按 `created_at DESC, id DESC` 取最新，返回 `APPROVE`（已通过）、`REJECT`（已驳回）或 `REVIEW`（待观察） |
| 无人工反馈 | 沿用评分记录的复核状态。两者均无决定则返回 `PENDING` |
| 反馈读取失败 | 返回 `null`，详情显示“复核暂不可用”，保留可用的评分与订单 |

缺评分时仍按 #14 返回 `riskLevel: "UNAVAILABLE"`，已收到的人工决定照常显示。单页批量查反馈。旧管理端可忽略新字段，小程序响应不变。沿用已有表和索引，无需迁移。回退时撤回该可选字段和管理端展示，已写入的反馈保留。

`number`/`phone` retain trimmed substring matching; `status` exact matching. `beginTime`/`endTime` are inclusive, using existing parsing/timezone rules. `riskLevel` is trimmed/uppercased, `minRiskScore` inclusive. Both constrain rows at each order's MAX evaluated_at. Separate predicates retain matches across different tied latest rows. Display lookup retains evaluated_at DESC,model_version DESC, so displayed tied model can differ from the model satisfying a filter. No risk tie algorithm changes.

Total/page use the same predicates, sorted order_time DESC,id DESC. Empty page retains matching total; no matches returns total zero and empty records. SQL uses named Mapper XML and bound parameters. A risk filter SQL failure is a failed ApiResult, with no unfiltered retry. Core order/detail SQL and permission failures remain failures. Optional risk read failures alone preserve the core order response.

Rollback: revert the issue14 task commit and deploy backend/admin together; no data migration. Older code restores prior optional failure propagation and unqualified filter SQL. Revert cannot undo existing image-refresh writes; do not run fault probes against original data. See docs/issue14-plan.md for isolated verification.
