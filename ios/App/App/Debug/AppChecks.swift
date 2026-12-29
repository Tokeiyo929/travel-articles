#if DEBUG
import SwiftUI
import ImageIO
import AVFoundation

@MainActor
enum AppChecks {
    static var started = false

    static func run(_ session: Session) async {
        let args = ProcessInfo.processInfo.arguments
        let smoke = args.contains("-autoSmoke")
        guard !started, smoke || args.contains("-autoTest") else { return }
        started = true
        let directory = FileManager.default.temporaryDirectory.appending(path: smoke ? "smoke" : "check")
        func write(_ name: String, _ text: String) throws {
            try text.write(to: directory.appending(path: name), atomically: true, encoding: .utf8)
        }
        func capture(_ name: String) async throws {
            try await Task.sleep(for: .seconds(name == "map" ? 4 : 1.2))
            try write("now-" + name, "ready")
            for _ in 0..<120 {
                if FileManager.default.fileExists(atPath: directory.appending(path: "ack-" + name).path) {
                    return
                }
                try await Task.sleep(for: .milliseconds(250))
            }
            throw CocoaError(.fileReadUnknown)
        }
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            guard let book = session.journal, let trip = book.trips.first,
                  let movie = book.trips.flatMap(\.blocks).first(where: { $0.kind == .video }),
                  let path = movie.path, !trip.photos.isEmpty else { throw CocoaError(.fileReadCorruptFile) }
            guard session.tab == .tracks, !TrackRecorder.shared.isTracking else {
                throw TrackError(message: "测试启动应打开轨迹页且不采集真实定位")
            }
            if smoke {
                TrackRecorder.shared.simulateWalk()
                guard TrackRecorder.shared.motion.reading?.mode == .walking else {
                    throw TrackError(message: "模拟步行状态错误")
                }
                // This launch has no source fixtures or network access.
                for key in [trip.cover, trip.photos[0].path, path] {
                    _ = try await MediaStore.shared.file(key)
                }
                try await capture("tracks")
                session.path.append(TrackDestination.days)
                try await capture("track-days")
                session.path.append(TrackDestination.day(TrackStore.todayString()))
                try await capture("track-day")
                session.path = NavigationPath()
                session.tab = .journal
                try await capture("library")
                session.query = "东京"
                try await capture("search")
                session.query = ""
                session.path = NavigationPath([trip.id])
                try await capture("reader")
                session.media = .photos(trip, 0)
                try await capture("gallery")
                session.media = nil
                try await Task.sleep(for: .seconds(1))
                session.media = .video(path, movie.text)
                try await capture("movie")
                session.media = nil
                try await Task.sleep(for: .seconds(1))
                session.path = NavigationPath()
                session.tab = .atlas
                try await capture("map")
                session.showRoutes = true
                try await capture("journeys")
                session.showRoutes = false
                session.selectedRoute = book.routes.first?.id
                try await capture("route")
            } else {
                try await TrackChecks.run()
                let geometry = AtlasGeometry(book)
                guard !geometry.overview.isNull, geometry.routes.count == book.routes.count else {
                    throw CocoaError(.fileReadCorruptFile)
                }
                var images = Set<String>()
                for note in book.trips {
                    images.insert(note.cover)
                    images.formUnion(note.photos.map(\.path))
                    images.formUnion(note.blocks.compactMap(\.poster))
                    for key in note.blocks.compactMap(\.path) {
                        let file = try await MediaStore.shared.file(key)
                        let asset = AVURLAsset(url: file)
                        guard try await asset.load(.isPlayable) else { throw CocoaError(.fileReadCorruptFile) }
                    }
                }
                for file in images {
                    let url = try await MediaStore.shared.file(file)
                    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                          CGImageSourceGetCount(source) > 0 else { throw CocoaError(.fileReadCorruptFile) }
                }
                try write("result.txt", "\(images.count) images, \(book.trips.count) trips, atlas sync passed")
            }
            try write("done.txt", "PASS")
        } catch {
            try? write("done.txt", "FAIL \(error)")
        }
    }
}
#endif
