import SwiftUI

/// Top of a record form: what is being recorded and what goes into it.
struct FormHeader: View {
    var kind: RecordKind

    var body: some View {
        Section {
            HStack(spacing: 14) {
                EdIcon(symbol: kind.symbol, tone: kind.ed, size: 48)
                VStack(alignment: .leading, spacing: 3) {
                    Text(t(kind.title)).font(Theme.display(20, .bold)).foregroundStyle(Theme.ink)
                    Text(t(kind.hint)).font(.subheadline).foregroundStyle(Theme.muted)
                }
                Spacer(minLength: 0)
            }
            .enter(0)
        }
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
        .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 0, trailing: 4))
    }
}

/// Big save button above the home indicator — where the thumb is, as in Apple's own forms
/// with one main action. The saved record goes to the outbox; the toast says where it is.
struct SaveBar: View {
    var title: String
    var symbol = "checkmark"
    var action: () -> Void
    @Environment(AppStore.self) private var store

    var body: some View {
        VStack(spacing: 6) {
            Button(action: action) {
                Label(title, systemImage: symbol)
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .foregroundStyle(.white)
                    .background(Theme.accent, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .shadow(color: Theme.accent.opacity(0.28), radius: 12, y: 6)
            }
            .buttonStyle(.pressable)
            if !store.online || store.serverDown {
                Label(t("Нет связи — запись сохранится на телефоне и отправится позже"), systemImage: "wifi.slash")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Theme.warning)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 6)
        .background(.bar)
    }
}
