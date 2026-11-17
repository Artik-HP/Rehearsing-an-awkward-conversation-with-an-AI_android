param([string]$ArtifactSuffix = '')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$appVersion = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
if ($appVersion -notmatch '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$') { throw 'Invalid application version' }
if ($ArtifactSuffix -and $ArtifactSuffix -notmatch '^-[a-z0-9-]+$') { throw 'Invalid APK artifact suffix' }
$apkPath = Join-Path $projectRoot "artifacts/android/rehearsal-$appVersion$ArtifactSuffix-debug.apk"
$buildTools = Join-Path $projectRoot '.tools/android-sdk/build-tools/36.0.0'
$versionParts = ($appVersion -split '-', 2)[0] -split '\.'
$expectedVersionCode = [int]$versionParts[0] * 10000 + [int]$versionParts[1] * 100 + [int]$versionParts[2]
$badging = & (Join-Path $buildTools 'aapt2.exe') dump badging $apkPath
if ($LASTEXITCODE -ne 0) { throw 'Unable to read APK package metadata' }
$package = [regex]::Match(($badging -join "`n"), "(?m)^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'(?=\s|$)")
if (!$package.Success -or $package.Groups[1].Value -ne 'com.artik.rehearsal' -or
    [int]$package.Groups[2].Value -ne $expectedVersionCode -or $package.Groups[3].Value -ne $appVersion) {
  throw 'APK package name, version name or version code differs from the expected build'
}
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
$signature = & (Join-Path $buildTools 'apksigner.bat') verify --verbose --print-certs $apkPath
if ($LASTEXITCODE -ne 0) { throw 'APK signature invalid' }
$signer = [regex]::Match(($signature -join "`n"), '(?im)^Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})$')
if (!$signer.Success) { throw 'Unable to identify the APK signing certificate' }
$hashAlgorithm = [System.Security.Cryptography.SHA256]::Create()
$apkStream = [System.IO.File]::OpenRead($apkPath)
try { $apkHash = [System.BitConverter]::ToString($hashAlgorithm.ComputeHash($apkStream)).Replace('-', '').ToLowerInvariant() }
finally { $apkStream.Dispose(); $hashAlgorithm.Dispose() }
$report = [ordered]@{
  date = [DateTime]::UtcNow.ToString('o')
  apk = $apkPath
  bytes = (Get-Item -LiteralPath $apkPath).Length
  sha256 = $apkHash
  applicationId = $package.Groups[1].Value
  versionName = $appVersion
  versionCode = $expectedVersionCode
  signerSha256 = $signer.Groups[1].Value
  environmentFileInApk = $false
  suppliedKeyInApk = $false
  capacitorLogging = $config.loggingBehavior
  signatureVerified = $true
}
$report | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $projectRoot "artifacts/android/package-verification-$appVersion$ArtifactSuffix.json") -Encoding utf8
Write-Output "Verified com.artik.rehearsal $appVersion ($expectedVersionCode), signature, secret exclusion and disabled bridge logging."
