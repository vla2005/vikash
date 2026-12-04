import ExpoModulesCore
import Foundation
import os

public final class VikashVoiceEntryModule: Module {
  private static let openNotification = Notification.Name("VikashOpenVoiceEntry")
  private static let pendingLaunch = OSAllocatedUnfairLock(initialState: false)
  private var observer: NSObjectProtocol?

  public static func requestOpen() {
    pendingLaunch.withLock { $0 = true }
    NotificationCenter.default.post(name: openNotification, object: nil)
  }

  public func definition() -> ModuleDefinition {
    Name("VikashVoiceEntry")
    Events("onOpenVoiceEntry")

    AsyncFunction("newRequestId") { UUID().uuidString }
    AsyncFunction("takePendingLaunch") {
      Self.pendingLaunch.withLock { pending in
        let requested = pending
        pending = false
        return requested
      }
    }

    OnStartObserving {
      observer = NotificationCenter.default.addObserver(
        forName: Self.openNotification, object: nil, queue: nil
      ) { [weak self] _ in
        self?.sendEvent("onOpenVoiceEntry")
      }
    }
    OnStopObserving { stopObservingLaunch() }
    OnDestroy { stopObservingLaunch() }
  }

  private func stopObservingLaunch() {
    if let observer {
      NotificationCenter.default.removeObserver(observer)
      self.observer = nil
    }
  }
}
