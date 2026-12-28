import SwiftUI

struct GalleryView: View {
    let trip: Trip
    @State private var index: Int
    @State private var shareFile: URL?
    @Environment(\.dismiss) private var dismiss

    init(trip: Trip, index: Int) {
        self.trip = trip
        _index = State(initialValue: index)
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("\(index + 1) / \(trip.photos.count)").monospacedDigit()
                Spacer()
                if let shareFile, shareFile.lastPathComponent == trip.photos[index].path {
                    ShareLink(item: shareFile)
                        .labelStyle(.iconOnly)
                        .accessibilityLabel("分享当前照片")
                        .frame(minWidth: 44, minHeight: 44)
                }
                Button("关闭", systemImage: "xmark.circle.fill") { dismiss() }
                    .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44)
            }
            .padding(.horizontal)
            TabView(selection: $index) {
                ForEach(trip.photos.indices, id: \.self) { i in
                    ZoomPhoto(photo: trip.photos[i]).tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            Text(trip.photos[index].caption)
                .font(.callout)
                .multilineTextAlignment(.center)
                .padding()
        }
        .background(.black)
        .foregroundStyle(.white)
        .tint(.white)
        .preferredColorScheme(.dark)
        .task(id: index) {
            shareFile = nil
            let file = try? await MediaStore.shared.file(trip.photos[index].path)
            if !Task.isCancelled { shareFile = file }
        }
    }
}

private struct ZoomPhoto: View {
    let photo: Trip.Photo
    @State private var scale = 1.0
    @State private var offset = CGSize.zero
    @GestureState private var drag = CGSize.zero
    @GestureState private var magnification = 1.0

    var body: some View {
        GeometryReader { bounds in
            LocalImage(path: photo.path, pixels: 2560)
                .scaleEffect(max(1, min(5, scale * magnification)))
                .offset(x: offset.width + drag.width, y: offset.height + drag.height)
                .contentShape(.rect)
                .gesture(MagnifyGesture()
                    .updating($magnification) { value, state, _ in state = value.magnification }
                    .onEnded { value in
                        scale = max(1, min(5, scale * value.magnification))
                        offset = .zero
                    })
                .gesture(DragGesture()
                    .updating($drag) { value, state, _ in state = value.translation }
                    .onEnded { value in
                        let x = (scale - 1) * bounds.size.width / 2
                        let y = (scale - 1) * bounds.size.height / 2
                        offset = CGSize(width: max(-x, min(x, offset.width + value.translation.width)),
                                        height: max(-y, min(y, offset.height + value.translation.height)))
                    }, including: scale > 1 ? .all : .subviews)
                .onTapGesture(count: 2) { toggleZoom() }
                .accessibilityLabel(photo.caption)
                .accessibilityAction(named: "切换缩放") { toggleZoom() }
        }
        .clipped()
        .onDisappear { scale = 1; offset = .zero }
    }

    private func toggleZoom() {
        scale = scale > 1 ? 1 : 2
        offset = .zero
    }
}
