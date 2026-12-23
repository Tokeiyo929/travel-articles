import SwiftUI

struct LibraryView: View {
    let book: Journal
    @Environment(Session.self) private var session
    @Environment(\.dynamicTypeSize) private var size
    @FocusState private var searching: Bool

    var body: some View {
        @Bindable var session = session
        let results = book.matching(session.query)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 24) {
                if !searching && session.query.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Label("旅行手记", systemImage: "mountain.2")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(.tint)
                        Text("山河手帖")
                            .font(.system(.largeTitle, design: .serif, weight: .bold))
                            .accessibilityAddTraits(.isHeader)
                        Text("\(book.trips.count) 篇手帖 · \(book.cities.count) 座城市 · \(Set(book.cities.map(\.country)).count) 个国家")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("搜索城市、景点或正文", text: $session.query)
                        .focused($searching)
                        .submitLabel(.search)
                        .autocorrectionDisabled()
                    if !session.query.isEmpty {
                        Button("清空搜索", systemImage: "xmark.circle.fill") { session.query = "" }
                            .labelStyle(.iconOnly)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                }
                .padding(.horizontal, 12)
                .frame(minHeight: 46)
                .background(.quaternary, in: .rect(cornerRadius: 14))

                if results.isEmpty {
                    ContentUnavailableView.search(text: session.query)
                }
                ForEach(results) { trip in
                    NavigationLink(value: trip.id) {
                        VStack(alignment: .leading, spacing: 12) {
                            LocalImage(path: trip.cover, pixels: 1080, fill: true)
                                .aspectRatio(1.65, contentMode: .fit)
                                .clipShape(.rect(cornerRadius: 16))
                                .accessibilityHidden(true)
                            ViewThatFits(in: .horizontal) {
                                HStack {
                                    Label(trip.location, systemImage: "mappin.and.ellipse")
                                    Spacer()
                                    Text(trip.date)
                                }.fixedSize(horizontal: false, vertical: true)
                                VStack(alignment: .leading) {
                                    Text(trip.location)
                                    Text(trip.date)
                                }
                            }
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            Text(trip.title)
                                .font(.system(.title2, design: .serif, weight: .semibold))
                            Text(trip.excerpt)
                                .font(.body)
                                .foregroundStyle(.secondary)
                                .lineSpacing(4)
                                .lineLimit(size.isAccessibilitySize ? nil : 3)
                        }
                        .multilineTextAlignment(.leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                    Divider()
                }
            }
            .frame(maxWidth: 700)
            .padding(20)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}
