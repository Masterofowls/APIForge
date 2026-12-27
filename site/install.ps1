# Installs the newest APIForge release on Windows, for the current user.
#
#   irm https://masterofowls.github.io/APIForge/install.ps1 | iex
#
# A script block keeps variables and settings out of the caller's session.
# No "exit" here: with "iex" it would close the window.
& {
  $ErrorActionPreference = 'Stop'
  # The progress bar makes downloads in Windows PowerShell many times slower.
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol =
    [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  if (-not [Environment]::Is64BitOperatingSystem) {
    throw 'APIForge: there is a build for 64-bit Windows only.'
  }
  if (Get-Process -Name apiforge -ErrorAction SilentlyContinue) {
    throw 'APIForge: the program is running. Quit it (also from the tray) and run the command again.'
  }

  $release = Invoke-RestMethod 'https://api.github.com/repos/Masterofowls/APIForge/releases/latest' -TimeoutSec 30
  $asset = $release.assets | Where-Object { $_.name -like '*_x64-setup.exe' } | Select-Object -First 1
  if (-not $asset) { throw 'APIForge: the latest release has no installer for Windows.' }
  if ($asset.digest -notlike 'sha256:?*') {
    throw 'APIForge: the release has no checksum for this file, nothing was installed.'
  }

  $work = Join-Path ([IO.Path]::GetTempPath()) "apiforge-$([Guid]::NewGuid())"
  $null = New-Item -ItemType Directory -Path $work
  try {
    $file = Join-Path $work $asset.name
    Write-Host "APIForge: downloading $($asset.name)"
    Invoke-WebRequest $asset.browser_download_url -OutFile $file -UseBasicParsing -TimeoutSec 600
    if ("sha256:$((Get-FileHash $file -Algorithm SHA256).Hash)" -ne $asset.digest) {
      throw 'APIForge: the checksum does not match, nothing was installed.'
    }
    Write-Host 'APIForge: installing'
    $setup = Start-Process $file -ArgumentList '/S' -Wait -PassThru
    if ($setup.ExitCode -ne 0) { throw "APIForge: the installer failed with code $($setup.ExitCode)." }
    Write-Host 'APIForge: done. Start it from the Start menu.'
  } finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
}
