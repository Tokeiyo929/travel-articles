import SwiftUI

struct ReaderView: View {
    let trip: Trip
    let next: Trip?
    @Environment(Session.self) private var session
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 23) {
                    VStack(alignment: .leading, spacing: 12) {
                        Text(trip.date).foregroundStyle(.secondary).font(.subheadline)
                        Text(trip.title)
                            .font(.system(.largeTitle, design: .serif, weight: .bold))
                            .accessibilityAddTraits(.isHeader)
                        Text(trip.spots.joined(separator: " · "))
                            .font(.callout)
                            .foregroundStyle(.secondary)
                    }
                    .id("top")
                    Divider()
                    ForEach(trip.blocks) { block in
                        section(block)
                    }
                    Divider()
                    if let next {
                        Button {
                            session.path = NavigationPath([next.id])
                        } label: {
                            VStack(alignment: .leading, spacing: 8) {
                                Label("下一篇", systemImage: "arrow.right")
                                    .font(.subheadline)
                                Text(next.title).font(.headline).multilineTextAlignment(.leading)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding()
                            .background(.quaternary, in: .rect(cornerRadius: 16))
                        }
                    }
                }
                .frame(maxWidth: 660)
                .padding(20)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle(trip.location)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button("回到顶部", systemImage: "arrow.up.to.line") {
                        withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo("top", anchor: .top) }
                    }
                    ShareLink(item: trip.shareText, subject: Text(trip.title))
                }
            }
        }
    }

    @ViewBuilder
    private func section(_ block: Trip.Block) -> some View {
        switch block.kind {
        case .heading:
            Text(block.text)
                .font(.system(.title2, design: .serif, weight: .bold))
                .foregroundStyle(.tint)
                .padding(.top, 10)
                .accessibilityAddTraits(.isHeader)
        case .paragraph, .item:
            Text((block.kind == .item ? "• " : "") + block.text)
                .font(.system(.body, design: .serif))
                .lineSpacing(8)
                .textSelection(.enabled)
        case .photos:
            if let indices = block.indices, !indices.isEmpty {
                PhotoStrip(trip: trip, indices: indices)
            }
        case .video:
            if let poster = block.poster, let path = block.path {
                VStack(spacing: 8) {
                    Button {
                        session.media = .video(path, block.text)
                    } label: {
                        LocalImage(path: poster, pixels: 960, fill: true)
                            .aspectRatio(16 / 9, contentMode: .fit)
                            .clipShape(.rect(cornerRadius: 12))
                            .overlay {
                                Image(systemName: "play.circle.fill")
                                    .font(.largeTitle)
                                    .foregroundStyle(.white, .black.opacity(0.6))
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("播放视频，\(block.text)")
                    Text(block.text).font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }
}
