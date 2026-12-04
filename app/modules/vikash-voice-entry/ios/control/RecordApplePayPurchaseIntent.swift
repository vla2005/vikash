import AppIntents
import Foundation
internal import VikashVoiceEntry

@available(iOS 18.0, *)
struct ApplePayDestination: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Destino no ViKash"
  static let defaultQuery = ApplePayDestinationQuery()
  let id: UUID
  let label: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(label)") }
}

@available(iOS 18.0, *)
struct ApplePayDestinationQuery: EntityQuery {
  func entities(for identifiers: [UUID]) async throws -> [ApplePayDestination] {
    try await suggestedEntities().filter { identifiers.contains($0.id) }
  }

  func suggestedEntities() async throws -> [ApplePayDestination] {
    guard let active = try ApplePayImport.activeDestination() else { return [] }
    return [ApplePayDestination(id: active.id, label: active.label)]
  }
}

@available(iOS 18.0, *)
struct RecordApplePayPurchaseIntent: AppIntent {
  static let title: LocalizedStringResource = "Registrar compra do Apple Pay"
  static let description: IntentDescription? = IntentDescription("Registra uma despesa na conta ou cartão escolhido no ViKash.")

  @available(iOS 26.0, *)
  static let supportedModes: IntentModes = .background

  @Parameter(title: "Destino no ViKash")
  var destination: ApplePayDestination

  @Parameter(title: "Valor")
  var amount: Double

  @Parameter(title: "Estabelecimento")
  var merchant: String

  @Parameter(title: "Moeda")
  var currency: String

  @Parameter(title: "Data da compra")
  var purchaseDate: Date?

  @Parameter(title: "ID da transação")
  var walletTransactionId: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Registrar \(\.$amount) \(\.$currency) em \(\.$merchant) no destino \(\.$destination)") {
      \.$purchaseDate
      \.$walletTransactionId
    }
  }

  func perform() async throws -> some IntentResult {
    try await ApplePayImport.record(activationId: destination.id, amount: amount, merchant: merchant, currency: currency,
                                    occurredAt: purchaseDate ?? Date(), walletTransactionId: walletTransactionId)
    return .result()
  }
}
