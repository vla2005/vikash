import Foundation
import Security

public enum ApplePayImport {
  private struct Configuration: Codable {
    let profileId: String
    let apiBaseURL: String
    let activationId: UUID
    let destinationLabel: String
    let credential: String
  }

  private struct Purchase: Encodable {
    let requestId: UUID
    let walletTransactionId: String?
    let merchant: String
    let amount: Decimal
    let currency: String
    let occurredAt: String
  }

  private struct ImportResult: Decodable {
    let uuid: UUID?
    let needsDescription: Bool
  }

  private enum ImportError: LocalizedError {
    case disabled, invalidPurchase, unavailable, storage

    var errorDescription: String? {
      switch self {
      case .disabled: return "Ative ou reative o registro do Apple Pay no ViKash."
      case .invalidPurchase: return "Informe o estabelecimento e um valor válido em reais."
      case .unavailable: return "Não foi possível confirmar a compra. Confira o extrato do ViKash."
      case .storage: return "Não foi possível acessar a configuração segura do Apple Pay."
      }
    }
  }

  private static var keychainItem: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "com.vikash.apple-pay",
      kSecAttrAccount as String: "enrollment",
    ]
  }

  static func activationId(profileId: String, apiBaseURL: String) throws -> String? {
    let saved = try configuration()
    return saved?.profileId == profileId && saved?.apiBaseURL == apiBaseURL ? saved?.activationId.uuidString.lowercased() : nil
  }

  static func configure(profileId: String, apiBaseURL: String, activationId: String, destinationLabel: String,
                        credential: String) throws {
    guard endpoint(apiBaseURL) != nil, let id = UUID(uuidString: activationId) else { throw ImportError.unavailable }
    let saved = Configuration(profileId: profileId, apiBaseURL: apiBaseURL,
                              activationId: id, destinationLabel: destinationLabel, credential: credential)
    let data = try JSONEncoder().encode(saved)
    let status = SecItemUpdate(keychainItem as CFDictionary, [kSecValueData as String: data] as CFDictionary)
    if status == errSecSuccess { return }
    guard status == errSecItemNotFound else { throw ImportError.storage }

    var attributes = keychainItem
    attributes[kSecValueData as String] = data
    attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    guard SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess else { throw ImportError.storage }
  }

  static func disable(profileId: String, apiBaseURL: String) throws {
    guard try activationId(profileId: profileId, apiBaseURL: apiBaseURL) != nil else { return }
    let status = SecItemDelete(keychainItem as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw ImportError.storage }
  }

  public static func activeDestination() throws -> (id: UUID, label: String)? {
    try configuration().map { ($0.activationId, $0.destinationLabel) }
  }

  static func takeFinancialChange(profileId: String) -> Bool {
    let key = "vikash.apple-pay.refresh." + profileId
    let changed = UserDefaults.standard.bool(forKey: key)
    if changed { UserDefaults.standard.removeObject(forKey: key) }
    return changed
  }

  public static func record(activationId: UUID, amount: Double, merchant: String, currency: String,
                            occurredAt: Date, walletTransactionId: String?) async throws {
    guard let saved = try configuration(), saved.activationId == activationId,
          let url = endpoint(saved.apiBaseURL) else {
      throw ImportError.disabled
    }
    let name = merchant.trimmingCharacters(in: .whitespacesAndNewlines)
    guard currency == "BRL", !name.isEmpty, name.utf16.count <= 255, amount.isFinite,
          var decimal = Decimal(string: String(amount), locale: Locale(identifier: "en_US_POSIX")),
          decimal > 0 else { throw ImportError.invalidPurchase }
    var cents = Decimal()
    NSDecimalRound(&cents, &decimal, 2, .plain)
    guard decimal == cents else { throw ImportError.invalidPurchase }

    let date = DateFormatter()
    date.locale = Locale(identifier: "en_US_POSIX")
    date.calendar = Calendar(identifier: .gregorian)
    date.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
    let purchase = Purchase(requestId: UUID(), walletTransactionId: walletTransactionId,
                            merchant: name, amount: cents, currency: currency, occurredAt: date.string(from: occurredAt))

    var request = URLRequest(url: url, timeoutInterval: 12)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("ApplePay \(saved.credential)", forHTTPHeaderField: "Authorization")
    request.httpBody = try JSONEncoder().encode(purchase)

    let session = URLSession(configuration: .ephemeral)
    defer { session.finishTasksAndInvalidate() }
    let result: (Data, URLResponse)
    do {
      result = try await session.data(for: request)
    } catch let error as URLError where error.code == .networkConnectionLost || error.code == .timedOut {
      // Both attempts carry the same receipt ID, even if the first response was lost.
      result = try await session.data(for: request)
    }
    let (data, response) = result
    guard let status = (response as? HTTPURLResponse)?.statusCode else { throw ImportError.unavailable }
    if status == 401 { throw ImportError.disabled }
    guard status == 200 || status == 204 else { throw ImportError.unavailable }
    UserDefaults.standard.set(true, forKey: "vikash.apple-pay.refresh." + saved.profileId)
    if status == 200, let receipt = try? JSONDecoder().decode(ImportResult.self, from: data),
       receipt.needsDescription, let uuid = receipt.uuid {
      await ApplePayReviewNotifications.schedule(uuid: uuid, profileId: saved.profileId)
    }
  }

  private static func configuration() throws -> Configuration? {
    var query = keychainItem
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else { throw ImportError.storage }
    return try JSONDecoder().decode(Configuration.self, from: data)
  }

  private static func endpoint(_ baseURL: String) -> URL? {
    guard let parts = URLComponents(string: baseURL), parts.scheme == "https", parts.host != nil,
          parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil else { return nil }
    return parts.url?.appendingPathComponent("api/apple-pay/purchases")
  }
}
