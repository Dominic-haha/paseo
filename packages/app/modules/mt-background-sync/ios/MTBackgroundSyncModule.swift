import ExpoModulesCore
import Network
import UIKit

// UIKit may revoke the grant at any time. Keep one bounded task for the
// current handoff, and never renew it while the app is in the background.
public final class MTBackgroundSyncModule: Module {
  private var monitor: NWPathMonitor?
  private var lastPath: NWPath?
  private var enabled = false
  private var grant = UIBackgroundTaskIdentifier.invalid
  private var deadline: DispatchWorkItem?

  public func definition() -> ModuleDefinition {
    Name("MTBackgroundSync")
    Events("onSyncTick", "onNetworkChange")
    OnStartObserving("onNetworkChange") { [weak self] in
      DispatchQueue.main.async { self?.watchPath() }
    }
    OnStopObserving("onNetworkChange") { [weak self] in
      DispatchQueue.main.async { self?.stopWatchingPath() }
    }

    AsyncFunction("setEnabled") { (value: Bool) in
      self.enabled = value
      if !value { self.finish() }
    }.runOnQueue(.main)

    OnAppEntersBackground { [weak self] in self?.begin() }
    OnAppEntersForeground { [weak self] in self?.finish() }
    OnDestroy { [weak self] in
      guard let self else { return }
      DispatchQueue.main.async {
        self.stopWatchingPath()
        self.finish()
      }
    }
  }

  private func watchPath() {
    guard monitor == nil else { return }
    let watcher = NWPathMonitor()
    monitor = watcher
    watcher.pathUpdateHandler = { [weak self, weak watcher] path in
      guard let self, let watcher, self.monitor === watcher else { return }
      defer { self.lastPath = path }
      // Ignore initial delivery and changes to cost or DNS on the same interface.
      guard path.status == .satisfied, let previous = self.lastPath else { return }
      let interfaces: [NWInterface.InterfaceType] = [.wifi, .cellular, .wiredEthernet, .other]
      if previous.status != .satisfied || interfaces.contains(where: {
        path.usesInterfaceType($0) != previous.usesInterfaceType($0)
      }) {
        self.sendEvent("onNetworkChange", [:])
      }
    }
    watcher.start(queue: .main)
  }

  private func stopWatchingPath() {
    monitor?.cancel()
    monitor = nil
    lastPath = nil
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
