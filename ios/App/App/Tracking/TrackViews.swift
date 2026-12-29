import SwiftUI
import MapKit

// 首屏展示完整轨迹，拖动后保留视角。
@MainActor
@Observable
final class TrackViewModel {
    var viewDay: String? // nil = 今天
    private var generation = 0
    private var loadedDay: String?
    var coords: [CLLocationCoordinate2D] = []
    var statusText = "加载中…"
    var loaded = false

    func load(day: String?) async {
        generation += 1
        let request = generation
        let dayString = day ?? TrackStore.todayString()
        if loadedDay != dayString || viewDay != day {
            coords = []
            loaded = false
            statusText = "加载中…"
        }
        viewDay = day
        loadedDay = dayString
        guard TrackAPI.signedIn else {
            apply(TrackStore.cachedTrackPoints(day: dayString), day: dayString, offline: false)
            return
        }
        do {
            let pts = try await TrackAPI.getTrackPoints(day: dayString)
            guard generation == request, !Task.isCancelled else { return }
            TrackStore.saveTrackPoints(pts, day: dayString)
            let cached = pts.isEmpty ? TrackStore.cachedTrackPoints(day: dayString) : []
            apply(cached.isEmpty ? pts : cached, day: dayString, offline: !cached.isEmpty)
        } catch {
            guard generation == request, !Task.isCancelled else { return }
            if trackServiceUnavailable(error) {
                apply(TrackStore.cachedTrackPoints(day: dayString), day: dayString, offline: true)
            } else {
                statusText = error.localizedDescription
                loaded = true
            }
        }
    }

    private func apply(_ points: [[String: Any]], day: String, offline: Bool) {
        let pending = TrackRecorder.shared.pendingPoints(day: day)
        let merged = pending.isEmpty ? points : Self.merge(points, pending: pending)
        coords = merged.compactMap { p in
            guard let lat = p["lat"] as? Double, let lng = p["lng"] as? Double else { return nil }
            return Self.coordinate(lat: lat, lng: lng)
        }
        let prefix = offline ? "离线轨迹 · " : ""
        statusText = prefix + (coords.isEmpty ? "暂无轨迹" : "\(coords.count) 个定位点")
        loaded = true
    }

    static func merge(_ points: [[String: Any]], pending: [[String: Any]]) -> [[String: Any]] {
        func timestamp(_ point: [String: Any]) -> Double {
            if let value = point["ts"] as? Double { return value }
            return Double(point["ts"] as? String ?? "") ?? 0
        }
        var seen = Set(points.map(timestamp))
        let extra = pending.filter { seen.insert(timestamp($0)).inserted }
        return (points + extra).sorted { timestamp($0) < timestamp($1) }
    }

    static func coordinate(lat: Double, lng: Double) -> CLLocationCoordinate2D {
        let gcj = GCJConverter.wgs84ToGcj02(lat: lat, lng: lng)
        return CLLocationCoordinate2D(latitude: gcj.lat, longitude: gcj.lng)
    }

    func appendLivePoint() {
        guard loaded, viewDay == nil, let point = TrackRecorder.shared.latestPoint else { return }
        if loadedDay != TrackStore.todayString() {
            Task { await load(day: nil) }
            return
        }
        let next = Self.coordinate(lat: point.lat, lng: point.lng)
        if let last = coords.last, last.latitude == next.latitude && last.longitude == next.longitude { return }
        coords.append(next)
        statusText = "\(coords.count) 个定位点"
    }

    // 录制中状态（今天页）
    var recorderStatus: String {
        if TrackAPI.testing { return "模拟轨迹" }
        if let error = TrackRecorder.shared.lastError { return error }
        return TrackRecorder.shared.isTracking ? "记录中" : "等待定位授权"
    }
}

@MainActor
@Observable
final class TrackDaysViewModel {
    var days: [[String: Any]] = []
    private var generation = 0
    var loaded = false
    var message: String?

    func load() async {
        generation += 1
        let request = generation
        message = nil
        days = Self.mergingPending(server: TrackStore.trackDays())
        guard TrackAPI.signedIn else {
            message = "请登录后同步轨迹"
            loaded = true
            return
        }
        do {
            let fetched = try await TrackAPI.getTrackDays()
            guard request == generation, !Task.isCancelled else { return }
            days = Self.mergingPending(server: TrackStore.trackDays(updating: fetched))
            if fetched.isEmpty && !days.isEmpty { message = "服务未返回历史，正在显示本机记录" }
            loaded = true
        } catch {
            guard request == generation, !Task.isCancelled else { return }
            loaded = true
            message = days.isEmpty ? error.localizedDescription : "历史加载失败，正在显示本机记录"
        }
    }

