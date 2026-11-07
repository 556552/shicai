import Foundation
import ShicaiKeyboardCore

do {
    guard CommandLine.arguments.count == 2 else { throw HelperError.invalidURL }
    print(try ServiceAddress.parse(CommandLine.arguments[1]).absoluteString)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(2)
}