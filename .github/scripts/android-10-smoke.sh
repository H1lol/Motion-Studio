#!/usr/bin/env bash
set -euo pipefail

artifact_dir="${GITHUB_WORKSPACE}/artifacts"
mkdir -p "$artifact_dir"

capture_logcat() {
  adb logcat -d -t 6000 > "$artifact_dir/android-10-logcat.txt" 2>/dev/null || true
}
trap capture_logcat EXIT

./gradlew :app:assembleDebug -Pemulator --stacktrace
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am force-stop com.motionstudio.app
adb shell am start -W -n com.motionstudio.app/.MainActivity

app_pid=""
for attempt in $(seq 1 30); do
  app_pid="$(adb shell pidof -s com.motionstudio.app | tr -d '\r' || true)"
  if [[ -n "$app_pid" ]]; then
    break
  fi
  sleep 1
done

if [[ -z "$app_pid" ]]; then
  echo "Motion Studio process did not stay alive after launch."
  exit 1
fi

adb exec-out screencap -p > "$artifact_dir/android-10-home.png"
capture_logcat

if grep -E "FATAL EXCEPTION|Process: com\\.motionstudio\\.app|Fatal signal" "$artifact_dir/android-10-logcat.txt"; then
  echo "Motion Studio emitted a fatal Android runtime error."
  exit 1
fi
