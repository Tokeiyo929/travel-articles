import Foundation

struct Trip: Decodable, Identifiable, Sendable {
    let id: Int
    let title, date, location, cover, excerpt: String
    let spots: [String]
    let blocks: [Block]
    let photos: [Photo]

    struct Photo: Decodable, Sendable {
        let path, caption: String
        let ratio: Double
    }

    struct Block: Decodable, Identifiable, Sendable {
        enum Kind: String, Decodable, Sendable {
            case heading, paragraph, item, photos, video
        }
        let id: Int
        let kind: Kind
        let text: String
        let path, poster: String?
        let indices: [Int]?
    }

    var searchText: String {
        ([title, location, date, excerpt] + spots + blocks.map(\.text) + photos.map(\.caption))
            .joined(separator: "\n")
    }

    var shareText: String {
        let paragraphs = blocks.map { block in
            if let indices = block.indices {
                return indices.map { "〔\(photos[$0].caption)〕" }.joined(separator: "\n")
            }
            return block.kind == .item ? "• " + block.text : block.text
        }
        return (["《\(title)》", "\(location) · \(date)"] + paragraphs).joined(separator: "\n\n")
    }
}
