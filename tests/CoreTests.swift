import Foundation

@main
enum CoreTests {
    static func checkMotion() {
        func fix(_ second: Int, _ kmh: Double, north: Double = 0, error: Double = 0.2) -> TravelMotion.Fix {
            .init(time: Double(second), lat: north / 111_320, lng: 0, accuracy: 4,
                  speed: kmh / 3.6, speedAccuracy: error)
        }
        let cases: [(Double, TravelMotion.Mode)] = [
            (0, .still), (4.8, .walking), (18, .cycling), (80, .vehicle),
            (300, .train), (830, .flight)
        ]
        for (speed, expected) in cases {
            var detector = TravelMotion()
            detector.update(fix(0, speed))
            precondition(detector.reading == nil)
            detector.update(fix(1, speed))
            detector.update(fix(2, speed))
            precondition(detector.reading?.mode == expected)
            precondition(abs((detector.reading?.kmh ?? -1) - speed) < 0.01)
        }
        var ride = TravelMotion()
        for t in 0...5 { ride.update(fix(t, 18)) }
        ride.update(fix(6, 900))
        precondition(ride.reading?.mode == .cycling && ride.reading?.kmh == 18)
        for t in 7...15 { ride.update(fix(t, 0)) }
        precondition(ride.reading?.mode == .cycling)
        for t in 16...25 { ride.update(fix(t, 0)) }
        precondition(ride.reading?.mode == .still)
        for t in 26...36 { ride.update(fix(t, 5)) }
        precondition(ride.reading?.mode == .walking)
        ride.update(fix(20, 800))
        precondition(ride.reading?.time == 36)
        precondition(ride.reading?.isCurrent(at: 67) == false)
        ride.update(fix(70, 260))
        precondition(ride.reading == nil)
        ride.update(fix(90, 270))
        precondition(ride.reading?.mode == .train)
        var fallback = TravelMotion()
        for t in 0...15 { fallback.update(fix(t, -1, north: Double(t) * 1.5)) }
        precondition(fallback.reading?.mode == .walking)
        var stopped = TravelMotion()
        for t in 0...30 { stopped.update(fix(t, 50, error: 40)) }
        precondition(stopped.reading?.mode == .still)
    }

    static func main() throws {
        checkMotion()
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let book = try Journal.load(from: root)
        precondition(book.trips.count >= 7)
        precondition(book.trips.map(\.date) == book.trips.map(\.date).sorted(by: >))
        precondition(book.matching("   ").count == book.trips.count)
        precondition(book.matching(" 东京 ").contains { $0.id == 4 })
        precondition(book.matching("not-a-place-423").isEmpty)
        precondition(book.next(after: -1) == nil)
        precondition(book.next(after: book.trips.last!.id)?.id == book.trips.first?.id)
        for trip in book.trips {
            precondition(trip.shareText.contains(trip.title))
            let pages = trip.blocks.flatMap { $0.indices ?? [] }
            precondition(pages == Array(trip.photos.indices))
            precondition(trip.photos.allSatisfy { $0.ratio > 0 })
            precondition(Set(trip.blocks.map(\.id)).count == trip.blocks.count)
        }
        for city in book.cities {
            if let id = city.trip { precondition(book.trip(id) != nil) }
            precondition(city.days > 0)
        }
        for route in book.routes {
            precondition(route.points.first == [route.from.lat, route.from.lng])
            precondition(route.points.last == [route.to.lat, route.to.lng])
        }
        let shanghai = GCJConverter.wgs84ToGcj02(lat: 31.1774276, lng: 121.5272106)
        precondition(abs(shanghai.lat - 31.17530398364597) < 1e-4 && abs(shanghai.lng - 121.5315426) < 1e-4)
        let tokyo = GCJConverter.wgs84ToGcj02(lat: 35.68, lng: 139.76)
        precondition(tokyo.lat == 35.68 && tokyo.lng == 139.76)
        print("Core regression passed")
    }
}
