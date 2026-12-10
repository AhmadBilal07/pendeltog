import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

fun prop(name: String): String = (project.findProperty(name) as String?) ?: error("Missing gradle property $name")
fun quoted(v: String) = "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

// MET Norway rejects requests whose User-Agent has no real contact details, so a release must not ship the placeholder.
val buildsRelease = gradle.startParameter.taskNames.any { it.contains("Release", ignoreCase = true) }
if (buildsRelease && prop("trainclock.contact").endsWith(".invalid")) {
    error("Set trainclock.contact in gradle.properties (or ~/.gradle/gradle.properties) before building a release.")
}

android {
    namespace = "dev.trainclock.drammen"
    compileSdk = libs.versions.compileSdk.get().toInt()

    defaultConfig {
        applicationId = prop("trainclock.applicationId")
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionCode = 1
        versionName = "0.1.0"

        buildConfigField("String", "ENTUR_CLIENT_NAME", quoted(prop("trainclock.enturClientName")))
        buildConfigField("String", "CONTACT", quoted(prop("trainclock.contact")))
        buildConfigField("String", "MET_BASE_URL", quoted(prop("trainclock.metBaseUrl").trimEnd('/')))
        buildConfigField("String", "ORIGIN_STOP_PLACE", quoted(prop("trainclock.originStopPlace")))
        buildConfigField("String", "DESTINATION_STOP_PLACE", quoted(prop("trainclock.destinationStopPlace")))
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        debug {
            applicationIdSuffix = ".debug"
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    androidResources {
        // The display page embeds large textures; keep it uncompressed for fast WebView loading.
        noCompress += "html"
    }
    testOptions { unitTests.isReturnDefaultValues = true }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime)
    implementation(libs.androidx.lifecycle.viewmodel)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.datastore)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.okhttp)

    testImplementation(libs.junit)
}
