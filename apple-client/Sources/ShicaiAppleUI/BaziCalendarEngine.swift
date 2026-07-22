import Foundation

public struct BaziPillar: Codable, Equatable, Hashable, Sendable {
    public let stem: String
    public let branch: String
    public let text: String
    public let cycleIndex: Int
}

public struct BaziFourPillars: Codable, Equatable, Hashable, Identifiable, Sendable {
    public let year: BaziPillar
    public let month: BaziPillar
    public let day: BaziPillar
    public let hour: BaziPillar

    public var id: String { [year.text, month.text, day.text, hour.text].joined(separator: " ") }
}

public struct BaziCivilDate: Codable, Equatable, Sendable {
    public let year: Int
    public let month: Int
    public let day: Int

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }
}

public struct BaziCivilTime: Codable, Equatable, Sendable {
    public let hour: Int
    public let minute: Int
    public let second: Int

    public init(hour: Int, minute: Int, second: Int = 0) {
        self.hour = hour
        self.minute = minute
        self.second = second
    }
}

public enum BaziDayBoundary: String, CaseIterable, Identifiable, Sendable {
    case ziStartNextDay = "zi_start_next_day"
    case civilMidnight = "civil_midnight"

    public var id: Self { self }
    public var title: String { self == .ziStartNextDay ? "子初换日" : "午夜换日" }
}

public enum BaziCalendarError: LocalizedError {
    case invalidDate
    case invalidTime
    case unsupportedYear
    case unknownTimeZone
    case factsUnavailable

    public var errorDescription: String? {
        switch self {
        case .invalidDate: return "出生日期无效"
        case .invalidTime: return "出生时间无效"
        case .unsupportedYear: return "当前历法数据支持 1900 至 2100 年"
        case .unknownTimeZone: return "未知时区，请输入 IANA 时区名称"
        case .factsUnavailable: return "权威节气事实数据不可用"
        }
    }
}

public final class BaziCalendarEngine: @unchecked Sendable {
    public static let shared = BaziCalendarEngine()

    private let stems = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"]
    private let branches = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"]
    private let monthOrdinal = [
        "立春": 0, "惊蛰": 1, "清明": 2, "立夏": 3, "芒种": 4, "小暑": 5,
        "立秋": 6, "白露": 7, "寒露": 8, "立冬": 9, "大雪": 10, "小寒": 11,
    ]
    private let facts: [SolarTermFact]

