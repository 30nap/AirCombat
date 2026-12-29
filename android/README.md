# Open Skies for Android

The APK contains the game, Three.js, menu art and fonts. The app uses a fullscreen Android
System WebView with WebGL 2. A local request handler reads APK assets from a single origin.
There is no network permission, external file access or JavaScript-to-Java interface.

## Playing

Use Android 8.0 or later with an up-to-date System WebView or Chrome and a GPU that supports
WebGL 2. Start with **Fast** graphics, the default for Android. The settings button in the main
menu also offers **Balanced** and **Detailed** for faster devices.

- Hold **Track** with your left thumb to pursue the selected enemy. Tap **Target** to switch.
- Tap **Missile** when the bracket turns green. Hold **Gun** in short bursts for close combat.
- Tap **Flare** when an incoming missile is within 1.9 km.
- For manual flight, drag the stick down to climb or up to dive. Slide the throttle on the right.
- Back closes a dialog, pauses or resumes a flight, returns from the debrief, or exits from the menu.
  Switching apps pauses flight and releases held controls. Best scores are saved on the device.

## Building

Open this directory in Android Studio with JDK 17 or 21, Gradle 8.9, Android SDK Platform 35
and Build Tools 35.0.0. The Gradle sync task packages the shared game from the parent directory.
Keep the checkout intact. No npm installation, web server or separate copy of the game is needed.

With Gradle on PATH and ANDROID_HOME set, run these commands from this directory.

```sh
gradle :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Local test builds use development signing keys. Android only accepts in-place updates with
the same application ID and signing key. Keep your release key private and outside the checkout.
Uninstalling the app clears its saved data.

## Verification

Run `npm test` from the repository root with Node 22.15+ or 24+. To exercise the Android layout
in a browser, serve the repo and open `/?android=1`. On hardware, verify launch in airplane mode,
simultaneous tracking and firing, background pause, Back, score persistence and Free Flight.
