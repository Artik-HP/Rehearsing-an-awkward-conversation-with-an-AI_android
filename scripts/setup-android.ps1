$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$toolsRoot = Join-Path $projectRoot '.tools'
New-Item -ItemType Directory -Path $toolsRoot -Force | Out-Null
$jdkPath = Join-Path $toolsRoot 'jdk'
if (!(Test-Path -LiteralPath (Join-Path $jdkPath 'bin/java.exe'))) {
  $release = Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse'
  $package = $release[0].binary.package
  $archive = Join-Path $toolsRoot 'jdk.zip'
  Write-Output 'Downloading isolated JDK 21...'
  Invoke-WebRequest -UseBasicParsing -Uri $package.link -OutFile $archive
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLower() -ne $package.checksum.ToLower()) { throw 'JDK checksum mismatch' }
  $unpacked = Join-Path $toolsRoot 'jdk-unpacked'
  Expand-Archive -LiteralPath $archive -DestinationPath $unpacked -Force
  $source = Get-ChildItem -LiteralPath $unpacked -Directory | Select-Object -First 1
  Move-Item -LiteralPath $source.FullName -Destination $jdkPath
}
$sdkPath = Join-Path $toolsRoot 'android-sdk'
$sdkManager = Join-Path $sdkPath 'cmdline-tools/latest/bin/sdkmanager.bat'
if (!(Test-Path -LiteralPath $sdkManager)) {
  [xml]$repository = (Invoke-WebRequest -UseBasicParsing 'https://dl.google.com/android/repository/repository2-1.xml').Content
  $remotePackage = $repository.SelectNodes("//*[local-name()='remotePackage']") | Where-Object { $_.path -like 'cmdline-tools;*' -and $_.channelRef.ref -eq 'channel-0' } | Select-Object -First 1
  $archiveInfo = $remotePackage.archives.archive | Where-Object { $_.'host-os' -eq 'windows' } | Select-Object -First 1
  if (!$archiveInfo.complete.url) { throw 'Android command-line tools not found in official repository' }
  $archive = Join-Path $toolsRoot 'android-tools.zip'
  Write-Output 'Downloading Android command-line tools...'
  if (!(Test-Path -LiteralPath $archive) -or (Get-Item -LiteralPath $archive).Length -ne [long]$archiveInfo.complete.size) {
    Invoke-WebRequest -UseBasicParsing -Uri ('https://dl.google.com/android/repository/' + $archiveInfo.complete.url) -OutFile $archive
  }
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA1).Hash.ToLower() -ne ([string]$archiveInfo.complete.checksum).ToLower()) { throw 'SDK checksum mismatch' }
  $unpacked = Join-Path $toolsRoot 'android-unpacked'
  Expand-Archive -LiteralPath $archive -DestinationPath $unpacked -Force
  New-Item -ItemType Directory -Path (Join-Path $sdkPath 'cmdline-tools') -Force | Out-Null
  Move-Item -LiteralPath (Join-Path $unpacked 'cmdline-tools') -Destination (Join-Path $sdkPath 'cmdline-tools/latest')
}
$env:JAVA_HOME = $jdkPath
$env:ANDROID_HOME = $sdkPath
$env:Path = (Join-Path $jdkPath 'bin') + ';' + $env:Path
$androidCli = Join-Path $sdkPath 'cmdline-tools/latest/bin/android.exe'
foreach ($sdkPackage in @('platform-tools','platforms/android-36','build-tools/36.0.0','build-tools/35.0.0')) {
  & $androidCli --no-metrics --sdk=$sdkPath sdk install $sdkPackage
  if ($LASTEXITCODE -ne 0) { throw "Android SDK installation failed: $sdkPackage" }
}
if (!(Test-Path -LiteralPath (Join-Path $sdkPath 'platforms/android-36/android.jar'))) { throw 'Android platform missing after setup' }
Write-Output 'Android toolchain ready in .tools (no global environment changes).'
