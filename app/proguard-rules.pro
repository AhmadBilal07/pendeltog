# No reflection-based serialization is used (JsonElement tree only).
# Readable stack traces from release crashes.
-keepattributes SourceFile,LineNumberTable
# Keep the @JavascriptInterface fallback bridge methods.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
