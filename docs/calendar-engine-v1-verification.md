# Calendar Engine V1 Verification Record

验证日期：2026-07-17

结论：**通过**

## 1. 已冻结能力

- 公共契约：`CalendarInput`、`BaziRuleProfile`、`CalendarEngineResult`、`CalculationTrace`、`EvidenceAssessment`、`CalendarFactProvider`；
- 规则集：`standard_bazi_v1`、`midnight_day_v1`；
- 错误契约：10 个稳定错误码和 `CalendarEngineError`；
- 时间模型：纯公历数学、`bigint` 纳秒、IANA 时区、半开区间 `[start, end)`；
- 求解能力：精确时间、近似精度、时间范围、全天未知、DST 空档与重复时段；
- 可验证性：完整 Trace、数据快照、规范化 JSON、确定性 SHA-256 Fingerprint；
- 独立验收：节气与独立太阳黄经实现交叉验证，时区与宿主 ICU 交叉验证；
- 数据隔离：第三方节气和时区数据只通过 `CalendarFactProvider` 进入核心。

## 2. 数据快照

- 引擎：`shicai-calendar@1`；
- 节气数据：`lunar-javascript@1.7.7`；
- 时区库：`moment-timezone@0.6.2`；
- tzdb：`2026b`；
- 规则：`bazi-rules@1`。

## 3. 黄金向量

`fixtures/calendar/` 共冻结 151 条向量、6 个数据文件：

| 文件 | 数量 | 覆盖内容 |
|---|---:|---|
| `fixed-pillars.json` | 60 | 完整六十日循环与固定四柱 |
| `year-boundary.json` | 9 | 立春前、正好、后 |
| `month-boundary.json` | 36 | 十二节的前、正好、后 |
| `day-boundary.json` | 10 | 子初与午夜换日规则 |
| `hour-boundary.json` | 24 | 十二时辰边界 |
| `timezone.json` | 12 | 整点、非整点、秒级历史偏移、DST 空档与重复时间 |

每个文件的 SHA-256 位于 `fixtures/calendar/manifest.json`。验证脚本会检查 schema、文件摘要、数量和重复 ID，测试不会临时重算预期值。

## 4. 自动验证结果

| 检查 | 结果 |
|---|---|
| 黄金数据完整性 | 151 / 151 通过 |
| 独立节气参考 | 132 / 132 通过，最大误差 41.056 秒 |
| 独立时区参考 | 12 个当地时间向量、4 个秒级历史偏移点通过 |
| 历法专项测试 | 6 个文件、25 项测试通过 |
| 完整 Vitest | 45 个文件、244 项测试通过 |
| 历法发布门禁 | 通过 |
| TypeScript `tsc -b --noEmit` | 通过 |
| ESLint | 通过 |
| Structure governance | 通过 |
| Native UI contract | 通过 |
| `git diff --check` | 通过 |

独立参考配置位于 `fixtures/calendar/reference-acceptance.json`，只参与验收，不进入运行时事实层。完整验收口径见 `docs/calendar-engine-v1-acceptance.md`。

## 5. 已知边界

- V1 数据范围为 1900—2100；
- 时间轴是 POSIX 纳秒，不表示闰秒、TAI、UT1 或 TT；
- 节气采用当前固定数据提供器，已通过独立太阳黄经实现的 90 秒阈值验收，但不宣称 JPL 星历级精度；
- 1970 年以前的地区时区事实可能包含 tzdb 的历史推定，结果会降低可信度并给出提示；
- V1 不包含农历输入、真太阳时、五行十神、命理解读或公元前历法；
- 数据包或规则语义升级必须更新版本，不得在现有规则 ID 下静默改变结果。
