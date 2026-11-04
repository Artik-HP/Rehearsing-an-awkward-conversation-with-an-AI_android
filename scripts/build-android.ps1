param([switch]$SkipWebBuild)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$jdkPath = Join-Path $projectRoot '.tools/jdk'
$sdkPath = Join-Path $projectRoot '.tools/android-sdk'
if (!(Test-Path -LiteralPath (Join-Path $jdkPath 'bin/java.exe')) -or !(Test-Path -LiteralPath (Join-Path $sdkPath 'platforms/android-36/android.jar'))) {
  throw 'Run npm run android:setup first (or use Android Studio with JDK 21 and SDK 36).'
}
$env:JAVA_HOME = $jdkPath
$env:ANDROID_HOME = $sdkPath
$env:GRADLE_USER_HOME = Join-Path $projectRoot '.tools/gradle-cache'
$env:Path = (Join-Path $jdkPath 'bin') + ';' + $env:Path
$sdkLiteral = $sdkPath.Replace('\','/').Replace(':','\:')
[System.IO.File]::WriteAllText((Join-Path $projectRoot 'android/local.properties'), "sdk.dir=$sdkLiteral`n", [System.Text.UTF8Encoding]::new($false))
if (!$SkipWebBuild) { npm run build; if ($LASTEXITCODE -ne 0) { throw 'Web build failed' } }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw 'Capacitor sync failed' }
Push-Location -LiteralPath 'android'
try { & '.\gradlew.bat' --no-daemon --max-workers=2 '-Dorg.gradle.vfs.watch=false' '-Dorg.gradle.internal.instrumentation.agent=false' assembleDebug lintDebug; if ($LASTEXITCODE -ne 0) { throw 'Android build or lint failed' } }
finally { Pop-Location }
New-Item -ItemType Directory -Path 'artifacts/android' -Force | Out-Null
Copy-Item -LiteralPath 'android/app/build/outputs/apk/debug/app-debug.apk' -Destination 'artifacts/android/rehearsal-2.1.0-debug.apk' -Force
Get-FileHash -LiteralPath 'artifacts/android/rehearsal-2.1.0-debug.apk' -Algorithm SHA256 | Format-List
