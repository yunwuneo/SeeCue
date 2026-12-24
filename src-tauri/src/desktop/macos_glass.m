#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#include <stdbool.h>

/// Private protocol mirroring the subset of NSGlassEffectView properties used here
/// so we never emit a hard symbol reference to `_OBJC_CLASS_$_NSGlassEffectView`.
@protocol NMGlassEffectViewLike <NSObject>
@property (nonatomic, strong, nullable) NSView *contentView;
@property (nonatomic) CGFloat cornerRadius;
@property (nonatomic, copy, nullable) NSColor *tintColor;
@property (nonatomic) NSInteger style;
@end

/// Opaque warm canvas backing view for the right reading area.
/// Using a layer-backed view with dynamic appearance updates avoids resize flicker
/// and keeps GPU cost confined to the 236pt sidebar glass region.
@interface NMCanvasBackdropView : NSView
@end

@implementation NMCanvasBackdropView

- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        self.wantsLayer = YES;
        self.layerContentsRedrawPolicy = NSViewLayerContentsRedrawOnSetNeedsDisplay;
    }
    return self;
}

- (BOOL)wantsUpdateLayer {
    return YES;
}

- (void)updateLayer {
    NSAppearanceName best = [self.effectiveAppearance
        bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]];
    NSColor *color;
    if ([best isEqualToString:NSAppearanceNameDarkAqua]) {
        // #161412
        color = [NSColor colorWithSRGBRed:0x16 / 255.0
                                    green:0x14 / 255.0
                                     blue:0x12 / 255.0
                                    alpha:1.0];
    } else {
        // #FAF8F5
        color = [NSColor colorWithSRGBRed:0xFA / 255.0
                                    green:0xF8 / 255.0
                                     blue:0xF5 / 255.0
                                    alpha:1.0];
    }
    self.layer.backgroundColor = color.CGColor;
}

- (void)viewDidChangeEffectiveAppearance {
    [super viewDidChangeEffectiveAppearance];
    [self setNeedsDisplay:YES];
}

@end

static NSColor *nm_create_glass_tint_color(void) {
    return [NSColor colorWithName:nil
                  dynamicProvider:^NSColor * _Nonnull(NSAppearance * _Nonnull appearance) {
        NSAppearanceName best = [appearance
            bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]];
        if ([best isEqualToString:NSAppearanceNameDarkAqua]) {
            return [NSColor colorWithSRGBRed:0.114 green:0.102 blue:0.090 alpha:0.32];
        }
        return [NSColor colorWithSRGBRed:0.953 green:0.937 blue:0.914 alpha:0.28];
    }];
}

static NSView * _Nullable nm_find_direct_child(NSView *rootView, NSView *targetView) {
    NSView *cursor = targetView;
    while (cursor != nil && cursor.superview != rootView) {
        cursor = cursor.superview;
    }
    return cursor;
}

int nm_macos_major_version(void) {
    return (int)NSProcessInfo.processInfo.operatingSystemVersion.majorVersion;
}

bool nm_macos_is_glass_supported(void) {
    if (@available(macOS 26.0, *)) {
        return NSClassFromString(@"NSGlassEffectView") != Nil;
    }
    return false;
}

