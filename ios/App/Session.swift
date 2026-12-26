import SwiftUI
import WebKit

struct Export: Identifiable {
    let id = UUID()
    let url: URL
}

@MainActor
final class Session: NSObject, ObservableObject, WKNavigationDelegate, WKScriptMessageHandler {
    @Published var state: SessionState?
    @Published var failure: String?
    @Published var notice = ""
    @Published var export: Export?
    private var noticeTask: Task<Void, Never>?
    private var timeout: Task<Void, Never>?
    private let origin: URL
    let web: WKWebView

    override init() {
        var address = "https://chess-coach-production-9d56.up.railway.app/#/home"
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--local-test") {
            address = "http://localhost:3000/#/home"
        }
        #endif
        origin = URL(string: address)!
        let configuration = WKWebViewConfiguration()
        #if DEBUG && targetEnvironment(simulator)
        // Keep local UI runs independent of each other and of real saved games.
        configuration.websiteDataStore = address.hasPrefix("http://localhost:") ? .nonPersistent() : .default()
        #else
        configuration.websiteDataStore = .default()
        #endif
        configuration.applicationNameForUserAgent = "ChessCoach-iPhone/1"
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        web.configuration.userContentController.add(WeakReceiver(self), name: "chessCoach")
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.keyboardDismissMode = .interactive
        web.isOpaque = false
        reload()
    }

    func reload() {
        failure = nil
        state = nil
        web.load(URLRequest(url: web.url.flatMap { trusted($0) ? $0 : nil } ?? origin,
                            cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 35))
    }

    func send(_ action: String, _ value: Any = "") {
        guard let state, let url = web.url, trusted(url) else { return }
        let command: [String: Any] = ["action":action, "value":value, "key":state.game?.key ?? ""]
        // WebKit serializes arguments, including free text, separately from JavaScript.
        web.callAsyncJavaScript("await window.chessCoachV1(command); return true;",
                                arguments: ["command":command], in: nil, in: .page) { [weak self] result in
            if case .failure = result { self?.notify("The action did not finish. Check your connection.") }
        }
    }

    func notify(_ text: String) {
        noticeTask?.cancel()
        notice = text
        noticeTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { self?.notice = "" }
        }
    }

    private func trusted(_ url: URL) -> Bool {
        url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, trusted(url),
              let body = message.body as? String,
              let event = try? JSONDecoder().decode(Event.self, from: Data(body.utf8)), event.version == 1 else { return }
        switch event.type {
        case "state":
            guard let update = event.state else { return }
            timeout?.cancel()
            failure = nil
            if let old = state?.game, let game = update.game, game.id == old.id,
               game.moves.count > old.moves.count {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            state = update
        case "notice":
            if let text = event.text, !text.isEmpty { notify(text) }
        case "pgn":
            guard let text = event.text, !text.isEmpty, export == nil else { return }
            do {
                let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                let file = directory.appendingPathComponent("Chess-Coach.pgn")
                try Data(text.utf8).write(to: file, options: .atomic)
                export = Export(url: file)
            } catch { notify("Could not prepare your PGN file.") }
        default: break
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if trusted(url), action.targetFrame?.isMainFrame == true {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated && url.scheme == "https" &&
            ["lichess.org", "database.lichess.org", "www.chess.com", "chess.com"].contains(url.host ?? "") {
            UIApplication.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        state = nil
        timeout?.cancel()
        timeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(45))
            guard !Task.isCancelled, self?.state == nil else { return }
            self?.failure = "Chess Coach is taking longer than expected. Check your connection and try again."
        }
    }

    private func loadFailed(_ error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        timeout?.cancel()
        failure = "Connect to the internet to open your board and reach the chess engines."
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loadFailed(error)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loadFailed(error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { reload() }
}

@MainActor private final class WeakReceiver: NSObject, WKScriptMessageHandler {
    weak var owner: Session?
    init(_ owner: Session) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.userContentController(controller, didReceive: message)
    }
}

struct SharedScreens: UIViewRepresentable {
    let web: WKWebView
    let hiddenForPlay: Bool
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ uiView: WKWebView, context: Context) {
        uiView.accessibilityElementsHidden = hiddenForPlay
    }
}

struct SharePGN: UIViewControllerRepresentable {
    let file: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _,_,_,_ in
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
        }
        return sheet
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
