import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

// MARK: - PlatformClipboard

/// 跨平台剪贴板读写工具（兼容 UIPasteboard / NSPasteboard）。
public enum PlatformClipboard {
    public static func copyText(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #elseif os(macOS)
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(text, forType: .string)
        #endif
    }

    public static func readText() -> String? {
        #if os(iOS)
        return UIPasteboard.general.string
        #elseif os(macOS)
        return NSPasteboard.general.string(forType: .string)
        #else
        return nil
        #endif
    }

    public static func readImageData() -> Data? {
        #if os(iOS)
        guard let image = UIPasteboard.general.image else { return nil }
        return image.jpegData(compressionQuality: 0.9) ?? image.pngData()
        #elseif os(macOS)
        let pb = NSPasteboard.general
        if let png = pb.data(forType: .png), !png.isEmpty {
            return png
        }
        if let tiff = pb.data(forType: .tiff),
           let rep = NSBitmapImageRep(data: tiff),
           let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.9]) {
            return jpeg
        }
        if let image = NSImage(pasteboard: pb),
           let tiff = image.tiffRepresentation,
           let rep = NSBitmapImageRep(data: tiff),
           let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.9]) {
            return jpeg
        }
        return nil
        #else
        return nil
        #endif
    }
}

// MARK: - PlatformHaptics

/// 跨平台触觉反馈封装（iOS 调用 FeedbackGenerator，macOS 空实现）。
@MainActor
public enum PlatformHaptics {
    public static func selection() {
        #if os(iOS)
        let generator = UISelectionFeedbackGenerator()
        generator.selectionChanged()
        #endif
    }

    public static func success() {
        #if os(iOS)
        let generator = UINotificationFeedbackGenerator()
        generator.notificationOccurred(.success)
        #endif
    }

    public static func warning() {
        #if os(iOS)
        let generator = UINotificationFeedbackGenerator()
        generator.notificationOccurred(.warning)
        #endif
    }

    public static func lightImpact() {
        #if os(iOS)
        let generator = UIImpactFeedbackGenerator(style: .light)
        generator.impactOccurred()
        #endif
    }
}

// MARK: - PlatformDataImage

/// 安全将 JPEG / PNG / HEIC 二进制数据渲染为 SwiftUI Image。
public struct PlatformDataImage: View {
    public let data: Data

    public init(data: Data) {
        self.data = data
    }

    public var body: some View {
        #if os(iOS)
        if let uiImage = UIImage(data: data) {
            Image(uiImage: uiImage)
                .resizable()
                .scaledToFill()
        } else {
            fallback
        }
        #elseif os(macOS)
        if let nsImage = NSImage(data: data) {
            Image(nsImage: nsImage)
                .resizable()
                .scaledToFill()
        } else {
            fallback
        }
        #else
        fallback
        #endif
    }

    private var fallback: some View {
        ZStack {
            SeeCueColor.surface2
            Image(systemName: "photo")
                .font(.system(size: 16, weight: .regular))
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
    }
}

// MARK: - ImageAttachmentBar

/// 跨端图片附件栏：原生 PhotosPicker + 剪贴板贴图 + macOS 拖拽 + 缩略图横条与删除按钮。
public struct ImageAttachmentBar: View {
    @Binding public var images: [Data]
    public let maxCount: Int

    @State private var pickerItems: [PhotosPickerItem] = []
    @State private var isDropTargeted = false
    @State private var pasteHintMessage: String?

    public init(images: Binding<[Data]>, maxCount: Int = 6) {
        self._images = images
        self.maxCount = maxCount
    }

