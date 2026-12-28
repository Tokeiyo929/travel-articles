import Foundation
import CryptoKit

/// Cache the original file by content, independent of the short-lived COS signature.
actor MediaStore {
    static let shared = MediaStore()
    private let directory = URL.cachesDirectory.appending(path: TrackAPI.testing ? "TestJournalMedia" : "JournalMedia")
    private var loading: [String: Task<URL, Error>] = [:]
    private var verified = Set<String>()

    func file(_ key: String) async throws -> URL {
        guard key.wholeMatch(of: #/[0-9a-f]{64}\.(jpg|jpeg|png|webp|mp4)/#) != nil else {
            throw URLError(.badURL)
        }
        if let task = loading[key] { return try await task.value }
        let manager = FileManager.default
        let target = directory.appending(path: key)
        if manager.fileExists(atPath: target.path) {
            if verified.contains(key) || Self.matches(target, key) {
                verified.insert(key)
                return target
            }
            try manager.removeItem(at: target)
        }
        verified.remove(key)
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        let task = Task {
            let temporary = try await Self.download(key)
            defer { try? manager.removeItem(at: temporary) }
            guard Self.matches(temporary, key) else { throw URLError(.cannotDecodeContentData) }
            try manager.moveItem(at: temporary, to: target)
            return target
        }
        loading[key] = task
        defer { loading[key] = nil }
        let url = try await task.value
        verified.insert(key)
        return url
    }

    private static func matches(_ url: URL, _ key: String) -> Bool {
        guard let bytes = try? Data(contentsOf: url, options: .mappedIfSafe) else { return false }
        return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined() == key.prefix(64)
    }

    private static func download(_ key: String) async throws -> URL {
        #if DEBUG
        if TrackAPI.testing {
            // The second simulator launch must work entirely from the on-disk cache.
            guard ProcessInfo.processInfo.arguments.contains("-autoTest") else {
                throw URLError(.notConnectedToInternet)
            }
            let tmp = FileManager.default.temporaryDirectory
            let copy = tmp.appending(path: UUID().uuidString)
            try FileManager.default.copyItem(at: tmp.appending(path: "MediaFixtures/" + key), to: copy)
            return copy
        }
        #endif
        guard TrackAPI.signedIn else { throw URLError(.userAuthenticationRequired) }
        let reply = try await TrackAPI.request("/api/journal/media/" + key)
        guard let address = reply["url"] as? String, let url = URL(string: address),
              url.scheme == "https", url.host?.hasSuffix(".myqcloud.com") == true,
              url.path == "/journal/" + key else { throw URLError(.badServerResponse) }
        // Never forward the owner session to COS.
        let (file, response) = try await URLSession.shared.download(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            try? FileManager.default.removeItem(at: file)
            throw URLError(.badServerResponse)
        }
        return file
    }
}
