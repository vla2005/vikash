import ExpoModulesCore
import Foundation
import os

public final class VikashVoiceEntryModule: Module {
  private static let openNotification = Notification.Name("VikashOpenVoiceEntry")
  private static let pendingLaunch = OSAllocatedUnfairLock(initialState: false)
  private var observer: NSObjectProtocol?
  private var reviewObserver: NSObjectProtocol?

  public static func requestOpen() {
    pendingLaunch.withLock { $0 = true }
    NotificationCenter.default.post(name: openNotification, object: nil)
  }

  public func definition() -> ModuleDefinition {
    Name("VikashVoiceEntry")
    Events("onOpenVoiceEntry", "onApplePayReview")

    AsyncFunction("newRequestId") { UUID().uuidString }
    AsyncFunction("takeApplePayReview") { (profileId: String) in
      ApplePayReviewNotifications.takeRoute(profileId: profileId)
    }.runOnQueue(.main)
    AsyncFunction("hasApplePayReviewNotifications") { (promise: Promise) in
      Task { promise.resolve(await ApplePayReviewNotifications.hasPermission()) }
    }
    AsyncFunction("requestApplePayReviewNotifications") { (promise: Promise) in
      Task {
        do { promise.resolve(try await ApplePayReviewNotifications.requestPermission()) }
        catch { promise.reject(error) }
      }
    }.runOnQueue(.main)
    AsyncFunction("takeApplePayFinancialChange") { (profileId: String) in
      ApplePayImport.takeFinancialChange(profileId: profileId)
    }.runOnQueue(.main)
    AsyncFunction("applePayActivationId") { (profileId: String, apiBaseURL: String) in
      try ApplePayImport.activationId(profileId: profileId, apiBaseURL: apiBaseURL)
    }.runOnQueue(.main)
    AsyncFunction("configureApplePay") {
      (profileId: String, apiBaseURL: String, activationId: String, destinationLabel: String, credential: String) in
      try ApplePayImport.configure(profileId: profileId, apiBaseURL: apiBaseURL,
                                  activationId: activationId, destinationLabel: destinationLabel, credential: credential)
    }.runOnQueue(.main)
    AsyncFunction("disableApplePay") { (profileId: String, apiBaseURL: String) in
      try ApplePayImport.disable(profileId: profileId, apiBaseURL: apiBaseURL)
    }.runOnQueue(.main)
    AsyncFunction("takePendingLaunch") {
      Self.pendingLaunch.withLock { pending in
        let requested = pending
        pending = false
        return requested
      }
    }

    OnStartObserving("onOpenVoiceEntry") {
      observer = NotificationCenter.default.addObserver(
        forName: Self.openNotification, object: nil, queue: nil
      ) { [weak self] _ in
        self?.sendEvent("onOpenVoiceEntry")
      }
    }
    OnStopObserving("onOpenVoiceEntry") { stopObservingLaunch() }
    OnStartObserving("onApplePayReview") {
      reviewObserver = NotificationCenter.default.addObserver(
        forName: ApplePayReviewNotifications.opened, object: nil, queue: nil
      ) { [weak self] _ in self?.sendEvent("onApplePayReview") }
    }
    OnStopObserving("onApplePayReview") { stopObservingReview() }
    OnDestroy {
      stopObservingLaunch()
      stopObservingReview()
    }
  }

  private func stopObservingLaunch() {
    if let observer {
      NotificationCenter.default.removeObserver(observer)
      self.observer = nil
    }
  }

  private func stopObservingReview() {
    if let reviewObserver {
      NotificationCenter.default.removeObserver(reviewObserver)
      self.reviewObserver = nil
    }
  }
}