    public init(bundle: Bundle? = nil) {
        let resourceBundle = bundle ?? .module
        guard let url = resourceBundle.url(forResource: "calendar-facts-v1", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let pack = try? JSONDecoder().decode(CalendarFactPack.self, from: data) else {
            facts = []
            return
        }
        facts = pack.years.flatMap { year in
            year.terms.map { SolarTermFact(name: $0.name, instant: Date(timeIntervalSince1970: TimeInterval($0.instantEpochSeconds)), solarYear: year.year) }
        }.sorted { $0.instant < $1.instant }
    }

    public func calculate(
        date: BaziCivilDate,
        time: BaziCivilTime?,
        timeZoneIdentifier: String,
        boundary: BaziDayBoundary = .ziStartNextDay
    ) throws -> [BaziFourPillars] {
        guard (1900...2100).contains(date.year) else { throw BaziCalendarError.unsupportedYear }
        guard let timeZone = TimeZone(identifier: timeZoneIdentifier) else { throw BaziCalendarError.unknownTimeZone }
        guard !facts.isEmpty else { throw BaziCalendarError.factsUnavailable }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        guard calendar.date(from: DateComponents(year: date.year, month: date.month, day: date.day)) != nil else {
            throw BaziCalendarError.invalidDate
        }
        let sampleTimes = time.map { [$0] } ?? stride(from: 0, through: 22, by: 2).map { BaziCivilTime(hour: $0, minute: 0) } + [BaziCivilTime(hour: 23, minute: 30)]
        var unique: [String: BaziFourPillars] = [:]
        for sampleTime in sampleTimes {
            guard (0...23).contains(sampleTime.hour), (0...59).contains(sampleTime.minute), (0...59).contains(sampleTime.second) else {
                throw BaziCalendarError.invalidTime
            }
            let components = DateComponents(
                timeZone: timeZone,
                year: date.year,
                month: date.month,
                day: date.day,
                hour: sampleTime.hour,
                minute: sampleTime.minute,
                second: sampleTime.second
            )
            guard let instant = calendar.date(from: components) else { throw BaziCalendarError.invalidTime }
            let value = try pillars(at: instant, timeZone: timeZone, boundary: boundary)
            unique[value.id] = value
        }
        return unique.values.sorted { $0.id < $1.id }
    }

    private func pillars(at instant: Date, timeZone: TimeZone, boundary: BaziDayBoundary) throws -> BaziFourPillars {
        let relevantFacts = facts.filter { (1899...2101).contains($0.solarYear) && $0.instant <= instant }
        guard let liChun = relevantFacts.last(where: { $0.name == "立春" }),
              let currentJie = relevantFacts.last,
              let ordinal = monthOrdinal[currentJie.name] else {
            throw BaziCalendarError.factsUnavailable
        }
        let yearCycle = modulo(liChun.solarYear - 1984, 60)
        let year = pillar(stem: yearCycle % 10, branch: yearCycle % 12, cycle: yearCycle)
        let month = pillar(stem: (yearCycle % 10) * 2 + 2 + ordinal, branch: 2 + ordinal)

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let components = calendar.dateComponents([.year, .month, .day, .hour], from: instant)
        guard let localYear = components.year, let localMonth = components.month,
              let localDay = components.day, let localHour = components.hour else {
            throw BaziCalendarError.invalidDate
        }
        var effective = BaziCivilDate(year: localYear, month: localMonth, day: localDay)
        if boundary == .ziStartNextDay && localHour >= 23 {
            effective = addDay(effective)
        }
        let dayCycle = modulo(epochDay(effective) - epochDay(BaziCivilDate(year: 2000, month: 1, day: 7)), 60)
        let day = pillar(stem: dayCycle % 10, branch: dayCycle % 12, cycle: dayCycle)
        let hourBranch = ((localHour + 1) % 24) / 2
        let hour = pillar(stem: (dayCycle % 10) * 2 + hourBranch, branch: hourBranch)
        return BaziFourPillars(year: year, month: month, day: day, hour: hour)
    }

    private func pillar(stem: Int, branch: Int, cycle: Int? = nil) -> BaziPillar {
        let stemIndex = modulo(stem, 10)
        let branchIndex = modulo(branch, 12)
        let cycleIndex = cycle ?? (0..<60).first { $0 % 10 == stemIndex && $0 % 12 == branchIndex } ?? 0
        return BaziPillar(
            stem: stems[stemIndex],
            branch: branches[branchIndex],
            text: stems[stemIndex] + branches[branchIndex],
            cycleIndex: cycleIndex
        )
    }

    private func addDay(_ date: BaziCivilDate) -> BaziCivilDate {
        civilDate(epochDay: epochDay(date) + 1)
    }

    private func epochDay(_ date: BaziCivilDate) -> Int {
        var year = date.year
        if date.month <= 2 { year -= 1 }
        let era = floorDivision(year, 400)
        let yearOfEra = year - era * 400
        let shiftedMonth = date.month + (date.month > 2 ? -3 : 9)
        let dayOfYear = (153 * shiftedMonth + 2) / 5 + date.day - 1
        let dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear
        return era * 146_097 + dayOfEra - 719_468
    }

    private func civilDate(epochDay: Int) -> BaziCivilDate {
        let z = epochDay + 719_468
        let era = floorDivision(z, 146_097)
        let dayOfEra = z - era * 146_097
        let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36_524 - dayOfEra / 146_096) / 365
        var year = yearOfEra + era * 400
        let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
        let shiftedMonth = (5 * dayOfYear + 2) / 153
        let day = dayOfYear - (153 * shiftedMonth + 2) / 5 + 1
        let month = shiftedMonth + (shiftedMonth < 10 ? 3 : -9)
        if month <= 2 { year += 1 }
        return BaziCivilDate(year: year, month: month, day: day)
    }

    private func floorDivision(_ value: Int, _ divisor: Int) -> Int {
        let quotient = value / divisor
        return value < 0 && value % divisor != 0 ? quotient - 1 : quotient
    }

    private func modulo(_ value: Int, _ divisor: Int) -> Int {
        ((value % divisor) + divisor) % divisor
    }
}

private struct CalendarFactPack: Decodable {
    let years: [CalendarFactYear]
}

private struct CalendarFactYear: Decodable {
    let year: Int
    let terms: [CalendarFactTerm]
}

private struct CalendarFactTerm: Decodable {
    let name: String
    let instantEpochSeconds: Int64
}

private struct SolarTermFact {
    let name: String
    let instant: Date
    let solarYear: Int
}