    private var remainingSlots: Int {
        max(0, maxCount - images.count)
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !images.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(Array(images.enumerated()), id: \.offset) { index, data in
                            ZStack(alignment: .topTrailing) {
                                PlatformDataImage(data: data)
                                    .frame(width: 56, height: 56)
                                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                                            .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                                    )

                                Button {
                                    PlatformHaptics.selection()
                                    withAnimation(.snappy(duration: 0.2)) {
                                        if images.indices.contains(index) {
                                            images.remove(at: index)
                                        }
                                    }
                                } label: {
                                    Image(systemName: "xmark")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(SeeCueColor.onAccent)
                                        .frame(width: 18, height: 18)
                                        .background(SeeCueColor.fg.opacity(0.78), in: Circle())
                                }
                                .buttonStyle(.plain)
                                .offset(x: 4, y: -4)
                                .accessibilityLabel("移除第 \(index + 1) 张截图")
                            }
                            .padding(.top, 4)
                            .padding(.trailing, 4)
                        }
                    }
                }
            }

            HStack(spacing: 8) {
                PhotosPicker(
                    selection: $pickerItems,
                    maxSelectionCount: max(1, remainingSlots),
                    matching: .images,
                    photoLibrary: .shared()
                ) {
                    Label("贴截图", systemImage: "photo.on.rectangle.angled")
                        .font(.caption)
                        .foregroundStyle(remainingSlots > 0 ? SeeCueColor.fgMuted : SeeCueColor.fgSubtle)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(SeeCueColor.surface, in: Capsule())
                        .overlay(
                            Capsule()
                                .strokeBorder(isDropTargeted ? SeeCueColor.accent : SeeCueColor.line, lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
                .disabled(remainingSlots == 0)

                Button {
                    pasteImageFromClipboard()
                } label: {
                    Label("粘贴图片", systemImage: "doc.on.clipboard")
                        .font(.caption)
                        .foregroundStyle(remainingSlots > 0 ? SeeCueColor.fgMuted : SeeCueColor.fgSubtle)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(SeeCueColor.surface, in: Capsule())
                        .overlay(
                            Capsule()
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
                .disabled(remainingSlots == 0)

                if !images.isEmpty {
                    Text("\(images.count)/\(maxCount)")
                        .font(.caption2)
                        .monospacedDigit()
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }

                Spacer(minLength: 0)

                if let pasteHintMessage {
                    Text(pasteHintMessage)
                        .font(.caption2)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .transition(.opacity)
                }
            }
        }
        .contentShape(Rectangle())
        .onChange(of: pickerItems) { _, newItems in
            guard !newItems.isEmpty else { return }
            Task { @MainActor in
                var appended: [Data] = []
                for item in newItems {
                    guard images.count + appended.count < maxCount else { break }
                    if let raw = try? await item.loadTransferable(type: Data.self) {
                        appended.append(normalizeImageData(raw))
                    }
                }
                if !appended.isEmpty {
                    PlatformHaptics.selection()
                    withAnimation(.snappy(duration: 0.22)) {
                        images.append(contentsOf: appended)
                    }
                }
                pickerItems = []
            }
        }
        #if os(macOS)
        .dropDestination(for: URL.self) { urls, _ in
            guard remainingSlots > 0 else { return false }
            var added = 0
            for url in urls {
                guard images.count < maxCount else { break }
                if let type = try? url.resourceValues(forKeys: [.contentTypeKey]).contentType,
                   type.conforms(to: .image),
                   let data = try? Data(contentsOf: url) {
                    images.append(normalizeImageData(data))
                    added += 1
                }
            }
            if added > 0 {
                PlatformHaptics.selection()
                return true
            }
            return false
        } isTargeted: { targeted in
            isDropTargeted = targeted
        }
        #endif
    }

    private func pasteImageFromClipboard() {
        guard remainingSlots > 0 else { return }
        if let raw = PlatformClipboard.readImageData() {
            PlatformHaptics.selection()
            withAnimation(.snappy(duration: 0.22)) {
                images.append(normalizeImageData(raw))
            }
            pasteHintMessage = nil
        } else {
            showTemporaryHint("剪贴板里没有图片")
        }
    }

    private func showTemporaryHint(_ text: String) {
        withAnimation(.easeInOut(duration: 0.18)) {
            pasteHintMessage = text
        }
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(1.8))
            withAnimation(.easeInOut(duration: 0.18)) {
                if pasteHintMessage == text {
                    pasteHintMessage = nil
                }
            }
        }
    }

    private func normalizeImageData(_ data: Data) -> Data {
        #if os(iOS)
        if let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.88) {
            return jpeg
        }
        return data
        #elseif os(macOS)
        if let nsImage = NSImage(data: data),
           let tiff = nsImage.tiffRepresentation,
           let rep = NSBitmapImageRep(data: tiff),
           let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.88]) {
            return jpeg
        }
        return data
        #else
        return data
        #endif
    }
}
