plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.motionstudio.app"
    compileSdk = 35
    ndkVersion = "27.0.12077973"

    defaultConfig {
        applicationId = "com.motionstudio.app"
        minSdk = 29
        targetSdk = 35
        versionCode = 16
        versionName = "2026.1.14"

        externalNativeBuild {
            cmake {
                cppFlags += listOf("-std=c++17", "-fexceptions", "-frtti")
                arguments += listOf("-DMS_BUILD_TESTS=OFF", "-DANDROID_STL=c++_shared")
            }
        }
        ndk {
            // Arm64 plus the 32-bit ARM slice, so a budget phone that only runs
            // 32-bit binaries can install the same APK. The extra slice costs
            // about 0.6 MB of native code. Build the emulator variant with
            // -Pemulator to swap the 32-bit slice for x86_64.
            abiFilters += if (project.hasProperty("emulator")) {
                listOf("arm64-v8a", "x86_64")
            } else {
                listOf("arm64-v8a", "armeabi-v7a")
            }
        }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    buildFeatures {
        compose = true
        // Diagnostics reports the installed version, so BuildConfig must exist.
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }

    // AGP compiles Java at 1.8 here, so kotlinc has to match it.
    kotlinOptions {
        jvmTarget = "1.8"
    }

    buildTypes {
        release {
            // The installable build. R8 removes the Compose and material-icons
            // classes the app never references (the extended icon set alone is
            // tens of MB of dex), and shrinkResources drops unused fonts and
            // drawables. Signed with the debug key so it can be sideloaded.
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    packaging {
        jniLibs {
            // Uncompressed .so files are mapped straight from the APK, so the
            // installer copies nothing and the loader mmaps one file.
            useLegacyPackaging = false
        }
        resources {
            // Nothing reads the merged dependency metadata at runtime.
            excludes += listOf("META-INF/*.version", "META-INF/com/android/build/gradle/**")
        }
    }

    dependenciesInfo {
        // Both blobs only describe the build to Play; they cost space in a
        // sideloaded APK.
        includeInApk = false
        includeInBundle = false
    }
}

// --- Bundled web UI ---------------------------------------------------------
// The WebView loads the Vite build of the repository-root UI. `syncWebUi`
// rebuilds that UI from src/ and mirrors the output into assets/web on every
// build, so the bundle inside the APK cannot fall behind the TypeScript
// sources it is generated from.
val webUiRoot: File = generateSequence(project.projectDir) { it.parentFile }
    .firstOrNull { it.resolve("vite.config.ts").isFile }
    ?: error("Cannot locate the web UI (vite.config.ts) above ${project.projectDir}")
val webUiDist: File = webUiRoot.resolve("dist")
val webUiAssets: Directory = layout.projectDirectory.dir("src/main/assets/web")
val npmExecutable: String =
    if (System.getProperty("os.name").startsWith("Win", ignoreCase = true)) "npm.cmd" else "npm"

val buildWebUi by tasks.registering(Exec::class) {
    group = "build"
    description = "Builds the TypeScript/Tailwind UI at ${webUiRoot.name} into dist/."
    workingDir = webUiRoot
    commandLine(npmExecutable, "run", "build")
    // The UI's npm dependencies are managed outside this Gradle build.
    doFirst {
        check(webUiRoot.resolve("node_modules/vite").isDirectory) {
            "Web UI dependencies are missing. Run `npm install` (or `bun install`) in " +
                "$webUiRoot first."
        }
    }
    inputs.dir(webUiRoot.resolve("src")).withPropertyName("webUiSources")
    inputs.file(webUiRoot.resolve("index.html")).withPropertyName("webUiIndex")
    inputs.file(webUiRoot.resolve("vite.config.ts")).withPropertyName("webUiViteConfig")
    inputs.dir(webUiRoot.resolve("public")).withPropertyName("webUiPublic")
    outputs.dir(webUiDist)
}

val syncWebUi by tasks.registering(Sync::class) {
    group = "build"
    description = "Copies the built UI into assets/web, dropping stale bundles."
    dependsOn(buildWebUi)
    from(webUiDist)
    into(webUiAssets)
}

// AGP merges src/main/assets after preBuild, so the copy is always in place
// before packaging. Depending on preBuild (rather than assemble) covers every
// variant, the unit-test tasks and the IDE's build action.
tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(syncWebUi) }

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation(project(":absenttimeline"))
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    debugImplementation("androidx.compose.ui:ui-tooling")

    testImplementation("junit:junit:4.13.2")
    // Real org.json on the JVM test classpath; android.jar only has stubs.
    testImplementation("org.json:json:20240303")
}
