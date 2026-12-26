import Foundation

struct TrackError: LocalizedError {
    let message: String
    let statusCode: Int?
    var errorDescription: String? { message }
    init(message: String, statusCode: Int? = nil) { self.message = message; self.statusCode = statusCode }
}

func trackServiceUnavailable(_ error: Error) -> Bool {
    error is URLError || ((error as? TrackError)?.statusCode ?? 0) >= 500
}

enum TrackAPI {
    // 只读历史地址不能用于上传，公开构建两个地址都不配置。
    private static func serviceURL(_ key: String) -> String? {
        guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String,
              let url = URL(string: value), url.scheme == "https", url.host != nil else { return nil }
        return value
    }
    private static let base = serviceURL("TrackServiceURL")
    private static let historyBase = base ?? serviceURL("TrackHistoryURL")
    static var syncEnabled: Bool { testing || base != nil }
    static var historyEnabled: Bool { testing || historyBase != nil }

    static var testing: Bool {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        return args.contains("-autoTest") || args.contains("-autoSmoke")
        #else
        return false
        #endif
    }

    private static func request(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> [String: Any] {
        #if DEBUG
        if testing { return try TrackChecks.response(path, body: body) }
        #endif
        guard let root = method == "GET" ? historyBase : base,
              let url = URL(string: root + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.httpMethod = method
        req.timeoutInterval = 30
        if let b = body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: b)
        }
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw TrackError(message: "网络错误") }
        let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (200..<300).contains(http.statusCode) else {
            throw TrackError(message: (obj?["error"] as? String) ?? "HTTP \(http.statusCode)", statusCode: http.statusCode)
        }
        guard let obj else { throw TrackError(message: "服务器返回的数据格式无效") }
        return obj
    }

    static func postTrackPoints(_ points: [[String: Any]]) async throws {
        let response = try await request("/api/tracks", method: "POST", body: ["points": points])
        guard response["inserted"] as? Int == points.count else { throw TrackError(message: "轨迹上传未确认") }
    }
    static func getTrackPoints(day: String) async throws -> [[String: Any]] {
        // 服务端点存 UTC；tz 让"属于哪天"按本机时区切（GPX 模型），东八区早上的点不再被分到前一天
        let tz = TimeZone.current.secondsFromGMT() / 60
        let r = try await request("/api/tracks?day=\(day)&tz=\(tz)")
        guard let points = r["points"] as? [[String: Any]] else { throw TrackError(message: "轨迹格式无效") }
        return points
    }
    static func getTrackDays() async throws -> [[String: Any]] {
        let tz = TimeZone.current.secondsFromGMT() / 60
        let r = try await request("/api/tracks/days?tz=\(tz)")
        guard let days = r["days"] as? [[String: Any]] else { throw TrackError(message: "轨迹日期格式无效") }
        return days
    }
}

enum TrackStore {
    static let directory: URL = {
        let base = TrackAPI.testing ? FileManager.default.temporaryDirectory
            : FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let directory = base.appendingPathComponent("Tracks", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }()

    static func saveJSON(_ value: Any, name: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { return }
        try? data.write(to: directory.appendingPathComponent(name), options: .atomic)
    }

    static func loadJSON(name: String) -> Any? {
        guard let data = try? Data(contentsOf: directory.appendingPathComponent(name)) else { return nil }
        return try? JSONSerialization.jsonObject(with: data)
    }

    static func dayFormatter() -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }

    static func todayString() -> String { dayFormatter().string(from: Date()) }

    // 服务仅返回最近一段时间。保留较早的日期，旧版索引为空时从逐日文件恢复。
    static func trackDays(updating fetched: [[String: Any]] = []) -> [[String: Any]] {
        let cached = (loadJSON(name: "track-days.json") as? [String: Any])?["days"] as? [[String: Any]] ?? []
        var counts: [String: Int] = [:]
        for row in cached + fetched {
            guard let day = row["day"] as? String, !day.isEmpty,
                  let count = row["points"] as? Int, count > 0 else { continue }
            counts[day] = count
        }
        let files = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        var recovered = false
        for file in files {
            guard let match = file.wholeMatch(of: #/track-([0-9]{4}-[0-9]{2}-[0-9]{2})\.json/#) else { continue }
            let day = String(match.1)
            guard counts[day] == nil else { continue }
            let count = cachedTrackPoints(day: day).count
            if count > 0 {
                counts[day] = count
                recovered = true
            }
        }
        let days: [[String: Any]] = counts.sorted { $0.key > $1.key }.map { ["day": $0.key, "points": $0.value] }
        if !days.isEmpty && (recovered || !fetched.isEmpty) {
            saveJSON(["days": days], name: "track-days.json")
        }
        return days
    }
    static func saveTrackPoints(_ points: [[String: Any]], day: String) {
        guard !points.isEmpty else { return }
        saveJSON(["points": points], name: "track-\(day).json")
    }
    static func cachedTrackPoints(day: String) -> [[String: Any]] {
        (loadJSON(name: "track-\(day).json") as? [String: Any])?["points"] as? [[String: Any]] ?? []
    }
}

@MainActor
final class TrackUploadQueue {
    // pending 落盘（persistent=true 时）：断网积累的点进程退出也不丢，恢复后继续排空
    private(set) var pending: [[String: Any]] = []
    private var uploading: Task<Void, Error>?
    private let send: ([[String: Any]]) async throws -> Void
    private let persistent: Bool

    init(send: @escaping ([[String: Any]]) async throws -> Void = TrackAPI.postTrackPoints, persistent: Bool = false) {
        self.send = send
        self.persistent = persistent
        if persistent {
            pending = (TrackStore.loadJSON(name: "track-pending.json") as? [String: Any])?["points"] as? [[String: Any]] ?? []
        }
    }

    private func persist() {
        guard persistent else { return }
        TrackStore.saveJSON(["points": pending], name: "track-pending.json")
    }

    func append(_ point: [String: Any]) {
        pending.append(point)
        persist()
    }

    func flush() async throws {
        guard !persistent || TrackAPI.syncEnabled else { return }
        if let uploading { return try await uploading.value }
        let task = Task { @MainActor in
            while !self.pending.isEmpty {
                let batch = Array(self.pending.prefix(10))
                try await self.send(batch)
                self.pending.removeFirst(batch.count)
                self.persist()
            }
        }
        uploading = task
        defer { uploading = nil }
        try await task.value
    }

    // 离线查看用：按天取未上传点（含今天内存里的）
    func pendingPoints(day: String) -> [[String: Any]] {
        let f = TrackStore.dayFormatter()
        return pending.filter { p in
            guard let ts = p["ts"] as? Double else { return false }
            return f.string(from: Date(timeIntervalSince1970: ts / 1000)) == day
        }
    }

    func allPendingPoints() -> [[String: Any]] { pending }
}
