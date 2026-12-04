import AppIntents
#if !VOICE_ENTRY_EXTENSION
internal import VikashVoiceEntry
#endif

@available(iOS 18.0, *)
enum VoiceEntryDestination: String, AppEnum {
  case expense

  static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Registro por voz")
  static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .expense: DisplayRepresentation(title: "Registrar Gasto")
  ]
}

@available(iOS 18.0, *)
struct OpenVoiceEntryIntent: OpenIntent {
  static let title: LocalizedStringResource = "Registrar Gasto"
  static let openAppWhenRun = true
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication

  @Parameter(title: "Destino")
  var target: VoiceEntryDestination

  init() {}

  init(target: VoiceEntryDestination) {
    self.target = target
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    #if !VOICE_ENTRY_EXTENSION
    VikashVoiceEntryModule.requestOpen()
    #endif
    return .result()
  }
}
