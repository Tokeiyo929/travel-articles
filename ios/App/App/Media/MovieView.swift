import SwiftUI
import AVKit

struct MovieView: View {
    let path: String
    let caption: String
    @Environment(\.dismiss) private var dismiss
    @State private var player = AVPlayer()
    @State private var failed = false
    @State private var loading = true
    @State private var attempt = 0

    var body: some View {
        VStack {
            HStack {
                Spacer()
                Button("完成") { dismiss() }.padding()
            }
            if failed {
                ContentUnavailableView {
                    Label("视频无法播放", systemImage: "video.slash")
                } description: {
                    Text(TrackAPI.signedIn ? "请检查网络连接" : "请先在轨迹页登录")
                } actions: {
                    Button("重试") { attempt += 1 }
                }
            } else if loading {
                ProgressView("正在加载视频…").frame(maxHeight: .infinity)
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
        .task(id: attempt) {
            failed = false
            loading = true
            guard let file = try? await MediaStore.shared.file(path) else { failed = true; return }
            let asset = AVURLAsset(url: file)
            guard (try? await asset.load(.isPlayable)) == true else { failed = true; return }
            guard !Task.isCancelled else { return }
            player.replaceCurrentItem(with: AVPlayerItem(asset: asset))
            loading = false
            player.play()
        }
        .onDisappear {
            player.pause()
            player.replaceCurrentItem(with: nil)
        }
    }
}
