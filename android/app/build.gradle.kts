import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
}

// Eigener Schlüssel, liegt nur lokal. Ohne ihn lassen sich spätere Versionen nicht als Update installieren.
val signing = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

// Windows und Android tragen dieselbe Version, sie steht in package.json.
val release = (JsonSlurper().parse(rootProject.file("../package.json")) as Map<*, *>)["version"] as String

android {
    namespace = "local.iptv.player"
    compileSdk = 36

    defaultConfig {
        applicationId = "local.iptv.player"
        minSdk = 24
        targetSdk = 36
        versionCode = release.split('.').fold(0) { code, part -> code * 100 + part.toInt() }
        versionName = release
    }

    // Die Oberfläche ist dieselbe wie unter Windows und wird direkt von dort eingebunden.
    sourceSets["main"].assets.srcDirs("src/main/assets", "../../src/ui", "../../src/shared", "../../src/web")

    signingConfigs {
        if (signing.isNotEmpty()) create("own") {
            storeFile = rootProject.file(signing.getProperty("file"))
            storePassword = signing.getProperty("password")
            keyAlias = signing.getProperty("alias")
            keyPassword = signing.getProperty("password")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("own")
            // Eine APK für alles: Sticks laufen meist mit 32 Bit, neue Handys nur noch mit 64 Bit.
            ndk.abiFilters += listOf("armeabi-v7a", "arm64-v8a")
        }
        debug {
            ndk.abiFilters += listOf("x86", "x86_64") // Emulator
        }
    }
    packaging.jniLibs.useLegacyPackaging = true // komprimiert, die APK bleibt klein genug zum Verschicken
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures.buildConfig = true
}

dependencies {
    implementation("org.videolan.android:libvlc-all:3.7.8")
}
