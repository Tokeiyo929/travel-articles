import SwiftUI

struct RootView: View {
    @State private var session = Session()

    var body: some View {
        ZStack {
            if let book = session.journal {
                NavigationStack(path: $session.path) {
                    TabView(selection: $session.tab) {
                        LibraryView(book: book)
                            .tabItem { Label("手帖", systemImage: "book") }
                            .tag(Session.Tab.journal)
                        AtlasView(book: book)
                            .tabItem { Label("足迹", systemImage: "map") }
                            .tag(Session.Tab.atlas)
                        TrackView()
                            .tabItem { Label("轨迹", systemImage: "point.topleft.down.to.point.bottomright.curvepath") }
                            .tag(Session.Tab.tracks)
                    }
                    .toolbar(.hidden, for: .navigationBar)
                    .navigationDestination(for: TrackDestination.self) { destination in
                        switch destination {
                        case .days:
                            TrackDaysView().toolbar(.visible, for: .navigationBar)
                        case .day(let day):
                            TrackView(day: day)
                                .navigationTitle(day)
                                .navigationBarTitleDisplayMode(.inline)
                                .toolbar(.visible, for: .navigationBar)
                        }
                    }
                    .navigationDestination(for: Int.self) { id in
                        if let trip = book.trip(id) {
                            ReaderView(trip: trip, next: book.next(after: id))
                                .id(id)
                                .toolbar(.visible, for: .navigationBar)
                        }
                    }
                }
                .fullScreenCover(item: $session.media) { media in
                    switch media {
                    case let .photos(trip, index):
                        GalleryView(trip: trip, index: index)
                    case let .video(path, caption):
                        MovieView(path: path, caption: caption)
                    }
                }
                .environment(session)
            } else if session.failed {
                ContentUnavailableView {
                    Label("未能读取手帖", systemImage: "book.closed")
                } description: {
                    Text("请检查安装包是否完整。")
                } actions: {
                    Button("重试") { Task { await session.load() } }
                }
            } else {
                ProgressView("正在展开手帖")
            }
        }
        .task {
            await session.load()
            if session.journal != nil && !TrackAPI.testing { TrackRecorder.shared.prepare() }
            #if DEBUG
            await AppChecks.run(session)
            #endif
        }
    }
}
