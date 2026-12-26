import SwiftUI

@MainActor @Observable
final class Session {
    enum Tab { case journal, atlas, tracks }
    enum Media: Identifiable {
        case photos(Trip, Int)
        case video(String, String)

        var id: String {
            switch self {
            case let .photos(trip, index): "photo-\(trip.id)-\(index)"
            case let .video(path, _): path
            }
        }
    }

    var journal: Journal?
    var tab: Tab = .tracks
    var path = NavigationPath()
    var media: Media?
    var showRoutes = false
    var selectedRoute: Int?
    var failed = false
    var query = ""

    static let directory = Bundle.main.bundleURL.appending(path: "Journal", directoryHint: .isDirectory)

    func load() async {
        guard journal == nil else { return }
        failed = false
        let root = Self.directory
        do {
            journal = try await Task.detached(priority: .userInitiated) {
                try Journal.load(from: root)
            }.value
        } catch {
            failed = true
            print("读取手帖失败 \(error)")
        }
    }
}
