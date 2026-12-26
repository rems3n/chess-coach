import SwiftUI

@main
struct ChessCoachApp: App {
    @StateObject private var session = Session()
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            RootView(session: session)
                .preferredColorScheme(session.state?.dark == true ? .dark : .light)
                .onChange(of: phase) { _, next in
                    if next == .active { session.send("refresh") }
                }
        }
    }
}

struct RootView: View {
    @ObservedObject var session: Session
    private let tabs = [
        ("home", "Today", "house"), ("play", "Play", "checkerboard.rectangle"),
        ("analyze", "Review", "magnifyingglass"), ("train", "Train", "graduationcap"),
        ("progress", "Progress", "chart.bar")
    ]
    var body: some View {
        let state = session.state
        let native = state?.game != nil && state?.modal == false
        VStack(spacing: 0) {
            ZStack {
                SharedScreens(web: session.web, hiddenForPlay: native)
                    .opacity(native ? 0 : 1)
                    .allowsHitTesting(!native)
                    .accessibilityHidden(native)
                if let game = state?.game {
                    PlayScreen(session: session, game: game)
                        .id(game.id)
                        .opacity(native ? 1 : 0)
                        .allowsHitTesting(native)
                        .accessibilityHidden(!native)
                }
                if let failure = session.failure {
                    VStack(spacing: 18) {
                        Image(systemName: "wifi.exclamationmark").font(.largeTitle)
                        Text(failure).multilineTextAlignment(.center)
                        Button("Try again") { session.reload() }.buttonStyle(.borderedProminent)
                    }.padding(36).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(uiColor: .systemBackground))
                } else if state == nil {
                    VStack(spacing: 12) {
                        Image("wn").resizable().frame(width: 70, height: 70).padding(8)
                            .background(Color.indigo, in: RoundedRectangle(cornerRadius: 20))
                        Text("Chess Coach").font(.title.bold())
                        ProgressView().padding()
                    }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(uiColor: .systemBackground))
                }
            }
            if let state, !state.modal, !["login","signup","welcome"].contains(state.route) {
                Divider()
                HStack(spacing: 0) {
                    ForEach(tabs, id: \.0) { tab in
                        let active = tab.0 == state.tab
                        Button {
                            session.send("tab",tab.0)
                        } label: {
                            VStack(spacing: 3) {
                                Image(systemName: tab.2).font(.system(size: 19,weight: .medium))
                                Text(tab.1).font(.caption2.weight(.medium)).lineLimit(1)
                            }.frame(maxWidth:.infinity, minHeight: 50).contentShape(Rectangle())
                        }
                        .accessibilityIdentifier("tab-" + tab.0)
                        .accessibilityAddTraits(active ? .isSelected : [])
                        .foregroundStyle(active ? Color.accentColor : .secondary)
                    }
                }
                .padding(.horizontal, 6)
            }
        }
        .overlay(alignment:.top) {
            if native && !session.notice.isEmpty {
                Text(session.notice).font(.callout).padding(12).background(.regularMaterial, in: Capsule()).allowsHitTesting(false)
            }
        }
        .sheet(item: $session.export) { item in SharePGN(file: item.url) }
    }
}
