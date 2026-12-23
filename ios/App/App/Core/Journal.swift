import Foundation

struct Journal: Decodable, Sendable {
    let trips: [Trip]
    let cities: [City]
    let transit: [Place]
    let routes: [Journey]
    let tracks: [[[Double]]]

    struct Place: Decodable, Sendable {
        let name: String
        let lat, lng: Double
    }

    struct City: Decodable, Sendable {
        let name, country: String
        let lat, lng: Double
        let trip: Int?
        let days: Int
        let labelBelow: Bool
    }

    struct Journey: Decodable, Identifiable, Sendable {
        let id: Int
        let mode, date, no: String
        let from, to: Place
        let points: [[Double]]
        let trip: Int?

        var name: String { "\(from.name) → \(to.name)" }
        var symbol: String {
            switch mode {
            case "flight": "airplane"
            case "train": "tram.fill"
            default: "bus.fill"
            }
        }
    }

    static func load(from directory: URL) throws -> Journal {
        let data = try Data(contentsOf: directory.appending(path: "catalog.json"))
        let book = try JSONDecoder().decode(Self.self, from: data)
        guard !book.trips.isEmpty else { throw CocoaError(.fileReadCorruptFile) }
        return book
    }

    func trip(_ id: Int) -> Trip? {
        trips.first { $0.id == id }
    }

    func next(after id: Int) -> Trip? {
        guard trips.count > 1, let i = trips.firstIndex(where: { $0.id == id }) else { return nil }
        return trips[(i + 1) % trips.count]
    }

    func matching(_ query: String) -> [Trip] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !term.isEmpty else { return trips }
        return trips.filter { $0.searchText.localizedStandardContains(term) }
    }
}
