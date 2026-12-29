import MapKit
import SQLite3

struct AtlasPoint: Sendable, Hashable {
    let ts, lat, lng: Double

    init?(ts: Double, lat: Double, lng: Double) {
        guard ts.isFinite, (-90...90).contains(lat), (-180...180).contains(lng) else { return nil }
        self.ts = ts
        self.lat = lat
        self.lng = lng
    }

    init?(_ row: [String: Any]) {
        guard let ts = row["ts"] as? Double, let lat = row["lat"] as? Double,
              let lng = row["lng"] as? Double else { return nil }
        self.init(ts: ts, lat: lat, lng: lng)
    }
}

struct AtlasTracks {
    struct Segment: Identifiable {
        let id: Int
        let line: MKPolyline
    }

    var segments: [Segment] = []
    var isolated: [CLLocationCoordinate2D] = []
    var bounds = MKMapRect.null
    var count = 0
    var cursor: Int64 = 0

    // 只断线，不抽点。两段之间只剩一个点时，单独画出这个位置。
    init(points: [AtlasPoint] = []) {
        var line: [CLLocationCoordinate2D] = []
        var last: AtlasPoint?
        let offset = Double(TimeZone.current.secondsFromGMT()) * 1000
        func finish() {
            if line.count > 1 {
                let path = MKPolyline(coordinates: line, count: line.count)
                segments.append(Segment(id: segments.count, line: path))
                bounds = bounds.union(path.boundingMapRect)
            } else if let only = line.first {
                isolated.append(only)
                bounds = bounds.union(MKMapRect(origin: MKMapPoint(only), size: MKMapSize(width: 1, height: 1)))
            }
            line.removeAll(keepingCapacity: true)
        }
        for p in points {
            if let last {
                let x = (p.lng - last.lng) * cos(last.lat * .pi / 180)
                let distance = hypot(p.lat - last.lat, x) * 111_320
                let newDay = floor((p.ts + offset) / 86_400_000) != floor((last.ts + offset) / 86_400_000)
                if distance > (newDay ? 700 : 50_000) { finish() }
            }
            let display = GCJConverter.wgs84ToGcj02(lat: p.lat, lng: p.lng)
            line.append(CLLocationCoordinate2D(latitude: display.lat, longitude: display.lng))
            last = p
        }
        finish()
        count = points.count
    }
}

// 每一页在同一事务内落盘。按 ID 续传，按采集时间绘制，两者不一定同序。
actor AtlasStore {
    static let shared = AtlasStore(directory: TrackStore.directory)
    private let file: URL
    private var database: OpaquePointer?

    init(directory: URL) {
        file = directory.appendingPathComponent("atlas.sqlite")
    }

    deinit { sqlite3_close(database) }

    private func connection() throws -> OpaquePointer {
        if let database { return database }
        var handle: OpaquePointer?
        guard sqlite3_open(file.path, &handle) == SQLITE_OK, let db = handle else {
            sqlite3_close(handle)
            throw CocoaError(.fileReadUnknown)
        }
        let schema = """
            CREATE TABLE IF NOT EXISTS points(id INTEGER PRIMARY KEY, ts REAL, lat REAL, lng REAL);
            CREATE INDEX IF NOT EXISTS by_time ON points(ts, id);
            """
        guard sqlite3_exec(db, schema, nil, nil, nil) == SQLITE_OK else {
            sqlite3_close(db)
            throw CocoaError(.fileWriteUnknown)
        }
        database = db
        return db
    }

    private func statement(_ sql: String) throws -> OpaquePointer {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(try connection(), sql, -1, &stmt, nil) == SQLITE_OK,
              let stmt else { throw CocoaError(.fileReadUnknown) }
        return stmt
    }

    func cursor() throws -> Int64 {
        let stmt = try statement("SELECT MAX(id) FROM points")
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_ROW else { throw CocoaError(.fileReadUnknown) }
        return sqlite3_column_int64(stmt, 0)
    }

    func save(_ rows: [[Double]], after: Int64) throws {
        let db = try connection()
        let stmt = try statement("INSERT OR IGNORE INTO points VALUES (?, ?, ?, ?)")
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_exec(db, "BEGIN", nil, nil, nil) == SQLITE_OK else { throw CocoaError(.fileWriteUnknown) }
        var previous = after
        do {
            for row in rows {
                guard row.count == 4, let id = Int64(exactly: row[0]), id > previous,
                      AtlasPoint(ts: row[1], lat: row[2], lng: row[3]) != nil else {
                    throw CocoaError(.fileReadCorruptFile)
                }
                sqlite3_reset(stmt)
                sqlite3_bind_int64(stmt, 1, id)
                sqlite3_bind_double(stmt, 2, row[1])
                sqlite3_bind_double(stmt, 3, row[2])
                sqlite3_bind_double(stmt, 4, row[3])
                guard sqlite3_step(stmt) == SQLITE_DONE else { throw CocoaError(.fileWriteUnknown) }
                previous = id
            }
            guard sqlite3_exec(db, "COMMIT", nil, nil, nil) == SQLITE_OK else { throw CocoaError(.fileWriteUnknown) }
        } catch {
            sqlite3_exec(db, "ROLLBACK", nil, nil, nil)
            throw error
        }
    }

    func nextPage() async throws -> (added: Int, more: Bool) {
        let after = try cursor()
        let result = try await TrackAPI.request("/api/tracks/atlas?after=\(after)")
        try Task.checkCancellation()
        guard let rows = result["points"] as? [[Double]], let more = result["hasMore"] as? Bool,
              !more || !rows.isEmpty else { throw CocoaError(.fileReadCorruptFile) }
        if !rows.isEmpty { try save(rows, after: after) }
        return (rows.count, more)
    }

    func tracks(pending: [AtlasPoint]) throws -> AtlasTracks {
        let stmt = try statement("SELECT ts, lat, lng FROM points ORDER BY ts, id")
        defer { sqlite3_finalize(stmt) }
        var points: [AtlasPoint] = []
        var extra = Set(pending)
        while true {
            let status = sqlite3_step(stmt)
            if status == SQLITE_DONE { break }
            guard status == SQLITE_ROW, let p = AtlasPoint(ts: sqlite3_column_double(stmt, 0),
                lat: sqlite3_column_double(stmt, 1), lng: sqlite3_column_double(stmt, 2)) else {
                throw CocoaError(.fileReadCorruptFile)
            }
            if points.count.isMultiple(of: 4096) { try Task.checkCancellation() }
            points.append(p)
            if !extra.isEmpty { extra.remove(p) }
        }
        if !extra.isEmpty {
            points.append(contentsOf: extra)
            points.sort { $0.ts < $1.ts }
        }
        var result = AtlasTracks(points: points)
        result.cursor = try cursor()
        return result
    }
}
