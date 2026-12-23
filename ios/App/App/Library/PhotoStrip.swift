import SwiftUI

struct PhotoStrip: View {
    let trip: Trip
    let indices: [Int]
    @State private var page = 0
    @Environment(Session.self) private var session

    var body: some View {
        VStack(spacing: 9) {
            if indices.count == 1 {
                photo(indices[0])
                    .aspectRatio(trip.photos[indices[0]].ratio, contentMode: .fit)
            } else {
                TabView(selection: $page) {
                    ForEach(indices.indices, id: \.self) { i in
                        photo(indices[i]).tag(i)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                .aspectRatio(1.25, contentMode: .fit)
            }
            HStack(alignment: .firstTextBaseline) {
                Text(trip.photos[indices[page]].caption)
                if indices.count > 1 {
                    Spacer()
                    Text("\(page + 1)/\(indices.count)").monospacedDigit()
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
    }

    private func photo(_ index: Int) -> some View {
        let photo = trip.photos[index]
        return Button {
            session.media = .photos(trip, index)
        } label: {
            LocalImage(path: photo.path, pixels: 1280)
                .background(.quaternary)
                .clipShape(.rect(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("全屏查看，\(photo.caption)")
    }
}
