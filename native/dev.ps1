# Runs cargo with the Rust version from rust-toolchain.toml, even when another
# Rust stands first in PATH.
[CmdletBinding()]
param(
    [ValidateSet('setup', 'run', 'format', 'check', 'test', 'contract', 'coverage', 'package', 'installer', 'publish')]
    [string]$Command = 'run',
    [Parameter(ValueFromRemainingArguments)]
    [string[]]$Rest
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# The packaging tool of Velopack. The version must match `velopack` in Cargo.toml.
$vpkVersion = '1.2.161'
$vpkHash = '2B56CE117F803FC70C103CB423BD040E395E40370F6FF6E10818E9FF9C26A323'

$channel = (Select-String -Path rust-toolchain.toml -Pattern '^channel = "(.+)"').Matches[0].Groups[1].Value
if ($Command -eq 'setup') {
    rustup toolchain install $channel --profile minimal --component clippy --component rustfmt --component llvm-tools --no-self-update
    exit $LASTEXITCODE
}
$cargo = rustup which cargo --toolchain $channel
if ($LASTEXITCODE) { throw "Rust $channel is not installed. Run: ./dev.ps1 setup" }
$savedPath = $env:PATH
$env:PATH = (Split-Path $cargo) + [IO.Path]::PathSeparator + $env:PATH

function Invoke-Checked([string]$Program) {
    Write-Host "> $Program $args" -ForegroundColor DarkGray
    & $Program @args
    if ($LASTEXITCODE) { throw "$Program ended with code $LASTEXITCODE" }
}

function Read-Setting([string]$File, [string]$Key) {
    (Select-String -Path $File -Pattern "^$Key = `"(.*)`"").Matches[0].Groups[1].Value
}

# `dotnet tool install vpk` needs the .NET SDK. The same package from the
# official release runs on the .NET Runtime 8 or later.
function Get-Vpk {
    $folder = Join-Path $PSScriptRoot "target/vpk-$vpkVersion"
    $majors = dotnet --list-runtimes | Select-String '^Microsoft\.NETCore\.App (\d+)\.' |
        ForEach-Object { [int]$_.Matches[0].Groups[1].Value }
    $major = 10, 9, 8 | Where-Object { $_ -in $majors } | Select-Object -First 1
    if (-not $major) { throw 'Install the .NET Runtime 8, 9, or 10: https://dotnet.microsoft.com/download' }
    $program = Join-Path $folder "tools/net$major.0/any/vpk.dll"
    # The folder alone proves nothing: the cache on GitHub keeps folders without their files.
    if (-not (Test-Path $program)) {
        $package = "$folder.zip"
        New-Item -ItemType Directory -Force target | Out-Null
        Write-Host "Downloading vpk $vpkVersion (140 MB)"
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest "https://github.com/velopack/velopack/releases/download/$vpkVersion/vpk.$vpkVersion.nupkg" -OutFile $package
        if ((Get-FileHash $package).Hash -ne $vpkHash) { throw "$package has a wrong checksum" }
        Expand-Archive $package $folder -Force
        Remove-Item $package
    }
    $program
}

# Puts the program and its backend into dist/<name>-<version>.
function New-Package {
    Push-Location ../backend
    try { Invoke-Checked uv run pyinstaller apiforge-backend.spec --noconfirm | Out-Host }
    finally { Pop-Location }
    # Writes a changed version from Cargo.toml to Cargo.lock, nothing else.
    Invoke-Checked cargo update --workspace --offline | Out-Host
    Invoke-Checked cargo build --release --locked | Out-Host
    $name = Read-Setting Cargo.toml name
    $folder = "dist/$name-$(Read-Setting Cargo.toml version)"
    # Files of an earlier build must not get into the package.
    if (Test-Path $folder) { Remove-Item $folder -Recurse }
    New-Item -ItemType Directory $folder | Out-Null
    Copy-Item "target/release/$name.exe" $folder
    Copy-Item ../backend/dist/apiforge-backend "$folder/backend" -Recurse
    $folder
}

try {
    switch ($Command) {
        'run' { Invoke-Checked cargo run '--' @Rest }
        'format' { Invoke-Checked cargo fmt }
        'check' {
            Invoke-Checked cargo fmt --check
            Invoke-Checked cargo clippy --all-targets --locked '--' -D warnings
        }
        'test' { Invoke-Checked cargo test --locked @Rest }
        # Starts the backend from ../backend and checks its answers.
        'contract' { Invoke-Checked cargo test --locked --test contract '--' --ignored @Rest }
        # Needs: cargo install cargo-llvm-cov
        'coverage' { Invoke-Checked cargo llvm-cov --locked --html --output-dir coverage }
        'package' {
            $folder = New-Package
            Compress-Archive -Path "$folder/*" -DestinationPath "$folder.zip" -Force
            Write-Host "$folder.zip"
        }
        # Builds Setup.exe and the update packages in releases/.
        # Pass more options of `vpk pack` after the command, for example --signParams.
        'installer' {
            $vpk = Get-Vpk
            $folder = New-Package
            $id = Read-Setting app.toml id
            $runtime = if ((rustc -vV) -match '^host: aarch64') { 'win-arm64' } else { 'win-x64' }
            Invoke-Checked dotnet $vpk pack --packId $id --aumid $id --runtime $runtime `
                --packVersion (Read-Setting Cargo.toml version) `
                --packTitle (Read-Setting app.toml name) `
                --packDir $folder --mainExe "$(Read-Setting Cargo.toml name).exe" `
                --icon assets/icon.ico --outputDir releases @Rest
        }
        # Creates a draft release on GitHub. The token comes from VPK_TOKEN.
        'publish' {
            $source = Read-Setting app.toml source
            if ($source -notlike 'https://github.com/*') { throw 'updates.source in app.toml is not a GitHub repository' }
            if (-not $env:VPK_TOKEN) { throw 'Set VPK_TOKEN to a GitHub token that can write releases' }
            $version = Read-Setting Cargo.toml version
            Invoke-Checked dotnet (Get-Vpk) upload github --repoUrl $source --outputDir releases `
                --releaseName "v$version" --tag "v$version" @Rest
        }
    }
}
finally {
    $env:PATH = $savedPath
}
