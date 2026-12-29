#if DEBUG
import Foundation
import MapKit

enum TrackChecks {
    static func response(_ path: String, body: [String: Any]?) throws -> [String: Any] {
        if path.hasPrefix("/api/tracks/atlas?") {
            let t = 1_700_000_000_000.0
            if path.hasSuffix("after=0") {
                let rows: [[Double]] = [
                    [1, t, 35.12345678, 139.75], [2, t, 35.12345679, 139.75],
                    [3, t + 2000, 35.12345681, 139.75]
                ]
                return ["points": rows, "hasMore": true]
            }
            if path.hasSuffix("after=3") {
                let rows: [[Double]] = [
                    [4, t + 1000, 35.12345680, 139.75], [5, t + 3000, 1.35, 103.8]
                ]
                return ["points": rows, "hasMore": false]
            }
            return ["points": [[Double]](), "hasMore": false]
        }
        if path.contains("day=2001-11-02&") { throw TrackError(message: "日期不可用", statusCode: 400) }
        if path.contains("day=2001-11-03&") { return ["points": []] }
        if path.hasPrefix("/api/tracks/days?") {
            return ["days": [["day": TrackStore.todayString(), "points": 160]]]
        }
        if path.hasPrefix("/api/tracks?") {
            // 确定性的上海漫步路径：冒烟截图能看到完整折线（并真实走过 GCJ-02 纠偏渲染）
            var pts: [[String: Any]] = []
            for i in 0..<160 {
                let t = Double(i) * 0.09
                pts.append(["lat": 31.2304 + 0.0035 * sin(t),
                            "lng": 121.4737 + 0.0045 * (cos(t) * 0.8 + 0.2),
                            "acc": 8.0,
                            "ts": 1_799_000_000.0 + Double(i) * 30_000])
            }
            return ["points": pts]
        }
        if path == "/api/tracks", let points = body?["points"] as? [[String: Any]] {
            return ["inserted": points.count]
        }
        throw URLError(.unsupportedURL)
    }

