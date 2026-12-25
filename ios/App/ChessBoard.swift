import SwiftUI

struct ChessBoard: View {
    let game: Game
    let play: (String) -> Void
    @State private var selected: String?
    @State private var promotions: [String] = []
    @GestureState private var drag: DragGesture.Value?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geometry in
            let unit = min(geometry.size.width, geometry.size.height) / 8
            let source = drag.flatMap { index($0.startLocation, unit) }.map(game.square)
            let moving = source.flatMap { canSelect($0) ? $0 : nil }
            let origin = moving ?? selected
            ZStack(alignment: .topLeading) {
                ForEach(0..<64, id: \.self) { i in
                    let sq = game.square(i)
                    let piece = game.pieces[sq]
                    let target = origin.map { !game.candidates($0, sq).isEmpty } ?? false
                    ZStack {
                        tile(i, sq, origin)
                        if let piece {
                            Image(piece).resizable().scaledToFit().padding(unit * 0.035)
                                .opacity(sq == moving ? 0.23 : 1)
                        }
                        if target {
                            if piece == nil {
                                Circle().fill(.black.opacity(0.23)).frame(width: unit * 0.3)
                            } else {
                                Circle().strokeBorder(.black.opacity(0.23), lineWidth: unit * 0.09)
                            }
                        }
                        if i % 8 == 0 || i / 8 == 7 {
                            labels(i, sq, unit)
                        }
                    }
                    .frame(width: unit, height: unit)
                    .position(x: (CGFloat(i % 8) + 0.5) * unit, y: (CGFloat(i / 8) + 0.5) * unit)
                    .accessibilityElement(children: .ignore)
                    .accessibilityIdentifier("square-" + sq)
                    .accessibilityLabel(sq + ", " + Game.pieceName(piece) + (target ? ", legal destination" : ""))
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { select(sq) }
                }
                if let moving, let drag, let code = game.pieces[moving] {
                    Image(code).resizable().frame(width: unit * 1.22, height: unit * 1.22)
                        .shadow(radius: 4, y: 3).position(drag.location).allowsHitTesting(false)
                }
            }
            .frame(width: unit * 8, height: unit * 8)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .updating($drag) { value, state, _ in
                    if hypot(value.translation.width, value.translation.height) > 6 { state = value }
                }
                .onEnded { value in
                    guard let a = index(value.startLocation, unit), let b = index(value.location, unit) else {
                        selected = nil
                        return
                    }
                    if a != b {
                        guard canSelect(game.square(a)) else { selected = nil; return }
                        selected = game.square(a)
                    }
                    select(game.square(b))
                })
        }
        .aspectRatio(1, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .animation(reduceMotion ? nil : .easeOut(duration: 0.13), value: game.last)
        .onChange(of: game.key) { _, _ in selected = nil; promotions = [] }
        .onChange(of: game.orientation) { _, _ in selected = nil }
        .confirmationDialog("Promote pawn", isPresented: Binding(get: { !promotions.isEmpty }, set: { if !$0 { promotions = [] } }), titleVisibility: .visible) {
            ForEach(promotions, id: \.self) { move in
                Button((Game.names[move.last ?? "q"] ?? "queen").capitalized) { play(move) }
            }
        }
    }

    private func index(_ point: CGPoint, _ unit: CGFloat) -> Int? {
        guard unit > 0, point.x >= 0, point.x < 8 * unit, point.y >= 0, point.y < 8 * unit else { return nil }
        return Int(point.y / unit) * 8 + Int(point.x / unit)
    }

    private func canSelect(_ sq: String) -> Bool { game.legal.contains { $0.hasPrefix(sq) } }

    private func select(_ sq: String) {
        if let selected {
            let matches = game.candidates(selected, sq)
            if matches.count > 1 { promotions = matches; self.selected = nil; return }
            if let move = matches.first { self.selected = nil; play(move); return }
        }
        selected = selected != sq && canSelect(sq) ? sq : nil
        if selected != nil { UISelectionFeedbackGenerator().selectionChanged() }
    }

    private func tile(_ i: Int, _ square: String, _ origin: String?) -> Color {
        if game.checked == square { return Color(red: 1, green: 0.42, blue: 0.38) }
        if square == origin { return Color(red: 0.52, green: 0.78, blue: 0.97) }
        if let last = game.last, last.prefix(2) == square || last.dropFirst(2).prefix(2) == square {
            return Color(red: 0.99, green: 0.84, blue: 0.42)
        }
        return (i / 8 + i % 8).isMultiple(of: 2)
            ? Color(red: 0.93, green: 0.95, blue: 0.98)
            : Color(red: 0.47, green: 0.58, blue: 0.74)
    }

    private func labels(_ i: Int, _ sq: String, _ unit: CGFloat) -> some View {
        ZStack {
            if i % 8 == 0 { Text(String(sq.suffix(1))).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) }
            if i / 8 == 7 { Text(String(sq.prefix(1))).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing) }
        }
        .padding(2).font(.system(size: unit * 0.20, weight: .bold)).foregroundStyle(Color.black.opacity(0.65))
    }
}
