import SwiftUI

struct PlayScreen: View {
    @ObservedObject var session: Session
    let game: Game
    @State private var draft = ""
    @State private var movesVisible = false
    @State private var settings = false
    @State private var resign = false
    @FocusState private var composing: Bool
    private var showHistory: Bool { game.silent || movesVisible }

    var body: some View {
        GeometryReader { proxy in
            let width = max(0, proxy.size.width - 24)
            let height = proxy.size.height
            let boardSize = min(width, max(146, height - 335))
            VStack(spacing: 6) {
                if !composing {
                    header
                    player(game.orientation == "w" ? "b" : "w")
                    ChessBoard(game: game) { session.send("move", $0) }
                        .frame(width: boardSize, height: boardSize)
                    player(game.orientation)
                    controls
                    Divider()
                }
                if showHistory { history } else { conversation }
            }
            .padding(.horizontal, 12)
            .frame(width: proxy.size.width, height: height, alignment: .top)
        }
        .sheet(isPresented: $settings) { coachSettings }
        .confirmationDialog("Resign this game?", isPresented: $resign, titleVisibility: .visible) {
            Button("Resign", role: .destructive) { session.send("resign") }
        }
        .onChange(of: game.messages.count) { _, _ in
            if game.messages.last?.retry == true { movesVisible = false }
        }
    }

    private var header: some View {
        HStack {
            Text(game.type == "match" ? "Match" : "Practice").font(.title2.bold())
            if game.control != "0" { Text(game.control).font(.caption.bold()).padding(5).background(.quaternary, in: Capsule()) }
            Spacer()
            Button("New game") { session.send("setup") }
                .font(.subheadline.bold()).buttonStyle(.borderedProminent).accessibilityIdentifier("new-game")
            Menu {
                Button("Flip board",systemImage:"arrow.up.arrow.down") { session.send("flip") }
                Button("Enter move",systemImage:"keyboard") { session.send("notation") }.disabled(game.legal.isEmpty)
                if !game.silent {
                    Button("Coach settings",systemImage:"slider.horizontal.3") { settings = true }
                }
                Button("Bookmark position",systemImage:"bookmark") { session.send("mark") }.disabled(game.result != nil)
                Button("Share PGN",systemImage:"square.and.arrow.up") { session.send("share") }
                Button("Switch appearance",systemImage:"circle.lefthalf.filled") { session.send("appearance") }
                Button("Profile",systemImage:"person.crop.circle") { session.send("tab","profile") }
                if game.result == nil {
                    Button("Resign",systemImage:"flag",role:.destructive) { resign = true }
                }
            } label: { Image(systemName:"ellipsis.circle").font(.title2).frame(width: 38, height: 44) }
            .accessibilityLabel("Game options")
        }.lineLimit(1).minimumScaleFactor(0.7)
    }

    private func player(_ color: String) -> some View {
        HStack(spacing: 7) {
            Circle().fill(color == "w" ? Color.white : Color.black)
                .overlay(Circle().stroke(Color.secondary, lineWidth: 1)).frame(width: 13,height: 13)
            Text(color == game.side ? "You" : game.opponent).font(.subheadline.bold())
            if game.turn == color && game.result == nil {
                Text(game.status).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 2)
            TimelineView(.periodic(from:.now,by: 0.25)) { context in
                Text(game.clock(color,at:context.date)).font(.subheadline.monospacedDigit().bold())
                    .padding(.horizontal,9).padding(.vertical,5)
                    .background(game.turn == color && game.result == nil ? Color.accentColor.opacity(0.16) : Color.secondary.opacity(0.10),in:RoundedRectangle(cornerRadius:8))
            }
        }.lineLimit(1).minimumScaleFactor(0.7)
    }