    @MainActor
    static func run() async throws {
        func require(_ value: Bool, _ message: String) throws {
            if !value { throw TrackError(message: message) }
        }
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let atlas = AtlasStore(directory: directory)
        let page = try await atlas.nextPage()
        try require(page.added == 3 && page.more, "足迹首页不能遗漏相近或同一时刻的点")
        do {
            try await atlas.save([[4, 1, 31, 121], [5, 2, 100, 121]], after: 3)
            throw TrackError(message: "无效分页应回滚")
        } catch is CocoaError {}
        let reopened = AtlasStore(directory: directory)
        let lastPage = try await reopened.nextPage()
        try require(lastPage.added == 2 && !lastPage.more, "从已提交的页恢复下载")
        let empty = try await reopened.nextPage()
        try require(empty.added == 0 && !empty.more, "增量同步不应重复旧点")
        let paths = try await reopened.tracks(pending: [])
        try require(paths.count == 5 && paths.isolated.count == 1 && paths.segments.count == 1
                    && paths.segments[0].line.pointCount == 4, "断档要断线且保留孤立点")
        let sorted = paths.segments[0].line.points()
        try require(sorted[1].y > sorted[2].y && sorted[2].y > sorted[3].y, "补传点按时间插入，保留坐标精度")
        let pending = [[1_700_000_000_000.0, 35.12345678, 139.75], [1_700_000_005_000.0, 1.351, 103.81]]
            .compactMap { AtlasPoint(ts: $0[0], lat: $0[1], lng: $0[2]) }
        let offline = try await reopened.tracks(pending: pending)
        try require(offline.count == 6, "本机待传点仅合并一次")
        var fail = true
        var sent: [Int] = []
        var calls = 0
        let queue = TrackUploadQueue { points in
            calls += 1
            await Task.yield()
            if fail { throw URLError(.notConnectedToInternet) }
            sent += points.map { $0["id"] as! Int }
        }
        queue.append(["id": 1])
        do {
            try await queue.flush()
            throw TrackError(message: "断网上传必须失败")
        } catch let error as URLError where error.code == .notConnectedToInternet {}
        try require(queue.pending.count == 1, "断网保留全部待上传点")
        fail = false
        queue.append(["id": 2])
        async let first: Void = queue.flush()
        async let second: Void = queue.flush()
        try await first
        try await second
        try require(sent == [1, 2] && queue.pending.isEmpty && calls == 2, "并发flush只发送一次、恢复后保序排空")

        let merged = TrackViewModel.merge([["ts": "2"]], pending: [["ts": 2.0], ["ts": 1.0]])
        try require(merged.count == 2 && merged.first?["ts"] as? Double == 1, "轨迹按时间去重排序")
        let tracks = TrackViewModel()
        await tracks.load(day: "2001-11-01")
        try require(tracks.coords.count == 160, "测试轨迹点数错误")
        await tracks.load(day: "2001-11-02")
        try require(tracks.coords.isEmpty && tracks.statusText == "日期不可用", "跨日请求失败不残留上次轨迹")
        // 模拟旧版在没有配置服务时写入空索引，逐日文件仍在。
        let oldDay = "2001-11-03"
        TrackStore.saveJSON(["days": []], name: "track-days.json")
        TrackStore.saveTrackPoints([["lat": 31.0, "lng": 121.0, "ts": 1.0]], day: oldDay)
        await tracks.load(day: oldDay)
        try require(tracks.coords.count == 1 && TrackStore.cachedTrackPoints(day: oldDay).count == 1,
                    "空响应不能覆盖本机轨迹")
        let history = TrackDaysViewModel()
        await history.load()
        try require(history.days.contains { $0["day"] as? String == oldDay && $0["points"] as? Int == 1 },
                    "索引为空时应找回逐日轨迹")
        let restored = TrackStore.trackDays(updating: [])
        try require(restored.contains { $0["day"] as? String == TrackStore.todayString() && $0["points"] as? Int == 160 },
                    "空日期列表不能清除已缓存的服务端统计")
        try require(restored.filter { $0["day"] as? String == oldDay }.count == 1,
                    "刷新后保留服务返回范围以外的日期，且同一天只显示一次")
        TrackStore.saveJSON(["points": []], name: "track-pending.json")
        let saved = TrackUploadQueue(persistent: true)
        saved.append(["lat": 1.0, "lng": 2.0, "ts": 3.0])
        let revived = TrackUploadQueue(persistent: true)
        try require(revived.pending.count == 1, "未恢复待传轨迹")
        try await revived.flush()
        try require(TrackUploadQueue(persistent: true).pending.isEmpty, "上传后未清空待传轨迹")

        // 从旧版队列补传，第二批登录过期，重新登录只重试未确认的点。
        let size = TrackUploadQueue.batchSize
        TrackStore.saveJSON(["points": (0...size).map { ["id": $0] }], name: "track-pending.json")
        var confirmed: [Int] = []
        let interrupted = TrackUploadQueue(send: { points in
            if !confirmed.isEmpty { throw TrackError(message: "登录已过期", statusCode: 401) }
            confirmed += points.compactMap { $0["id"] as? Int }
        }, persistent: true)
        do {
            try await interrupted.flush()
            throw TrackError(message: "登录过期应停止排空队列")
        } catch let error as TrackError where error.statusCode == 401 {}
        let resumed = TrackUploadQueue(send: { points in
            confirmed += points.compactMap { $0["id"] as? Int }
        }, persistent: true)
        try require(resumed.pending.count == 1, "补传中断后保留未确认的批次")
        try await resumed.flush()
        try require(confirmed == Array(0...size) && TrackUploadQueue(persistent: true).pending.isEmpty,
                    "再次登录后应按序补传，已确认的点不再发送")
    }
}
#endif
