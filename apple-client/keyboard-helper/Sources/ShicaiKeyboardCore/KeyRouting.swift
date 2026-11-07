import Foundation

public struct KeyModifiers: OptionSet {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static let command = KeyModifiers(rawValue: 1)
    public static let shift = KeyModifiers(rawValue: 2)
    public static let control = KeyModifiers(rawValue: 4)
    public static let option = KeyModifiers(rawValue: 8)
    public static let function = KeyModifiers(rawValue: 16)
}

public enum KeyCommand: Equatable { case next, undo, togglePause }
public enum KeyDecision: Equatable { case pass, consume(KeyCommand?) }

public struct KeyRouting {
    public var digit = 1
    public var captureDigit = false
    public var shortcutsEnabled = false
    private var consumedKeys: Set<UInt16> = []

    public init() {}

    // Physical digit positions avoid interpreting IME text or collecting typed characters.
    public static let topRow: [UInt16] = [29, 18, 19, 20, 21, 23, 22, 26, 28, 25]
    public static let numberPad: [UInt16] = [82, 83, 84, 85, 86, 87, 88, 89, 91, 92]

    public mutating func route(code: UInt16, down: Bool, repeated: Bool, modifiers: KeyModifiers) -> KeyDecision {
        if !down { return consumedKeys.remove(code) == nil ? .pass : .consume(nil) }
        if consumedKeys.contains(code) { return .consume(nil) }
        guard !repeated else { return .pass }
        var command: KeyCommand?
        if shortcutsEnabled && modifiers == [.command, .shift] {
            switch code {
            case Self.topRow[1], Self.numberPad[1]: command = .next
            case Self.topRow[2], Self.numberPad[2]: command = .undo
            case Self.topRow[0], Self.numberPad[0]: command = .togglePause
            default: break
            }
        } else if captureDigit && modifiers.isEmpty && (0...9).contains(digit)
                    && (code == Self.topRow[digit] || code == Self.numberPad[digit]) {
            command = .next
        }
        guard let command else { return .pass }
        // Keep swallowing the matching key-up, even if a pause happened while the key was held.
        consumedKeys.insert(code)
        return .consume(command)
    }

    public mutating func reset() { consumedKeys.removeAll() }
}