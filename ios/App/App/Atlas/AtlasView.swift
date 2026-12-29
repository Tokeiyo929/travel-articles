import SwiftUI
import MapKit

struct AtlasView: View {
    let book: Journal
    @Environment(Session.self) private var session
    @State private var camera: MapCameraPosition = .automatic
    @State private var geometry: AtlasGeometry?
    @State private var transitName: String?
    @State private var showTracks = true
    @State private var showJourneys = true
    @State private var tracks = AtlasTracks()
    @State private var refresh = 0
    @State private var syncing = false
    @State private var trackMessage: String?

    var body: some View {
        @Bindable var session = session
        VStack(spacing: 0) {
            HStack {
                VStack(alignment: .leading) {
                    Text("旅行足迹").font(.title.bold()).accessibilityAddTraits(.isHeader)
                    Text("\(book.cities.count) 座城市 · \(book.cities.reduce(0) { $0 + $1.days }) 天")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                Menu("地图图层", systemImage: "square.3.layers.3d") {
                    Toggle("行程路线", isOn: $showJourneys)
                    Toggle("足迹轨迹", isOn: $showTracks)
                    if tracks.count > 0 { Text("\(tracks.count) 个定位点") }
                    Button("刷新足迹", systemImage: "arrow.clockwise") {
                        showTracks = true
                        refresh += 1
                    }.disabled(syncing)
                }
                .labelStyle(.iconOnly)
                .frame(minWidth: 44, minHeight: 44)
                Button("全览", systemImage: "scope") {
                    if let geometry { camera = .rect(overview(geometry)) }
                    transitName = nil
                    session.selectedRoute = nil
                }
                .labelStyle(.iconOnly)
                .frame(minWidth: 44, minHeight: 44)
            }.padding(.horizontal).padding(.vertical, 10)

            if let geometry {
                map(geometry)
                    .overlay(alignment: .topLeading) {
                        if showTracks, let trackMessage {
                            HStack(spacing: 6) {
                                if syncing { ProgressView().controlSize(.small) }
                                Text(trackMessage).font(.caption)
                            }
                            .padding(8).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))
                            .padding(8).allowsHitTesting(false)
                        }
                    }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            details
        }
        .task {
            if geometry == nil {
                let value = AtlasGeometry(book)
                camera = .rect(value.overview)
                geometry = value
            }
        }
        .task(id: session.tab == .atlas && showTracks ? refresh : nil) {
            guard session.tab == .atlas, showTracks else { return }
            await loadTracks()
        }
        .onChange(of: TrackRecorder.shared.latestPoint?.ts) {
            if session.tab == .atlas && showTracks && !syncing { refresh += 1 }
        }
        .onChange(of: showJourneys) {
            if !showJourneys { session.selectedRoute = nil; transitName = nil }
        }
        .sheet(isPresented: $session.showRoutes) {
            JourneyList(book: book) { journey in
                session.showRoutes = false
                transitName = nil
                session.selectedRoute = journey.id
                showJourneys = true
                if let line = geometry?.routes.first(where: { $0.id == journey.id }) {
                    camera = .rect(AtlasGeometry.bounds(line.points))
                }
            }
        }
    }

    private func overview(_ geometry: AtlasGeometry) -> MKMapRect {
        guard showTracks, !tracks.bounds.isNull else { return geometry.overview }
        let rect = tracks.bounds
        return geometry.overview.union(rect.insetBy(dx: -rect.width * 0.08, dy: -rect.height * 0.08))
    }

    @MainActor private func drawCachedTracks() async throws {
        let pending = TrackRecorder.shared.allPendingPoints().compactMap { AtlasPoint($0) }
        let value = try await AtlasStore.shared.tracks(pending: pending)
        try Task.checkCancellation()
        tracks = value
        if let geometry, !camera.positionedByUser, session.selectedRoute == nil {
            camera = .rect(overview(geometry))
        }
    }

