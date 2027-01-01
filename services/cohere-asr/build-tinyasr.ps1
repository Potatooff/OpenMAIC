# Builds TinyASR's library for live words (see README, "Live words") into
# lib\ next to this script. Needs git and Rust (https://rustup.rs); TinyASR
# itself has no dependencies. Fetches only its source, not its 1.3 GB of models.
#   .\build-tinyasr.ps1
$ErrorActionPreference = "Stop"
$Ref = if ($env:TINYASR_REF) { $env:TINYASR_REF } else { "388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454" }
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Src = Join-Path ([System.IO.Path]::GetTempPath()) ("tinyasr-" + [guid]::NewGuid())

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { throw "cargo not found: install Rust from https://rustup.rs" }
New-Item -ItemType Directory -Path $Src | Out-Null
try {
  git -C $Src init -q
  git -C $Src remote add origin https://github.com/dkaraush/tinyasr
  git -C $Src fetch -q --depth 1 --filter=blob:none origin $Ref
  git -C $Src sparse-checkout set --no-cone /Cargo.toml /src/ /include/
  git -C $Src checkout -q FETCH_HEAD
  Push-Location $Src
  try { cargo rustc --release --features c-api --lib --crate-type cdylib } finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { throw "cargo failed" }
  New-Item -ItemType Directory -Force -Path (Join-Path $Here "lib") | Out-Null
  Copy-Item (Join-Path $Src "target\release\tinyasr.dll") (Join-Path $Here "lib\tinyasr.dll") -Force
  Write-Host "built $(Join-Path $Here 'lib\tinyasr.dll')"
} finally {
  Remove-Item -Recurse -Force $Src -ErrorAction SilentlyContinue
}
