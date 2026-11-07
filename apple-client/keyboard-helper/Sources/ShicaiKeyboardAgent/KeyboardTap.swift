import AppKit
import ApplicationServices
import Carbon
import ShicaiKeyboardCore

final class KeyboardTap {
    var onCommand: ((KeyCommand) -> Void)?
    var onFault: ((String) -> Void)?
    var routing = KeyRouting()
    private var port: CFMachPort?
    private var source: CFRunLoopSource?
    private var faulted = false

    var installed: Bool { port != nil && !faulted }
    var secureInput: Bool { IsSecureEventInputEnabled() }
    var authorized: Bool { AXIsProcessTrusted() && CGPreflightListenEventAccess() }

    func requestPermission() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
        _ = CGRequestListenEventAccess()
    }

    func start() throws {
        guard !secureInput else { throw HelperError.service("当前有安全输入窗口，请离开密码输入框后手动恢复。") }
        guard authorized else { throw HelperError.service("请在系统设置中授权辅助功能与输入监控，然后手动开启。") }
        if installed { routing.shortcutsEnabled = true; return }
        stop()
        let mask = (1 << CGEventType.keyDown.rawValue) | (1 << CGEventType.keyUp.rawValue)
        guard let created = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
                                             eventsOfInterest: CGEventMask(mask), callback: { _, type, event, context in
            guard let context else { return Unmanaged.passUnretained(event) }
            return Unmanaged<KeyboardTap>.fromOpaque(context).takeUnretainedValue().receive(type, event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque()) else {
            throw HelperError.service("系统未允许键盘监听，请检查权限，必要时退出并重新打开助手。")
        }
        port = created
        source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, created, 0)
        if let source { CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes) }
        faulted = false
        routing.shortcutsEnabled = true
        CGEvent.tapEnable(tap: created, enable: true)
    }

    func stop() {
        routing.captureDigit = false
        routing.shortcutsEnabled = false
        routing.reset()
        if let port { CGEvent.tapEnable(tap: port, enable: false); CFMachPortInvalidate(port) }
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        source = nil
        port = nil
        faulted = false
    }

    func checkHealth() {
        guard installed else { return }
        if secureInput { fail("检测到系统安全输入，已暂停；退出密码输入后请手动恢复。") }
        else if !authorized { fail("键盘权限已撤销，已恢复普通输入。请重新授权后手动开启。") }
        else if let port, !CGEvent.tapIsEnabled(tap: port) { fail("系统已停用键盘监听，请检查后手动恢复。") }
    }

    private func fail(_ reason: String) {
        routing.captureDigit = false
        routing.shortcutsEnabled = false
        guard !faulted else { return }
        faulted = true
        onFault?(reason)
    }

    private func receive(_ type: CGEventType, _ event: CGEvent) -> Unmanaged<CGEvent>? {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            // Never silently re-enable a system-disabled tap: ordinary typing must recover first.
            fail("系统暂停了键盘监听，已恢复普通输入。请在菜单中手动恢复。")
            return Unmanaged.passUnretained(event)
        }
        if secureInput { fail("检测到安全输入，已暂停。退出密码输入后请手动恢复。") }
        if faulted { return Unmanaged.passUnretained(event) }
        var modifiers: KeyModifiers = []
        let flags = event.flags
        if flags.contains(.maskCommand) { modifiers.insert(.command) }
        if flags.contains(.maskShift) { modifiers.insert(.shift) }
        if flags.contains(.maskControl) { modifiers.insert(.control) }
        if flags.contains(.maskAlternate) { modifiers.insert(.option) }
        if flags.contains(.maskSecondaryFn) { modifiers.insert(.function) }
        let decision = routing.route(code: UInt16(event.getIntegerValueField(.keyboardEventKeycode)), down: type == .keyDown,
                                     repeated: event.getIntegerValueField(.keyboardEventAutorepeat) != 0, modifiers: modifiers)
        switch decision {
        case .pass: return Unmanaged.passUnretained(event)
        case .consume(let command):
            if command == .togglePause { routing.captureDigit = false }
            if let command { onCommand?(command) }
            return nil
        }
    }
}