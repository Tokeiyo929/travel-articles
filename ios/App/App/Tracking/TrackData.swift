import Foundation

struct TrackError: LocalizedError {
    let message: String
    let statusCode: Int?
    var errorDescription: String? { message }
    init(message: String, statusCode: Int? = nil) { self.message = message; self.statusCode = statusCode }
}

func trackServiceUnavailable(_ error: Error) -> Bool {
    error is URLError || (error as? TrackError)?.statusCode == 401 || ((error as? TrackError)?.statusCode ?? 0) >= 500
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
    static var serverHost: String? { historyBase.flatMap { URL(string: $0)?.host } }
    static var configured: Bool { !testing && historyBase != nil }
    static var syncEnabled: Bool { testing || (base != nil && OwnerSession.read() != nil) }
    static var historyEnabled: Bool { testing || (historyBase != nil && OwnerSession.read() != nil) }

    static var testing: Bool {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        return args.contains("-autoTest") || args.contains("-autoSmoke")
        #else
        return false
        #endif
    }

    static func request(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> [String: Any] {
        #if DEBUG
        if testing { return try TrackChecks.response(path, body: body) }
        #endif
        let auth = path.hasPrefix("/auth/")
        guard let root = (method == "GET" || auth) ? historyBase : base,
              let url = URL(string: root + path) else { throw URLError(.badURL) }
        var req = URLRequest(url: url)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.httpMethod = method
        req.timeoutInterval = 30
        if let b = body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: b)
        }
        req.setValue("journal", forHTTPHeaderField: "X-Owner-App")
        if !auth || path == "/auth/logout" { OwnerSession.authorize(&req) }
        let (data, resp) = try await URLSession.shared.data(for: req)
        OwnerSession.check(req, response: resp)
        guard let http = resp as? HTTPURLResponse else { throw TrackError(message: "网络错误") }
        let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (200..<300).contains(http.statusCode) else {
            if auth {
                if http.statusCode == 429 {
                    throw TrackError(message: "请在 \(obj?["retryAfter"] as? Int ?? 60) 秒后重试")
                }
                if http.statusCode >= 500 { throw TrackError(message: "登录服务暂时不可用") }
                throw TrackError(message: path == "/auth/send" ? "请确认机主手机号" : "验证码有误或已过期")
            }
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

import Security

// 轨迹同步的授权独立于本机记录。
enum OwnerSession {
    static let expired = Notification.Name("owner.sessionExpired")
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "app") + ".owner." + (TrackAPI.serverHost ?? "local"),
         kSecAttrAccount as String: "sms"]
    }

    static func read() -> String? {
        var attributes = query
        attributes[kSecReturnData as String] = true
        var value: CFTypeRef?
        guard SecItemCopyMatching(attributes as CFDictionary, &value) == errSecSuccess,
              let data = value as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ token: String) throws {
        guard token.utf8.count == 64, token.allSatisfy({ $0.isHexDigit }) else {
            throw LoginError("登录响应无效，请重试")
        }
        let values: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(query as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(query.merging(values) { _, new in new } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw LoginError("无法保存登录状态，请重试") }
    }

    static func clear() {
        SecItemDelete(query as CFDictionary)
        NotificationCenter.default.post(name: expired, object: nil)
    }

    static func authorize(_ req: inout URLRequest) {
        if let token = read() { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
    }

    static func check(_ req: URLRequest, response: URLResponse) {
        guard (response as? HTTPURLResponse)?.statusCode == 401,
              let sent = req.value(forHTTPHeaderField: "Authorization") else { return }
        DispatchQueue.main.async {
            // 忽略上一个会话晚到的失败响应。
            if let current = read(), sent == "Bearer " + current { clear() }
        }
    }

    struct LoginError: LocalizedError {
        let message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
    }

    static func login(phone: String, code: String?) async throws {
        let digits = phone.filter { !$0.isWhitespace && $0 != "-" }
        let mobile = digits.hasPrefix("+86") ? String(digits.dropFirst(3)) : digits
        guard mobile.range(of: "^1[3-9][0-9]{9}$", options: .regularExpression) != nil else {
            throw LoginError("请输入 11 位手机号")
        }
        var payload = ["phone": "+86" + mobile]
        if let code { payload["code"] = code }
        let path = code == nil ? "/auth/send" : "/auth/verify"
        let result = try await TrackAPI.request(path, method: "POST", body: payload)
        guard result["ok"] as? Bool == true else { throw LoginError("登录服务暂时不可用") }
        if code != nil {
            guard let token = result["token"] as? String else { throw LoginError("未收到登录凭证") }
            try save(token)
        }
    }
}
