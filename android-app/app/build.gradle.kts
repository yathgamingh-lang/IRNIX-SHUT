plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.irnix.rivalri"
    compileSdk = 35

    val firebaseConfigFile = listOf(
        rootProject.file("../firebase-applet-config.json"),
        rootProject.file("firebase-applet-config.json"),
    ).firstOrNull { it.exists() }
    val firebaseConfigText = firebaseConfigFile?.readText().orEmpty()
    val firebaseApiKey = Regex("\\\"apiKey\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"")
        .find(firebaseConfigText)?.groupValues?.getOrNull(1)
        ?: (System.getenv("FIREBASE_API_KEY") ?: "")
    val firebaseProjectId = Regex("\\\"projectId\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"")
        .find(firebaseConfigText)?.groupValues?.getOrNull(1)
        ?: (System.getenv("FIREBASE_PROJECT_ID") ?: "")

    defaultConfig {
        applicationId = "com.irnix.rivalri"
        minSdk = 29
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

                buildConfigField("String", "FIREBASE_API_KEY", "\"$firebaseApiKey\"")
                buildConfigField("String", "FIREBASE_PROJECT_ID", "\"$firebaseProjectId\"")

        vectorDrawables {
            useSupportLibrary = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    debugImplementation("androidx.compose.ui:ui-tooling")
}