    // 把待上传点计入每日统计，断网时也能看到当天轨迹。
    static func mergingPending(server: [[String: Any]]) -> [[String: Any]] {
        var result = server
        let f = TrackStore.dayFormatter()
        var pendingByDay: [String: Int] = [:]
        for p in TrackRecorder.shared.allPendingPoints() {
            guard let ts = p["ts"] as? Double else { continue }
            let day = f.string(from: Date(timeIntervalSince1970: ts / 1000))
            pendingByDay[day, default: 0] += 1
        }
        guard !pendingByDay.isEmpty else { return result }
        for i in result.indices {
            let day = result[i]["day"] as? String ?? ""
            let base = result[i]["points"] as? Int ?? 0
            if let extra = pendingByDay.removeValue(forKey: day) {
                result[i]["points"] = base + extra
            }
        }
        for (day, count) in pendingByDay {
            result.append(["day": day, "points": count])
        }
        return result.sorted { ($0["day"] as? String ?? "") > ($1["day"] as? String ?? "") }
    }
}

enum TrackDestination: Hashable {
    case days
    case day(String)
}

private struct CurrentMotionView: View {
    var body: some View {
        TimelineView(.periodic(from: .now, by: 5)) { _ in
            let reading = TrackRecorder.shared.motion.reading
            if let reading, reading.isCurrent(at: Date.now.timeIntervalSince1970) {
                HStack(spacing: 8) {
                    Label(reading.mode.rawValue, systemImage: reading.mode.icon)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.tint)
                    Text("\(reading.kmh, specifier: "%.1f") km/h")
                        .font(.subheadline.monospacedDigit())
                    Text("推测").font(.caption2).foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)
            } else {
                Label(reading == nil ? "正在判断状态" : "等待速度更新", systemImage: "speedometer")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

// 轨迹 tab 根页（今天）：地图为主 + 每日记录入口（二级页）
struct TrackView: View {
    var day: String?
    @State private var vm = TrackViewModel()
    // 相机位置交给 Map 双向绑定（用户拖动不再被每次刷新拉回）；初始机位只设一次
    @State private var camera: MapCameraPosition = .automatic
    @State private var didCenter = false
    @State private var signedIn = TrackAPI.signedIn

    var body: some View {
        Group {
            if signedIn {
                trackContent
            } else if TrackAPI.configured {
                OwnerLoginView { signedIn = true }
            } else {
                ContentUnavailableView("未配置轨迹服务", systemImage: "icloud.slash",
                    description: Text("请安装已配置同步服务的版本。"))
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: OwnerSession.expired)) { _ in
            signedIn = false
        }
        .onAppear { signedIn = TrackAPI.signedIn }
    }

    private var trackContent: some View {
        ZStack(alignment: .topLeading) {
            if vm.loaded && day == vm.viewDay {
                mapSection
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            VStack(alignment: .leading, spacing: 4) {
                if day == nil && (TrackRecorder.shared.isTracking || TrackAPI.testing) {
                    CurrentMotionView()
                }
                Text(day == nil ? "\(vm.recorderStatus) · \(vm.statusText)" : vm.statusText)
                    .font(.caption)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10))
            .padding(12)
        }
        .safeAreaInset(edge: .top) {
            if day == nil {
                HStack {
                    Text("今日轨迹").font(.title.bold()).accessibilityAddTraits(.isHeader)
                    Spacer()
                    NavigationLink(value: TrackDestination.days) {
                        Label("每日记录", systemImage: "calendar")
                    }
                    Button("刷新轨迹", systemImage: "arrow.clockwise") {
                        Task { await vm.load(day: nil); centerOnInitial() }
                    }
                    .labelStyle(.iconOnly)
                    .frame(width: 44, height: 44)
                }
                .padding(.horizontal)
            }
        }
        .safeAreaInset(edge: .bottom) {
            if day == nil && !TrackAPI.testing {
                let active = TrackRecorder.shared.isTracking
                let pending = TrackRecorder.shared.pendingCount
                let status = pending == 0 ? "自动同步已开启" : "\(pending) 个定位点待上传"
                Text((active ? "锁屏后继续记录" : "允许定位后自动记录") + " · " + status)
                    .font(.footnote).foregroundStyle(.secondary)
                    .padding(.horizontal)
                    .padding(.bottom, 8)
            }
        }
        .toolbar {
            if let day {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("刷新轨迹", systemImage: "arrow.clockwise") {
                        Task { await vm.load(day: day); centerOnInitial() }
                    }
                }
            }
        }
        .task(id: day) {
            if TrackRecorder.shared.pendingCount > 0 {
                await TrackRecorder.shared.flush()
                guard !Task.isCancelled else { return }
            }
            await vm.load(day: day)
            guard !Task.isCancelled else { return }
            centerOnInitial()
        }
        .onChange(of: TrackRecorder.shared.latestPoint?.ts) { _, _ in
            if day == nil { vm.appendLivePoint(); centerOnInitial() }
        }
    }

    private func centerOnInitial() {
        guard !didCenter, !camera.positionedByUser else { return }
        if vm.coords.count > 1 {
            let bounds = MKPolyline(coordinates: vm.coords, count: vm.coords.count).boundingMapRect
            camera = .rect(bounds.insetBy(dx: -max(bounds.width * 0.15, 300), dy: -max(bounds.height * 0.15, 300)))
            didCenter = true
        } else if let center = vm.coords.first ?? (day == nil ? TrackRecorder.shared.lastKnownCoordinate : nil) {
            camera = .region(MKCoordinateRegion(center: center, latitudinalMeters: 800, longitudinalMeters: 800))
            didCenter = true
        }
    }

    private var mapSection: some View {
        Map(position: $camera) {
            if vm.coords.count == 1, let point = vm.coords.first {
                Marker("定位点", coordinate: point)
            } else if !vm.coords.isEmpty {
                MapPolyline(coordinates: vm.coords)
                    .stroke(Color.accentColor, style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
            }
            if day == nil && TrackRecorder.shared.isTracking { UserAnnotation() }
        }
        .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
        .mapControls {
            if day == nil && TrackRecorder.shared.isTracking { MapUserLocationButton() }
        }
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .padding(8)
    }
}

// 每日记录列表（二级页）
private struct TrackDayRow {
    let day: String
    let points: Int
    init(_ row: [String: Any]) {
        day = row["day"] as? String ?? ""
        points = row["points"] as? Int ?? 0
    }
}

struct TrackDaysView: View {
    @State private var days = TrackDaysViewModel()

    var body: some View {
        List {
            if let message = days.message { Text(message).foregroundStyle(.secondary) }
            if days.days.isEmpty && days.message == nil {
                Text(days.loaded ? "还没有轨迹记录\n允许定位后，启动应用会自动记录" : "加载中…")
                    .font(.system(size: 14))
                    .foregroundStyle(.secondary)
            }
            ForEach(days.days.map { TrackDayRow($0) }, id: \.day) { row in
                let day = row.day
                NavigationLink(value: TrackDestination.day(day)) {
                    HStack {
                        Text(day)
                        Spacer()
                        Text("\(row.points) 个定位点").foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle("每日记录")
        .navigationBarTitleDisplayMode(.inline)
        .task { await days.load() }
        .refreshable { await days.load() }
    }
}

private struct OwnerLoginView: View {
    let onLogin: () -> Void
    @State private var phone = ""
    @State private var code = ""
    @State private var sending = false
    @State private var retryAt = Date.distantPast
    @State private var message = ""
    @FocusState private var focus: Input?
    private enum Input { case phone, code }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("轨迹登录").font(.largeTitle.bold())
                Text("使用机主手机号登录后，已记录和新增的定位点都会自动上传并同步。断网期间的记录将在联网后补传。")
                    .foregroundStyle(.secondary)
                VStack(spacing: 0) {
                    HStack(spacing: 12) {
                        Text("+86").foregroundStyle(.secondary)
                        TextField("手机号", text: $phone)
                            .textContentType(.telephoneNumber)
                            .keyboardType(.phonePad)
                            .focused($focus, equals: .phone)
                            .onChange(of: phone) { _, _ in code = ""; message = "" }
                    }
                    .frame(minHeight: 56)
                    Divider()
                    HStack {
                        TextField("6 位验证码", text: $code)
                            .textContentType(.oneTimeCode)
                            .keyboardType(.numberPad)
                            .focused($focus, equals: .code)
                            .onChange(of: code) { _, text in
                                code = String(text.filter { $0.isASCII && $0.isNumber }.prefix(6))
                            }
                        TimelineView(.periodic(from: .now, by: 1)) { time in
                            let remaining = Int(ceil(retryAt.timeIntervalSince(time.date)))
                            Button(remaining > 0 ? "\(remaining) 秒后重发" : "获取验证码") {
                                submit(verify: false)
                            }
                            .font(.subheadline.weight(.medium))
                            .disabled(phone.isEmpty || remaining > 0)
                        }
                    }
                    .frame(minHeight: 56)
                }
                .padding(.horizontal, 16)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
                if !message.isEmpty { Text(message).font(.footnote).foregroundStyle(.secondary) }
                Button { submit(verify: true) } label: {
                    HStack {
                        if sending { ProgressView().tint(.white) }
                        Text("登录").fontWeight(.semibold)
                    }
                    .frame(maxWidth: .infinity, minHeight: 36)
                }
                .buttonStyle(.borderedProminent)
                .disabled(phone.isEmpty || code.count != 6)
            }
            .disabled(sending)
            .frame(maxWidth: 460)
            .padding(24)
            .padding(.top, 54)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color(.systemGroupedBackground))
        .tint(Color.accentColor)
    }

    private func submit(verify: Bool) {
        guard !sending else { return }
        sending = true
        message = ""
        Task { @MainActor in
            defer { sending = false }
            do {
                try await OwnerSession.login(phone: phone, code: verify ? code : nil)
                if verify {
                    focus = nil
                    onLogin()
                } else {
                    retryAt = Date().addingTimeInterval(60)
                    message = "验证码已发送，5 分钟内有效。"
                    focus = .code
                }
            } catch {
                message = error.localizedDescription
            }
        }
    }
}