    @MainActor private func loadTracks() async {
        guard TrackAPI.signedIn else {
            trackMessage = "请在轨迹页登录后同步足迹"
            return
        }
        syncing = true
        defer { syncing = false }
        var received = 0
        do {
            trackMessage = "正在同步足迹"
            let cachedCursor = try await AtlasStore.shared.cursor()
            if cachedCursor != tracks.cursor || TrackRecorder.shared.pendingCount > 0 {
                try await drawCachedTracks()
            }
            while true {
                try Task.checkCancellation()
                let page = try await AtlasStore.shared.nextPage()
                received += page.added
                if !page.more { break }
                trackMessage = "已同步 \(received) 个定位点"
                if tracks.count == 0 { try await drawCachedTracks() }
            }
            if received > 0 || TrackRecorder.shared.pendingCount > 0 { try await drawCachedTracks() }
            trackMessage = tracks.count == 0 ? "暂无足迹" : nil
        } catch {
            guard !Task.isCancelled else { return }
            try? await drawCachedTracks()
            trackMessage = TrackAPI.signedIn
                ? "同步中断 · 已加载 \(tracks.count) 个点，可从图层菜单刷新"
                : "请在轨迹页重新登录"
        }
    }

    private func map(_ geometry: AtlasGeometry) -> some View {
        MapReader { proxy in
            Map(position: $camera, interactionModes: [.pan, .zoom]) {
                if showTracks {
                    ForEach(tracks.segments) { segment in
                        MapPolyline(segment.line)
                            .stroke(.brown.opacity(0.48), lineWidth: 2)
                    }
                    ForEach(tracks.isolated.indices, id: \.self) { index in
                        Annotation("定位点", coordinate: tracks.isolated[index]) {
                            Circle().fill(.brown).frame(width: 5, height: 5)
                        }
                        .annotationTitles(.hidden)
                    }
                }
                if showJourneys {
                    ForEach(geometry.routes) { line in
                        let selected = session.selectedRoute == line.id
                        MapPolyline(coordinates: line.points)
                            .stroke(selected ? Color.accentColor : Color.secondary.opacity(0.7),
                                    lineWidth: selected ? 4 : 1.6)
                    }
                    ForEach(book.transit, id: \.name) { stop in
                        Annotation(stop.name, coordinate: .init(latitude: stop.lat, longitude: stop.lng)) {
                            Button {
                                session.selectedRoute = nil
                                transitName = stop.name
                            } label: {
                                Circle().fill(.secondary).frame(width: 8, height: 8)
                                    .padding(9).contentShape(.circle)
                            }
                            .accessibilityLabel("\(stop.name)，经停")
                        }
                        .annotationTitles(.hidden)
                    }
                }
                ForEach(book.cities, id: \.name) { city in
                    Annotation(city.name, coordinate: .init(latitude: city.lat, longitude: city.lng),
                               anchor: city.labelBelow ? .top : .bottom) {
                        cityMarker(city)
                    }
                    .annotationTitles(.hidden)
                }
            }
            .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
            .onTapGesture { point in
                guard showJourneys else { return }
                transitName = nil
                session.selectedRoute = geometry.hit(point, proxy: proxy)
            }
        }
    }

    private func cityMarker(_ city: Journal.City) -> some View {
        let ink = Color(red: 0.55, green: 0.21, blue: 0.12)
        let dot = Circle().fill(ink).frame(width: 7, height: 7).overlay(Circle().stroke(.white))
        return Button {
            if let id = city.trip { session.path = NavigationPath([id]) }
        } label: {
            VStack(spacing: 2) {
                if city.labelBelow { dot }
                Text(city.name).font(.caption.bold())
                    .fixedSize()
                    .padding(.horizontal, 9).padding(.vertical, 7)
                    .foregroundStyle(.white)
                    .background(ink, in: .capsule)
                    .shadow(radius: 2, y: 1)
                if !city.labelBelow { dot }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("阅读\(city.name)手帖")
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let leg = book.routes.first(where: { $0.id == session.selectedRoute }) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Label(leg.name, systemImage: leg.symbol).font(.headline)
                        Text(leg.date + "  " + leg.no).font(.callout).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if let id = leg.trip { NavigationLink("读手帖", value: id) }
                }.padding(.horizontal)
            } else if let transitName {
                Label("\(transitName) · 经停", systemImage: "mappin").padding(.horizontal)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    Button("行程", systemImage: "point.topleft.down.to.point.bottomright.curvepath") {
                        session.showRoutes = true
                    }
                    .buttonStyle(.borderedProminent)
                    ForEach(book.cities, id: \.name) { city in
                        if let id = city.trip {
                            NavigationLink(city.name, value: id).buttonStyle(.bordered)
                        }
                    }
                }
                .controlSize(.large)
                .padding(.horizontal)
            }
        }.padding(.vertical, 12)
    }
}
