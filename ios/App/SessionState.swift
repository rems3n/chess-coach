import Foundation

struct Event: Decodable {
    let version: Int
    let type: String
    let state: SessionState?
    let text: String?
}

struct SessionState: Decodable {
    let route, tab: String
    let modal, dark: Bool
    let game: Game?
}

struct Message: Decodable {
    let role, text: String
    let move: String?
    let error, pending, retry: Bool
}

struct Level: Decodable {
    let mode, label: String
}

// Display model only. Legal moves, clock snapshots and coach decisions come
// from the same session as browser play, including games from custom FENs.
struct Game: Decodable {
    let id, key, type, side, orientation, turn, control, opponent, status, mode: String
    let white, black, anchor: Double
    let paused, silent, problem, canUndo, pauseOnError, takebacks: Bool
    let last, result, checked: String?
    let pieces: [String:String]
    let legal, moves: [String]
    let messages: [Message]
    let levels: [Level]

    func square(_ i: Int) -> String {
        let index = orientation == "w" ? i : 63 - i
        return String(UnicodeScalar(97 + index % 8)!) + String(8 - index / 8)
    }

    func candidates(_ source: String, _ target: String) -> [String] {
        legal.filter { $0.hasPrefix(source + target) }
    }

    func clock(_ color: String, at now: Date) -> String {
        guard control != "0" else { return "Untimed" }
        let elapsed = turn == color && anchor > 0 ? max(0, now.timeIntervalSince1970 * 1000 - anchor) : 0
        let seconds = Int(ceil(max(0, (color == "w" ? white : black) - elapsed) / 1000))
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }

    static func pieceName(_ code: String?) -> String {
        guard let code, let piece = code.last else { return "empty" }
        return (code.first == "w" ? "White " : "Black ") + (names[piece] ?? "")
    }
    static let names: [Character:String] = ["p":"pawn","r":"rook","n":"knight","b":"bishop","q":"queen","k":"king"]
}