bool nm_macos_attach_glass(void *ns_window_ptr, void *wk_webview_ptr) {
    if (![NSThread isMainThread]) {
        return false;
    }
    if (!ns_window_ptr || !wk_webview_ptr || !nm_macos_is_glass_supported()) {
        return false;
    }

    NSWindow *window = (__bridge NSWindow *)ns_window_ptr;
    NSView *wkWebView = (__bridge NSView *)wk_webview_ptr;
    NSView *rootView = window.contentView;
    if (!rootView) {
        return false;
    }

    // Idempotency guard: avoid stacking duplicate backdrop views if called again.
    for (NSView *subview in rootView.subviews) {
        if ([subview isKindOfClass:[NMCanvasBackdropView class]]) {
            return true;
        }
    }

    // Validate and instantiate NSGlassEffectView before altering window/webview opacity
    // so a construction failure never leaves a half-initialized transparent window.
    Class glassCls = NSClassFromString(@"NSGlassEffectView");
    if (!glassCls) {
        return false;
    }

    NSView *glassView = [[glassCls alloc] initWithFrame:NSZeroRect];
    if (!glassView) {
        return false;
    }
    glassView.translatesAutoresizingMaskIntoConstraints = NO;

    // Preserve native titlebar / decorations; only enable transparency for glass compositing.
    window.opaque = NO;
    window.backgroundColor = [NSColor clearColor];

    @try {
        [wkWebView setValue:@NO forKey:@"drawsBackground"];
    } @catch (NSException *exception) {
        (void)exception;
    }

    id<NMGlassEffectViewLike> glass = (id<NMGlassEffectViewLike>)glassView;
    if ([glass respondsToSelector:@selector(setCornerRadius:)]) {
        glass.cornerRadius = 0.0;
    }
    // NSGlassEffectViewStyleRegular = 0 (never use Clear; do not call effectIsInteractive).
    if ([glass respondsToSelector:@selector(setStyle:)]) {
        glass.style = 0;
    }
    if ([glass respondsToSelector:@selector(setTintColor:)]) {
        glass.tintColor = nm_create_glass_tint_color();
    }
    if ([glass respondsToSelector:@selector(setContentView:)]) {
        glass.contentView = [[NSView alloc] initWithFrame:NSZeroRect];
    }

    NMCanvasBackdropView *canvasView = [[NMCanvasBackdropView alloc] initWithFrame:NSZeroRect];
    canvasView.translatesAutoresizingMaskIntoConstraints = NO;

    NSView *anchor = nm_find_direct_child(rootView, wkWebView);
    [rootView addSubview:glassView positioned:NSWindowBelow relativeTo:anchor];
    [rootView addSubview:canvasView positioned:NSWindowBelow relativeTo:anchor];

    [NSLayoutConstraint activateConstraints:@[
        [glassView.leftAnchor constraintEqualToAnchor:rootView.leftAnchor],
        [glassView.topAnchor constraintEqualToAnchor:rootView.topAnchor],
        [glassView.bottomAnchor constraintEqualToAnchor:rootView.bottomAnchor],
        [glassView.widthAnchor constraintEqualToConstant:236.0],

        [canvasView.leftAnchor constraintEqualToAnchor:glassView.rightAnchor],
        [canvasView.rightAnchor constraintEqualToAnchor:rootView.rightAnchor],
        [canvasView.topAnchor constraintEqualToAnchor:rootView.topAnchor],
        [canvasView.bottomAnchor constraintEqualToAnchor:rootView.bottomAnchor],
    ]];

    [canvasView setNeedsDisplay:YES];
    return true;
}

void nm_macos_set_appearance(void *ns_window_ptr, int mode) {
    if (![NSThread isMainThread] || !ns_window_ptr) {
        return;
    }
    NSWindow *window = (__bridge NSWindow *)ns_window_ptr;
    if (mode == 1) {
        window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
    } else if (mode == 2) {
        window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    } else {
        window.appearance = nil;
    }

    Class glassCls = NSClassFromString(@"NSGlassEffectView");
    NSView *rootView = window.contentView;
    if (rootView) {
        for (NSView *subview in rootView.subviews) {
            if ([subview isKindOfClass:[NMCanvasBackdropView class]]) {
                [subview setNeedsDisplay:YES];
            } else if (glassCls && [subview isKindOfClass:glassCls]) {
                id<NMGlassEffectViewLike> glass = (id<NMGlassEffectViewLike>)subview;
                if ([glass respondsToSelector:@selector(setTintColor:)]) {
                    glass.tintColor = nm_create_glass_tint_color();
                }
                [subview setNeedsDisplay:YES];
            }
        }
    }
}
