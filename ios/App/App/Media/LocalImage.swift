import SwiftUI
import ImageIO

/// Decode a bounded thumbnail off the UI thread, even for the full-screen viewer.
private actor ImageStore {
    static let shared = ImageStore()
    private let cache = NSCache<NSString, UIImage>()

    init() {
        cache.totalCostLimit = 64 * 1024 * 1024
    }

    func image(path: String, pixels: Int) async -> UIImage? {
        let key = "\(path)#\(pixels)" as NSString
        if let cached = cache.object(forKey: key) { return cached }
        guard !Task.isCancelled, let url = try? await MediaStore.shared.file(path),
              !Task.isCancelled else { return nil }
        if let cached = cache.object(forKey: key) { return cached }
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: pixels
        ]
        guard let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }
        let value = UIImage(cgImage: cg)
        cache.setObject(value, forKey: key, cost: cg.height * cg.bytesPerRow)
        return value
    }
}

struct LocalImage: View {
    let path: String
    let pixels: Int
    var fill = false
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Color.clear.overlay {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .aspectRatio(contentMode: fill ? .fill : .fit)
            } else if failed {
                Label(TrackAPI.signedIn ? "图片加载失败" : "请先在轨迹页登录", systemImage: "photo.badge.exclamationmark")
                    .foregroundStyle(.secondary)
            } else {
                ProgressView()
            }
        }
        .clipped()
        .task(id: path) {
            image = nil
            failed = false
            let result = await ImageStore.shared.image(path: path, pixels: pixels)
            guard !Task.isCancelled else { return }
            image = result
            failed = result == nil
        }
        .onDisappear { image = nil }
    }
}
