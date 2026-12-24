import ExpoModulesCore
import UIKit

// UIKit may revoke the grant at any time. Keep one bounded task for the
// current handoff, and never renew it while the app is in the background.
public final class MTBackgroundSyncModule: Module {
  private var enabled = false
  private var grant = UIBackgroundTaskIdentifier.invalid
  private var deadline: DispatchWorkItem?

  public func definition() -> ModuleDefinition {
    Name("MTBackgroundSync")
    Events("onSyncTick")

    AsyncFunction("setEnabled") { (value: Bool) in
      self.enabled = value
      if !value { self.finish() }
    }.runOnQueue(.main)

    OnAppEntersBackground { [weak self] in self?.begin() }
    OnAppEntersForeground { [weak self] in self?.finish() }
    OnDestroy { [weak self] in
      guard let self else { return }
      DispatchQueue.main.async { self.finish() }
    }
  }

  private func begin() {
    guard enabled, grant == .invalid else { return }
    grant = UIApplication.shared.beginBackgroundTask(withName: "Finish MT Relay sync") { [weak self] in
      self?.finish()
    }
    guard grant != .invalid else { return }
    let work = DispatchWorkItem { [weak self] in self?.finish() }
    deadline = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 22, execute: work)
  }

  private func finish() {
    deadline?.cancel()
    deadline = nil
    guard grant != .invalid else { return }
    let id = grant
    grant = .invalid
    UIApplication.shared.endBackgroundTask(id)
  }
}
