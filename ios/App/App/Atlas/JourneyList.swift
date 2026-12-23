import SwiftUI

struct JourneyList: View {
    let book: Journal
    let select: (Journal.Journey) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List(book.routes) { journey in
                Button {
                    select(journey)
                } label: {
                    Label {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(journey.name).font(.headline).foregroundStyle(.primary)
                            Text(journey.date + "  " + journey.no)
                                .font(.subheadline).foregroundStyle(.secondary)
                        }.padding(.vertical, 4)
                    } icon: {
                        Image(systemName: journey.symbol)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint("在地图查看路线")
            }
            .navigationTitle("行程")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("完成") { dismiss() } }
            }
        }
    }
}
