import Foundation

@main
enum CoreTests {
    static func main() throws {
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
