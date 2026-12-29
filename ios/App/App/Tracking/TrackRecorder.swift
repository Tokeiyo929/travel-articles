import Foundation
import CoreLocation
import Observation
import Network

// 纯原生轨迹记录器：CLLocationManager 后台持续定位，锁屏也记点
@MainActor
@Observable
// manager 在主线程创建，CoreLocation 在对应的主 run loop 派发 delegate 回调。
final class TrackRecorder: NSObject, @preconcurrency CLLocationManagerDelegate {
    static let shared = TrackRecorder()

    private let manager = CLLocationManager()
    private var lastSent: (lat: Double, lng: Double, t: TimeInterval)?
    private let queue = TrackUploadQueue(persistent: true) // 待传点落盘，断网/进程退出不丢
    var pendingCount: Int { queue.pending.count }
    private var flushTimer: Timer?
    private(set) var isTracking = false
    private(set) var motion = TravelMotion()
    private(set) var latestPoint: (lat: Double, lng: Double, ts: Double)?
    private(set) var lastError: String?

    #if DEBUG
    func simulateWalk() {
        guard TrackAPI.testing else { return }
        let now = Date.now.timeIntervalSince1970
        for i in 0..<3 {
            motion.update(.init(time: now - 2 + Double(i), lat: 31.23, lng: 121.47,
                                accuracy: 5, speed: 1.4, speedAccuracy: 0.3))
        }
    }
    #endif

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.activityType = .fitness
        manager.pausesLocationUpdatesAutomatically = false
    }

    private let network = NWPathMonitor()
    private var prepared = false

    // 应用启动后，记录状态只跟随系统定位授权。
    func prepare() {
        guard !prepared, TrackAPI.configured else { return }
        prepared = true
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in
                guard let self, !self.queue.pending.isEmpty else { return }
                await self.flush()
            }
        }
        network.start(queue: DispatchQueue(label: "journal.tracks.network"))
        // 补传不依赖当前定位权限。即使没有新定位，旧版留下的点也要重试。
        flushTimer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.flush() }
        }
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
        } else {
            updateTracking()
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard prepared else { return }
        updateTracking()
    }

    private func updateTracking() {
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            beginTracking()
            return
        case .notDetermined:
            lastError = nil
        case .denied:
            lastError = "请在系统设置中允许定位"
        case .restricted:
            lastError = "系统已限制定位"
        @unknown default:
            lastError = "定位不可用"
        }
        guard isTracking else { return }
        manager.stopUpdatingLocation()
        isTracking = false
        motion = TravelMotion()
        Task { await flush() }
    }

    private func beginTracking() {
        guard !isTracking else { return }
        if manager.authorizationStatus == .authorizedWhenInUse { manager.requestAlwaysAuthorization() }
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
        isTracking = true
        lastError = nil
        lastSent = nil
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard isTracking else { return }
        let previousCount = queue.pending.count
        for loc in locations {
            guard loc.horizontalAccuracy > 0, loc.horizontalAccuracy < 100 else { continue }
            let lat = loc.coordinate.latitude, lng = loc.coordinate.longitude
            let seconds = loc.timestamp.timeIntervalSince1970
            // 在轨迹点节流之前更新，静止时也能刷新状态。后台补发的旧点只走原记录流程。
            if (-TravelMotion.expiry...0).contains(loc.timestamp.timeIntervalSinceNow) {
                motion.update(.init(time: seconds, lat: lat, lng: lng, accuracy: loc.horizontalAccuracy,
                                    speed: loc.speed, speedAccuracy: loc.speedAccuracy))
            }
            let now = seconds * 1000
            // 采样对齐成熟方案（GPX 源头 ~13s 中位间隔）：距上点 <15s 或移动 ≤2m 都不记。
            // 此前仅静止去重，移动时全量记录（~1.6万点/天）；节流后同量级且路径渲染不受影响
            if let last = lastSent {
                let dx = (lat - last.lat) * 111320
                let dy = (lng - last.lng) * 111320 * cos(last.lat * .pi / 180)
                let dist = (dx * dx + dy * dy).squareRoot()
                if (now - last.t) < 15000 || dist <= 2 { continue }
            }
            lastSent = (lat, lng, now)
            if Calendar.current.isDateInToday(loc.timestamp) {
                latestPoint = (lat, lng, now)
            }
            // 扩展三列与 CSV 源头哨兵语义对齐：CLLocation 无效值（verticalAccuracy<0 / speed<0 / course<0）不带键，
            // 缺键=未知，worker 存 NULL；altitude 0 是合法值不滤
            var point: [String: Any] = ["lat": lat, "lng": lng, "ts": now, "acc": loc.horizontalAccuracy]
            if loc.verticalAccuracy > 0 { point["alt"] = loc.altitude }
            if loc.speed >= 0 { point["speed"] = loc.speed }
            if loc.course >= 0 { point["heading"] = loc.course }
            queue.append(point)
        }
        if queue.pending.count > previousCount { Task { await flush() } }
    }

    func flush() async {
        guard !queue.pending.isEmpty, TrackAPI.signedIn else { return }
        do {
            try await queue.flush()
            if isTracking { lastError = nil }
        } catch {
            if isTracking { lastError = "轨迹上传失败，待上传点已保留，联网后重试" }
        }
    }

    // 离线查看用：某天尚未上传的点
    func pendingPoints(day: String) -> [[String: Any]] { queue.pendingPoints(day: day) }

    // 离线查看用：全部尚未上传的点
    func allPendingPoints() -> [[String: Any]] { queue.allPendingPoints() }

    // 今天页地图定位用：最后已知位置
    var lastKnownCoordinate: CLLocationCoordinate2D? {
        guard !TrackAPI.testing, let point = manager.location?.coordinate else { return nil }
        let display = GCJConverter.wgs84ToGcj02(lat: point.latitude, lng: point.longitude)
        return CLLocationCoordinate2D(latitude: display.lat, longitude: display.lng)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard isTracking else { return }
        lastError = error.localizedDescription
    }
}
