import Foundation
import ShicaiClipboardCore

// Packaging validation only: this target never starts the agent or reads a pasteboard.
do {
    let arguments = CommandLine.arguments
    guard arguments.count == 3, arguments[1] == "--server-url" else { throw ClipboardHelperError.rejected("Usage: ShicaiClipboardConfig --server-url HTTPS_URL") }
    print(try normalizedHelperServer(arguments[2]).absoluteString)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(2)
}