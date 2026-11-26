-keepattributes *Annotation*
-keepattributes Signature
-keepattributes InnerClasses
-keepattributes EnclosingMethod

-keepclassmembers class * {
    @kotlinx.serialization.Serializable *;
}
-keep @kotlinx.serialization.Serializable class com.tipstars.app.data.remote.** { *; }
-keepclassmembers class com.tipstars.app.data.remote.** { *; }
