plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "org.picu.collector"
    compileSdk = 34
    defaultConfig {
        applicationId = "org.picu.collector"
        minSdk = 29
        targetSdk = 34
        versionCode = 372
        versionName = "3.7.2"
    }
    signingConfigs {
        create("picu") {   // fixed key kept in the project so every new build installs OVER the old one (no uninstall, stored PDFs kept)
            storeFile = file("picu-collector.keystore"); storePassword = "picucollector"; keyAlias = "picu"; keyPassword = "picucollector"
        }
    }
    buildTypes {
        debug { signingConfig = signingConfigs.getByName("picu") }
        release { isMinifyEnabled = false; signingConfig = signingConfigs.getByName("picu") }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    androidResources { noCompress += listOf("js", "html", "png") }
}
dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.11.0")
}
