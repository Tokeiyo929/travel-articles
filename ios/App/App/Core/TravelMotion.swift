import Foundation

/// GPS 速度是估计依据，不能单独确定交通工具或静止时的姿势。
struct TravelMotion {
    enum Mode: String {
        case still = "静止"
        case walking = "步行"
        case cycling = "骑行"
        case vehicle = "乘车"
        case train = "乘火车"
        case flight = "乘飞机"

        var icon: String {
            switch self {
            case .still: "chair.fill"
            case .walking: "figure.walk"
            case .cycling: "bicycle"
            case .vehicle: "car.fill"
            case .train: "tram.fill"
            case .flight: "airplane"
            }
        }

        static func estimate(kmh: Double) -> Mode {
            switch kmh {
            case ..<1.5: .still
            case ..<8: .walking
            case ..<35: .cycling
            case ..<150: .vehicle
            case ..<420: .train
            default: .flight
            }
        }
    }

    struct Reading {
        let mode: Mode
        let kmh: Double
        let time: TimeInterval

        func isCurrent(at now: TimeInterval) -> Bool {
            (0...TravelMotion.expiry).contains(now - time)
        }
    }

    struct Fix {
        let time: TimeInterval  // 秒
        let lat, lng, accuracy: Double
        let speed, speedAccuracy: Double  // 米/秒
    }

    static let expiry: TimeInterval = 30
    private var anchor: Fix?
    private var lastTime: TimeInterval?
    private var recent: [(time: TimeInterval, kmh: Double)] = []
    private var candidate: (mode: Mode, since: TimeInterval)?
    private(set) var reading: Reading?

    mutating func update(_ fix: Fix) {
        guard fix.time.isFinite, fix.accuracy > 0, fix.accuracy < 100,
              (-90...90).contains(fix.lat), (-180...180).contains(fix.lng) else { return }
        if let lastTime, fix.time <= lastTime { return }
        if let last = recent.last, fix.time - last.time > Self.expiry {
            recent.removeAll()
            candidate = nil
            reading = nil
        }
        lastTime = fix.time
        guard let speed = measuredSpeed(fix), speed.isFinite, speed <= 400 else { return }
        recent.append((fix.time, speed * 3.6))
        recent.removeAll { fix.time - $0.time > Self.expiry }
        if recent.count > 5 { recent.removeFirst() }
        // 后台回调较稀疏时，两个相隔较久且一致的样本也可用。
        if recent.count < 3 {
            guard recent.count == 2, fix.time - recent[0].time >= 5,
                  Mode.estimate(kmh: recent[0].kmh) == Mode.estimate(kmh: recent[1].kmh) else { return }
        }

        let sorted = recent.map(\.kmh).sorted()
        let kmh = (sorted[(sorted.count - 1) / 2] + sorted[sorted.count / 2]) / 2
        let next = Mode.estimate(kmh: kmh)
        var mode = reading?.mode ?? next
        if next == mode {
            candidate = nil
        } else if let pending = candidate, pending.mode == next {
            // 短暂停车或等红灯时保留原来的出行方式。
            if fix.time - pending.since >= (next == .still ? 12 : 5) {
                mode = next
                candidate = nil
            }
        } else {
            candidate = (next, fix.time)
        }
        reading = Reading(mode: mode, kmh: kmh, time: fix.time)
    }

    private mutating func measuredSpeed(_ fix: Fix) -> Double? {
        if fix.speed >= 0, fix.speedAccuracy >= 0,
           fix.speedAccuracy <= max(1.5, fix.speed * 0.25) {
            anchor = fix
            return fix.speed
        }
        // 系统没有可靠速度时，等位置变化超出定位误差后再估算。
        guard fix.accuracy <= 25 else { return nil }
        guard let start = anchor, start.accuracy <= 25, fix.time - start.time <= Self.expiry else {
            anchor = fix
            return nil
        }
        let elapsed = fix.time - start.time
        guard elapsed >= 5 else { return nil }
        let dx = (fix.lng - start.lng).remainder(dividingBy: 360) * cos(start.lat * .pi / 180)
        let meters = hypot(fix.lat - start.lat, dx) * 111_320
        guard meters > max(start.accuracy, fix.accuracy) else {
            guard elapsed >= 10, meters <= 3 else { return nil }
            anchor = fix
            return 0
        }
        anchor = fix
        return meters / elapsed
    }
}
