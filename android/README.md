# TIPSTARS Native Android Application

Native Kotlin & Jetpack Compose Android app (`com.tipstars.app`) connected directly to the shared TIPSTARS REST backend.

## Prerequisites
- JDK 17 (`JAVA_HOME` pointing to JDK 17)
- Android SDK Platform 35 (`platforms;android-35`) & Build Tools 35.0.0 (`build-tools;35.0.0`)
- `ANDROID_HOME` (or `android/local.properties` with `sdk.dir=/path/to/android-sdk`)

## API Base URL Configuration
- **Debug default**: `http://10.0.2.2:3000/` (connects Android Emulator to the local TIPSTARS dev server on port 3000).
- **Release default**: `https://tipstars.com/`.
- Override either build type by setting `TIPSTARS_API_BASE_URL` before running Gradle:
  ```bash
  TIPSTARS_API_BASE_URL="https://ais-dev-ak5ybqwworxr3f2bexrgg2-863038413559.europe-west2.run.app/" ./gradlew assembleDebug
  ```

## Build & Test Commands
Run from inside `android/`:

```bash
# Run JVM unit tests (MockWebServer, DTO serialization, offline read cache, currency formatting)
./gradlew testDebugUnitTest

# Build installable debug APK
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk

# Build Android App Bundle (AAB)
./gradlew bundleRelease
# Output: android/app/build/outputs/bundle/release/app-release.aab
```

## Release Signing (Signed AAB)
Release signing is automatically enabled when either `android/keystore.properties` exists or the following environment variables are set:
- `TIPSTARS_KEYSTORE_PATH` (or `storeFile` in `keystore.properties`)
- `TIPSTARS_KEYSTORE_PASSWORD` (or `storePassword`)
- `TIPSTARS_KEY_ALIAS` (or `keyAlias`)
- `TIPSTARS_KEY_PASSWORD` (or `keyPassword`)

## Install Debug APK on Emulator or Device
```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
