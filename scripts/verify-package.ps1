$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$appVersion = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
if ($appVersion -notmatch '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$') { throw 'Invalid application version' }
$apkPath = Join-Path $projectRoot "artifacts/android/rehearsal-$appVersion-debug.apk"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$secretValue = ''
$envPath = Join-Path $projectRoot '.env'
if (Test-Path -LiteralPath $envPath) {
  $envText = [System.IO.File]::ReadAllText($envPath)
  $secretMatch = [regex]::Match($envText, '(?m)^OPENROUTER_API_KEY=([^\r\n]+)')
  if ($secretMatch.Success) { $secretValue = $secretMatch.Groups[1].Value }
}
$archive = [System.IO.Compression.ZipFile]::OpenRead($apkPath)
try {
  foreach ($entry in $archive.Entries) {
    if ($entry.FullName -match '(^|/)\.env($|[./])') { throw 'Environment file found in APK' }
    if ($secretValue) {
      $reader = [System.IO.StreamReader]::new($entry.Open())
      try { if ($reader.ReadToEnd().Contains($secretValue)) { throw "Secret found in package entry: $($entry.FullName)" } }
      finally { $reader.Dispose() }
    }
  }
  $configEntry = $archive.GetEntry('assets/capacitor.config.json')
  $reader = [System.IO.StreamReader]::new($configEntry.Open())
  try { $config = $reader.ReadToEnd() | ConvertFrom-Json }
  finally { $reader.Dispose() }
  if ($config.loggingBehavior -ne 'none') { throw 'Capacitor logging must be disabled' }
} finally { $archive.Dispose() }
$env:JAVA_HOME = Join-Path $projectRoot '.tools/jdk'
& (Join-Path $projectRoot '.tools/android-sdk/build-tools/36.0.0/apksigner.bat') verify --verbose $apkPath
if ($LASTEXITCODE -ne 0) { throw 'APK signature invalid' }
$hashAlgorithm = [System.Security.Cryptography.SHA256]::Create()
$apkStream = [System.IO.File]::OpenRead($apkPath)
try { $apkHash = [System.BitConverter]::ToString($hashAlgorithm.ComputeHash($apkStream)).Replace('-', '').ToLowerInvariant() }
finally { $apkStream.Dispose(); $hashAlgorithm.Dispose() }
$report = [ordered]@{ date = [DateTime]::UtcNow.ToString('o'); apk = $apkPath; bytes = (Get-Item -LiteralPath $apkPath).Length; sha256 = $apkHash; environmentFileInApk = $false; suppliedKeyInApk = $false; capacitorLogging = $config.loggingBehavior; signatureVerified = $true }
$report | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $projectRoot "artifacts/android/package-verification-$appVersion.json") -Encoding utf8
Write-Output 'APK signature, secret exclusion, and disabled bridge logging verified.'
