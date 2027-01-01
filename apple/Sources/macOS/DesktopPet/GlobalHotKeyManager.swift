import Carbon
import Foundation

/// Carbon owns the handler registration for the lifetime of this manager.
@MainActor
final class GlobalHotKeyManager {
    static let shortcutLabel = "⌥⇧C"

    private let registration: Registration?

    var isRegistered: Bool { registration != nil }

    init(action: @escaping @MainActor () -> Void) {
        registration = Registration(action: action)
    }

    private final class Registration {
        private static let hotKeyID = EventHotKeyID(signature: 0x53435545, id: 1) // SCUE

        private var hotKey: EventHotKeyRef?
        private var handler: EventHandlerRef?
        private let action: @MainActor () -> Void

        init?(action: @escaping @MainActor () -> Void) {
            self.action = action
            var event = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            // InstallApplicationEventHandler is a C macro for this call.
            let installStatus = InstallEventHandler(
                GetApplicationEventTarget(),
                { _, event, context in
                    guard let event, let context else { return OSStatus(eventNotHandledErr) }
                    var id = EventHotKeyID()
                    let status = GetEventParameter(
                        event, OSType(kEventParamDirectObject), OSType(typeEventHotKeyID),
                        nil, MemoryLayout<EventHotKeyID>.size, nil, &id
                    )
                    guard status == noErr, id.signature == Registration.hotKeyID.signature,
                          id.id == Registration.hotKeyID.id else { return OSStatus(eventNotHandledErr) }
                    let registration = Unmanaged<Registration>.fromOpaque(context).takeUnretainedValue()
                    Task { @MainActor [weak registration] in registration?.action() }
                    return noErr
                },
                1, &event, Unmanaged.passUnretained(self).toOpaque(), &handler
            )
            guard installStatus == noErr else { return nil }
            let registrationStatus = RegisterEventHotKey(
                UInt32(kVK_ANSI_C), UInt32(optionKey | shiftKey), Self.hotKeyID,
                GetApplicationEventTarget(), 0, &hotKey
            )
            guard registrationStatus == noErr else {
                if let handler { RemoveEventHandler(handler) }
                handler = nil
                return nil
            }
        }

        deinit {
            if let hotKey { UnregisterEventHotKey(hotKey) }
            if let handler { RemoveEventHandler(handler) }
        }
    }
}
