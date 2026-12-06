import ExpoModulesCore
import Foundation
import UIKit
import UserNotifications

enum ApplePayReviewNotifications {
  static let categoryId = "vikash.apple-pay.review"
  static let actionId = "vikash.apple-pay.describe"
  static let opened = Notification.Name("VikashApplePayReviewOpened")
  private static let routeLock = NSLock()

  static func requestPermission() async throws -> Bool {
    try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert])
  }

  static func hasPermission() async -> Bool {
    let settings = await UNUserNotificationCenter.current().notificationSettings()
    return [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
  }

  static func schedule(uuid: UUID, profileId: String) async {
    let center = UNUserNotificationCenter.current()
    guard await hasPermission() else { return }
    let content = UNMutableNotificationContent()
    content.title = "Compra do Apple Pay registrada"
    content.body = "Adicione uma descrição para o ViKash classificar a compra."
    content.categoryIdentifier = categoryId
    content.userInfo = ["uuid": uuid.uuidString, "profileId": profileId]
    let id = categoryId + "." + uuid.uuidString
    let alreadyDelivered = await center.deliveredNotifications().contains { $0.request.identifier == id }
    if !alreadyDelivered {
      // Missing notification permissions or delivery failures never undo a committed purchase.
      try? await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }
  }

  static func takeRoute(profileId: String) -> String? {
    let key = routeKey(profileId)
    return routeLock.withLock {
      let value = UserDefaults.standard.string(forKey: key)
      UserDefaults.standard.removeObject(forKey: key)
      return value
    }
  }

  static func select(_ data: [AnyHashable: Any]) {
    guard let profileId = data["profileId"] as? String,
          let value = data["uuid"] as? String, let id = UUID(uuidString: value) else { return }
    routeLock.withLock {
      UserDefaults.standard.set(id.uuidString.lowercased(), forKey: routeKey(profileId))
    }
    NotificationCenter.default.post(name: opened, object: nil)
  }

  private static func routeKey(_ profileId: String) -> String {
    categoryId + ".route." + profileId
  }
}

public final class ApplePayNotificationSubscriber: ExpoAppDelegateSubscriber, UNUserNotificationCenterDelegate {
  public func application(_ application: UIApplication,
                          didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    let center = UNUserNotificationCenter.current()
    center.delegate = self
    let action = UNNotificationAction(identifier: ApplePayReviewNotifications.actionId,
                                      title: "Adicionar descrição", options: [.foreground])
    let category = UNNotificationCategory(identifier: ApplePayReviewNotifications.categoryId,
                                          actions: [action], intentIdentifiers: [])
    center.getNotificationCategories { existing in
      center.setNotificationCategories(existing.union([category]))
    }
    return true
  }

  public nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                                 withCompletionHandler completion: @escaping () -> Void) {
    let content = response.notification.request.content
    if content.categoryIdentifier == ApplePayReviewNotifications.categoryId,
       [UNNotificationDefaultActionIdentifier, ApplePayReviewNotifications.actionId].contains(response.actionIdentifier) {
      ApplePayReviewNotifications.select(content.userInfo)
    }
    completion()
  }

  public nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                                 withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
    completion(notification.request.content.categoryIdentifier == ApplePayReviewNotifications.categoryId ? [.banner, .list] : [])
  }
}
