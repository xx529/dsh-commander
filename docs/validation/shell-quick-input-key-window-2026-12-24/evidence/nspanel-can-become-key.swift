import AppKit

let app = NSApplication.shared
func probe(_ name: String, _ mask: NSWindow.StyleMask, panel: Bool) {
    let rect = NSRect(x: 0, y: 0, width: 200, height: 100)
    let w: NSWindow = panel
        ? NSPanel(contentRect: rect, styleMask: mask, backing: .buffered, defer: false)
        : NSWindow(contentRect: rect, styleMask: mask, backing: .buffered, defer: false)
    print("\(name): class=\(type(of: w)) canBecomeKey=\(w.canBecomeKey) canBecomeMain=\(w.canBecomeMain)")
}
probe("NSWindow borderless", [.borderless], panel: false)
probe("NSPanel borderless", [.borderless], panel: true)
probe("NSPanel borderless+nonactivating", [.borderless, .nonactivatingPanel], panel: true)
probe("NSPanel titled+nonactivating", [.titled, .nonactivatingPanel], panel: true)
probe("NSWindow borderless nonactivating? (invalid)", [.borderless], panel: false)
