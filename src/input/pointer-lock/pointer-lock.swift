// Pointer lock for a terminal game on macOS. A terminal cannot capture the
// mouse, so this helper keeps the cursor at the centre of the terminal window
// and prints how far it moved each poll, as "dx dy" lines in screen points.
//
// stdin commands: "lock" (the frontmost window's app becomes the target),
// "unlock". Locking pauses whenever another app is in front. EOF exits, so
// the cursor is never left trapped if the game dies.
import AppKit
import CoreGraphics
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

let pollMicros: useconds_t = 2_000
let state = NSLock()
var wantLock = false
var targetPid: pid_t = -1

/** The frontmost normal window: its owner and bounds. */
func frontWindow() -> (pid: pid_t, rect: CGRect)? {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
  for info in list {
    guard (info[kCGWindowLayer as String] as? Int) == 0,
          let pid = info[kCGWindowOwnerPID as String] as? pid_t,
          let bounds = info[kCGWindowBounds as String] as? NSDictionary,
          let rect = CGRect(dictionaryRepresentation: bounds) else { continue }
    return (pid, rect)
  }
  return nil
}

func warp(_ p: CGPoint) {
  CGWarpMouseCursorPosition(p)
  // Re-associating right after a warp cancels the 0.25 s input freeze macOS applies to warps.
  CGAssociateMouseAndMouseCursorPosition(1)
}

Thread.detachNewThread {
  while let line = readLine() {
    state.lock()
    switch line.trimmingCharacters(in: .whitespaces) {
    case "lock":
      wantLock = true
      targetPid = frontWindow()?.pid ?? -1
    case "unlock":
      wantLock = false
    default:
      break
    }
    state.unlock()
  }
  exit(0)
}

var centred = false
var window: (pid: pid_t, rect: CGRect)? = nil
var lastWindowCheck = Date.distantPast

while true {
  usleep(pollMicros)
  state.lock()
  let locking = wantLock
  let target = targetPid
  state.unlock()
  if !locking { centred = false; continue }

  if Date().timeIntervalSince(lastWindowCheck) > 0.05 {
    window = frontWindow()
    lastWindowCheck = Date()
  }
  guard let front = window, front.pid == target else { centred = false; continue }
  let centre = CGPoint(x: front.rect.midX, y: front.rect.midY)
  guard let location = CGEvent(source: nil)?.location else { continue }
  if !centred {
    warp(centre)
    centred = true
    continue
  }
  let dx = location.x - centre.x
  let dy = location.y - centre.y
  if dx != 0 || dy != 0 {
    print("\(dx) \(dy)")
    warp(centre)
  }
}
