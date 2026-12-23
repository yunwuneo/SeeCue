-keep class com.newmeet.socialcollector.SocialCollectorPlugin { *; }
-keep class com.newmeet.socialcollector.SocialCollectorPlugin$CollectorJsBridge { *; }
-keepclassmembers class com.newmeet.socialcollector.SocialCollectorPlugin$CollectorJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
