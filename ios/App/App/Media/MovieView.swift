import SwiftUI
import AVKit

struct MovieView: View {
    let path: String
    let caption: String
    @Environment(\.dismiss) private var dismiss
    @State private var player = AVPlayer()
    @State private var failed = false

    var body: some View {
        VStack {
            HStack {
                Spacer()
                Button("完成") { dismiss() }.padding()
            }
            if failed {
                ContentUnavailableView("视频无法播放", systemImage: "video.slash")
            } else {
                VideoPlayer(player: player)
                    .onReceive(NotificationCenter.default.publisher(for: .AVPlayerItemFailedToPlayToEndTime)) { event in
                        if let item = event.object as? AVPlayerItem, item === player.currentItem { failed = true }
                    }
            }
            Text(caption).font(.callout).padding()
        }
        .background(.black)
        .preferredColorScheme(.dark)
        .tint(.white)
        .task {
            let asset = AVURLAsset(url: Session.directory.appending(path: path))
            guard (try? await asset.load(.isPlayable)) == true else { failed = true; return }
            guard !Task.isCancelled else { return }
            player.replaceCurrentItem(with: AVPlayerItem(asset: asset))
            player.play()
        }
        .onDisappear {
            player.pause()
            player.replaceCurrentItem(with: nil)
        }
    }
}
