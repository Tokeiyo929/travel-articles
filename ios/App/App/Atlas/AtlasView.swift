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
                }
                .labelStyle(.iconOnly)
                .frame(minWidth: 44, minHeight: 44)
                Button("全览", systemImage: "scope") {
                    if let geometry { camera = .rect(geometry.overview) }
                    transitName = nil
                    session.selectedRoute = nil
                }
                .labelStyle(.iconOnly)
                .frame(minWidth: 44, minHeight: 44)
            }.padding(.horizontal).padding(.vertical, 10)

            if let geometry {
                map(geometry)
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

    private func map(_ geometry: AtlasGeometry) -> some View {
        MapReader { proxy in
            Map(position: $camera, interactionModes: [.pan, .zoom]) {
                if showTracks {
                    ForEach(geometry.tracks) { line in
                        MapPolyline(coordinates: line.points)
                            .stroke(.brown.opacity(0.48), lineWidth: 2)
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
