import SwiftUI
import WidgetKit

@main
struct VoiceEntryControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.vikash.voice-entry") {
      ControlWidgetButton(action: OpenVoiceEntryIntent(target: .expense)) {
        Label("Registrar Gasto", systemImage: "mic.fill")
      }
    }
    .displayName("Registrar Gasto")
    .description("Abre o ViKash para registrar um lançamento por voz.")
  }
}
