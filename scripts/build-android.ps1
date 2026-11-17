param([switch]$SkipWebBuild, [string]$ArtifactSuffix = '')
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
$appVersion = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
if ($appVersion -notmatch '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$') { throw 'Invalid application version' }
if ($ArtifactSuffix -and $ArtifactSuffix -notmatch '^-[a-z0-9-]+$') { throw 'Invalid APK artifact suffix' }
$apkTarget = Join-Path $projectRoot "artifacts/android/rehearsal-$appVersion$ArtifactSuffix-debug.apk"
Copy-Item -LiteralPath 'android/app/build/outputs/apk/debug/app-debug.apk' -Destination $apkTarget -Force
$hashAlgorithm = [System.Security.Cryptography.SHA256]::Create()
$apkStream = [System.IO.File]::OpenRead($apkTarget)
try { $apkHash = [System.BitConverter]::ToString($hashAlgorithm.ComputeHash($apkStream)).Replace('-', '').ToLowerInvariant() }
finally { $apkStream.Dispose(); $hashAlgorithm.Dispose() }
Write-Output "APK: $apkTarget"
Write-Output "SHA256: $apkHash"
