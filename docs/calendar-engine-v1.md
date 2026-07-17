# Calendar Engine V1 Contract

状态：**Frozen**

契约版本：`calendar-engine-v1`

冻结日期：2026-07-17

## 1. 范围

V1 只负责把公历出生信息转换为一个或多个可验证的四柱候选。支持：

- 1900-01-01 至 2100-12-31；
- IANA 时区；
- 精确到小时、分钟或秒的时间；
- 当地时间范围；
- 出生时间未知；
- 立春换年、十二节换月；
- `standard_bazi_v1` 与 `midnight_day_v1` 两个规则集；
- Trace、EvidenceAssessment、数据版本和 SHA-256 Fingerprint。

V1 不包含农历输入、真太阳时、十神五行、命理解读、数据库或公元前历法。

## 2. 唯一公共契约

类型以 `src/calendar/types.ts` 为唯一来源，稳定入口由 `src/calendar/index.ts` 导出。

冻结的数据结构为：

- `CalendarInput`
- `BaziRuleProfile`
- `CalendarEngineResult`
- `CalculationTrace`
- `EvidenceAssessment`
- `CalendarFactProvider`

V1 内允许增加实现细节，但不得删除字段、改变字段含义或复用已有枚举值表达其他语义。

冻结的纯日期函数为 `isLeapYear`、`daysInMonth`、`civilDateToOrdinal`、`ordinalToCivilDate`、`addDays` 和 `compareDate`。Ordinal 0 固定表示公历 1970-01-01。

## 3. 时间模型

- 内部瞬时值为 `bigint` 纳秒；
- 纪元与 POSIX/Unix epoch 一致；
- 公历数学不依赖宿主环境 `Date`；
- V1 不表示 TAI、UT1、TT 或闰秒；
- 所有范围采用半开区间 `[start, end)`；
- 边界时刻归属下一时段；
- 当地时间重复时保留全部真实瞬时分支；
- 当地时间不存在时返回 `NONEXISTENT_LOCAL_TIME`。

## 4. 规则集

### `standard_bazi_v1`

- 年柱：立春瞬时换年；
- 月柱：十二节瞬时换月；
- 日柱：当地法定时间 23:00 换日；
- 时柱：使用换日后的有效日干；
- 时间基准：出生地法定民用时间。

### `midnight_day_v1`

- 年柱：立春瞬时换年；
- 月柱：十二节瞬时换月；
- 日柱：当地法定时间 00:00 换日；
- 时柱：使用换日后的有效日干；
- 时间基准：出生地法定民用时间。

调用方不得修改规则对象中的任意字段。相同 ID 但内容不同的对象返回 `RULE_PROFILE_INVALID`。

## 5. 错误码

V1 错误统一使用 `CalendarEngineError`，包含 `code`、`message`、`details` 和 `recoverable`。

| Code | 含义 |
|---|---|
| `INVALID_DATE` | 日期格式或日期值无效 |
| `INVALID_TIME` | 时间格式或时间值无效 |
| `INVALID_TIME_RANGE` | 时间范围为空、过长或不可求解 |
| `UNKNOWN_TIME_ZONE` | IANA 时区不存在 |
| `NONEXISTENT_LOCAL_TIME` | 当地时间位于时钟跳变空档 |
| `DATA_PACK_INVALID` | 节气、时区或指纹数据不满足契约 |
| `DATA_OUT_OF_RANGE` | 日期超出 1900—2100 |
| `RULE_PROFILE_INVALID` | 规则 ID 不支持或规则内容被修改 |
| `CANDIDATE_LIMIT_EXCEEDED` | 求解分段超过安全上限 |
| `CRYPTO_UNAVAILABLE` | 环境不能计算 SHA-256 |

`message` 面向用户，可以本地化；程序逻辑只能依赖 `code`。

## 6. 事实提供器

`CalendarFactProvider` 是第三方数据的唯一入口：

```ts
interface CalendarFactProvider {
  getSolarTerms(solarYear: number): SolarTermFact[]
  getTimezoneOffsetCandidates(zoneId: string): number[]
  getTimezoneOffsetSeconds(zoneId: string, instant: EpochNanoseconds): number
  getTimezoneTransitions(zoneId: string, range?: InstantRange): TimezoneTransitionFact[]
  getDataVersion(): EngineSnapshot
  hasTimeZone(zoneId: string): boolean
  listTimeZones(): string[]
}
```

规则层、求解器和测试不得直接读取 `moment-timezone`、节气 JSON 或其他第三方数据。

默认实现使用：

- `lunar-javascript@1.7.7` 提供十二节瞬时；
- `moment-timezone@0.6.2` 和随包 tzdb 提供时区事实。

未来的 JPL 或新版 tzdb 必须通过新 Provider 接入，并产生新的数据版本。

验收层独立于运行时 Provider：使用 `astronomy-engine@2.1.19` 交叉检查十二节太阳黄经，使用宿主 `Intl.DateTimeFormat` / ICU 交叉检查冻结时区向量。参考实现和阈值只作为发布门禁，不得被运行时代码调用。

## 7. Trace

`CalculationTrace` 必须保留：

- 标准化后的 UTC 输入范围；
- 输入、时辰、换日、节气和时区跳变边界；
- 每个半开区间的当地时间和四柱结果。

相同四柱可以在最终候选中合并，但 Trace 不得丢失原始分段。

## 8. Fingerprint

V1 指纹输入固定为：

```text
calendar-fingerprint-v1
+ CalendarInput
+ BaziRuleProfile
+ EngineSnapshot
+ candidates
+ EvidenceAssessment
+ warnings
+ CalculationTrace
```

规范化规则：

- 对象键按 ECMAScript UTF-16 码元字典序排列；
- `undefined` 对象字段省略；
- 数组中的 `undefined` 表示为 `null`；
- 不包含 `createdAt`；
- UTF-8 编码后计算 SHA-256，小写十六进制输出。

同一输入、规则和数据版本必须得到相同指纹。

## 9. 验证资产

冻结向量位于 `fixtures/calendar/`，schema 为 `calendar-golden-v1`。测试运行期间禁止重新生成预期值。

首批向量覆盖：

- 固定四柱与完整六十日循环；
- 立春前一秒、正好、后一秒；
- 十二节边界；
- 23:00、00:00 与全部时辰边界；
- 上海、纽约、加德满都、阿皮亚及非整点时区；
- 夏令时空档和重复时间；
- 两个冻结规则集。

生成脚本只用于人工升级数据包。任何重新生成都必须经过差异审查，不能作为测试步骤运行。

`npm run check:calendar-release` 是 V1 专项发布门禁，必须同时通过黄金数据完整性、独立事实参考和历法专项测试。项目级 `check:release` 必须包含该门禁。

## 10. 兼容策略

- V1 修订只能修复实现，不得静默改变契约；
- 事实数据升级必须修改 `EngineSnapshot`；
- 规则语义变化必须新增规则 ID；
- Fingerprint 结构变化必须新增 fingerprint 版本；
- 农历输入、真太阳时或其他流派进入 V2 或独立扩展包。