    private var controls: some View {
        HStack(spacing: 8) {
            if game.result != nil {
                Text(game.status).font(.subheadline.bold()).lineLimit(2)
                Spacer()
                if !game.moves.isEmpty { Button("Review") { session.send("postgame") } }
            } else if game.problem {
                Button("Retry opponent move") { session.send("retryReply") }
            } else {
                if !game.silent {
                    Button { session.send("undo") } label: { Image(systemName:"arrow.uturn.backward").frame(width:38,height:42) }
                        .disabled(!game.canUndo).accessibilityLabel("Undo move")
                    Button { session.send("pause") } label: {
                        Image(systemName:game.paused ? "play.fill" : "pause.fill").frame(width:38,height:42)
                    }.accessibilityLabel(game.paused ? "Resume" : "Pause")
                    Spacer(minLength:0)
                    Button { settings = true } label: {
                        Label(game.levels.first { $0.mode == game.mode }?.label ?? "On request",systemImage:"slider.horizontal.3")
                            .font(.caption.bold())
                    }.accessibilityIdentifier("coach-settings")
                } else {
                    Text("Silent match").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength:0)
            if !game.silent {
                Button(movesVisible ? "Coach" : "Moves") { movesVisible.toggle() }.font(.subheadline.bold())
            } else {
                Button("Flip") { session.send("flip") }
            }
        }.frame(minHeight: 42).lineLimit(1).minimumScaleFactor(0.7)
    }

    private var history: some View {
        ScrollViewReader { scroll in
            ScrollView {
                Text(game.moves.isEmpty ? "No moves yet" : game.moves.joined(separator:"   "))
                    .font(.body.monospaced()).lineSpacing(8).frame(maxWidth:.infinity,alignment:.leading)
                    .padding(.vertical,10)
                Color.clear.frame(height:1).id("tail")
            }
            .onAppear { scroll.scrollTo("tail") }
            .onChange(of: game.moves.count) { _,_ in scroll.scrollTo("tail") }
        }
    }

    private var conversation: some View {
        VStack(spacing: 5) {
            if composing {
                HStack {
                    Text("Board coach").font(.headline)
                    Spacer()
                    Button("Show board") { composing = false }
                }.padding(.vertical, 8)
            }
            ScrollViewReader { scroll in
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:8) {
                        if game.messages.isEmpty {
                            Text("Play a move or ask about the position.").foregroundStyle(.secondary).font(.subheadline)
                        }
                        ForEach(Array(game.messages.enumerated()),id: \.offset) { _, message in
                            bubble(message)
                        }
                        Color.clear.frame(height:1).id("bottom")
                    }
                }
                .scrollDismissesKeyboard(.interactively)
                .onAppear { scroll.scrollTo("bottom",anchor:.bottom) }
                .onChange(of: game.messages.count) { _,_ in scroll.scrollTo("bottom",anchor:.bottom) }
                .onChange(of: game.messages.last?.text) { _,_ in scroll.scrollTo("bottom",anchor:.bottom) }
                .onChange(of: composing) { _,_ in scroll.scrollTo("bottom",anchor:.bottom) }
            }
            HStack {
                TextField("Ask about this position",text:$draft,axis:.vertical)
                    .lineLimit(1...3).focused($composing).textInputAutocapitalization(.sentences)
                    .accessibilityIdentifier("coach-input")
                Button {
                    let text = draft.trimmingCharacters(in:.whitespacesAndNewlines)
                    guard !text.isEmpty else { return }
                    session.send("ask",text)
                    draft = ""
                    composing = false
                } label: { Image(systemName:"arrow.up.circle.fill").font(.title).frame(width:38,height:42) }
                .disabled(draft.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || draft.count > 500)
                .accessibilityLabel("Send question")
            }.padding(.leading,12).padding(.trailing,3)
                .background(Color(uiColor:.secondarySystemBackground),in:RoundedRectangle(cornerRadius:18))
            if draft.count > 500 { Text("Please keep your question under 500 characters.").font(.caption) }
        }.padding(.vertical,4)
    }

    private func bubble(_ item: Message) -> some View {
        let mine = item.role == "user"
        let shade = item.error ? Color.orange.opacity(0.17) : Color(uiColor:.secondarySystemBackground)
        return VStack(alignment:.leading,spacing:4) {
            if let label = item.move {
                Text(label).font(.caption.bold()).foregroundStyle(Color.accentColor)
                    .accessibilityIdentifier("coach-move-" + label)
            }
            Text(item.text).font(.subheadline).textSelection(.enabled).fixedSize(horizontal:false,vertical:true)
            if item.retry { Button("Try again") { session.send("undo") }.buttonStyle(.bordered) }
        }
        .padding(10).foregroundStyle(mine ? Color.white : Color.primary)
        .background(mine ? Color.indigo : shade,in:RoundedRectangle(cornerRadius:15))
        .frame(maxWidth:.infinity,alignment:mine ? .trailing : .leading)
    }

    private var coachSettings: some View {
        NavigationStack {
            Form {
                Section("Coach involvement") {
                    ForEach(game.levels, id: \.mode) { level in modeButton(level.mode, level.label) }
                    modeButton("ask_only","Only when asked")
                }
                Section {
                    Toggle("Pause on flagged errors",isOn: Binding(get:{game.pauseOnError},set:{session.send("pauseOnError",$0)}))
                        .disabled(game.mode == "ask_only")
                    Toggle("Allow takebacks",isOn:Binding(get:{game.takebacks},set:{session.send("allowTakebacks",$0)}))
                }
            }.navigationTitle("Coach settings").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Done") { settings = false } }
        }
    }

    private func modeButton(_ code: String, _ label: String) -> some View {
        Button { session.send("mode",code) } label: {
            HStack {
                Text(label).foregroundStyle(Color.primary)
                Spacer()
                if game.mode == code { Image(systemName:"checkmark") }
            }
        }.accessibilityIdentifier("mode-" + code)
    }
}
