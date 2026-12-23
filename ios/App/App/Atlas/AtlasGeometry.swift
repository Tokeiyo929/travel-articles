import MapKit
import SwiftUI

struct AtlasGeometry {
    struct Line: Identifiable {
        let id: Int
        let points: [CLLocationCoordinate2D]
    }

    let tracks: [Line]
    let routes: [Line]
    let overview: MKMapRect

    init(_ book: Journal) {
        // MapKit receives geographic coordinates. Don't reuse offsets baked into other map tiles.
        func coordinates(_ pairs: [[Double]]) -> [CLLocationCoordinate2D] {
            pairs.compactMap { pair in
                guard pair.count == 2 else { return nil }
                return CLLocationCoordinate2D(latitude: pair[0], longitude: pair[1])
            }
        }
        tracks = book.tracks.enumerated().map { Line(id: $0.offset, points: coordinates($0.element)) }
        routes = book.routes.map { Line(id: $0.id, points: coordinates($0.points)) }
        overview = Self.bounds(book.cities.map { .init(latitude: $0.lat, longitude: $0.lng) })
    }

    static func bounds(_ points: [CLLocationCoordinate2D]) -> MKMapRect {
        guard !points.isEmpty else { return .world }
        let rect = points.reduce(MKMapRect.null) { result, coordinate in
            result.union(MKMapRect(origin: MKMapPoint(coordinate), size: MKMapSize(width: 1, height: 1)))
        }
        return rect.insetBy(dx: -max(60000, rect.width * 0.19), dy: -max(60000, rect.height * 0.25))
    }

    @MainActor func hit(_ tap: CGPoint, proxy: MapProxy) -> Int? {
        // Measure the actual screen-space segment, with a wider target than the drawn stroke.
        var nearest: Int?
        var limit: CGFloat = 14
        for line in routes {
            var previous: CGPoint?
            for point in line.points {
                let end = proxy.convert(point, to: .local)
                defer { previous = end }
                guard let a = previous, let b = end else { continue }
                let dx = b.x - a.x, dy = b.y - a.y
                let length = dx * dx + dy * dy
                guard length > 0 else { continue }
                let dot = (tap.x - a.x) * dx + (tap.y - a.y) * dy
                let t = max(0, min(1, dot / length))
                let distance = hypot(tap.x - a.x - t * dx, tap.y - a.y - t * dy)
                if distance < limit {
                    nearest = line.id
                    limit = distance
                }
            }
        }
        return nearest
    }
}
