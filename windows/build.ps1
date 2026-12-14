# Build a single x64 Windows application with an unmodified, pinned Node runtime.
[CmdletBinding()]
param([string]$OutputDirectory='', [string]$DownloadCache='')
$ErrorActionPreference='Stop'
$source=Split-Path -Parent $PSScriptRoot
if(!$OutputDirectory){$OutputDirectory=Join-Path $source 'dist'}
$output=[IO.Directory]::CreateDirectory($OutputDirectory).FullName
if(!$DownloadCache){$DownloadCache=Join-Path $output 'downloads'}
$cache=[IO.Directory]::CreateDirectory($DownloadCache).FullName
$build=[IO.Directory]::CreateDirectory((Join-Path $output ('build-'+[guid]::NewGuid().ToString('N').Substring(0,8)))).FullName
$stage=[IO.Directory]::CreateDirectory((Join-Path $build 'payload')).FullName
$deps=[IO.Directory]::CreateDirectory((Join-Path $build 'deps')).FullName
$runtime='v22.22.3'
$exe=Join-Path $output 'Codex-Live-Windows-x64.exe'
$csc=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $csc)){throw 'The .NET Framework 4.x C# compiler is required.'}

function Get-CodexReleaseInput([string]$FileName,[string]$Url,[string]$Digest,[string]$Local=''){
  $download=Join-Path $cache $FileName
  if($Local -and (Test-Path -LiteralPath $Local) -and (Get-FileHash -LiteralPath $Local).Hash -eq $Digest){
    return $Local
  }
  if(!(Test-Path -LiteralPath $download) -or (Get-FileHash -LiteralPath $download).Hash -ne $Digest){
    Write-Host ('Downloading '+$FileName)
    & curl.exe --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 240 --retry 3 -o $download $Url
    if($LASTEXITCODE -ne 0){throw ('Download failed for '+$FileName)}
  }
  if((Get-FileHash -LiteralPath $download).Hash -ne $Digest){throw ('Unexpected digest for '+$FileName)}
  return $download
}

$runtimePath=Get-CodexReleaseInput 'node.exe' "https://nodejs.org/dist/$runtime/win-x64/node.exe" '780F44F2C53C108BAE261ADA21A525B4BFE733C020AC85E41BFE94479090AC9B' (Get-Command node.exe).Source
Copy-Item -LiteralPath $runtimePath -Destination (Join-Path $stage 'node.exe')
$legal=[IO.Directory]::CreateDirectory((Join-Path $stage 'licenses')).FullName
$licenses=@(
  @('node-LICENSE.txt',"https://raw.githubusercontent.com/nodejs/node/$runtime/LICENSE",'C738AE413CF561F174E34F6961F8CA458AAE2369A73640DDA6234C629B98BCC4'),
  @('http_ece.LICENSE','https://raw.githubusercontent.com/martinthomson/encrypted-content-encoding/master/LICENSE','717363AC0C7F0883042868DB171CFED1F4B423119249EAC9BCE5131291017EA8'),
  @('gpl-3.0.txt','https://raw.githubusercontent.com/spdx/license-list-data/main/text/GPL-3.0-only.txt','FB981668C18A279E285FC4D83FBA1E836CC84DD4DAA73C9697D3CFD2D8ACA6E0'),
  @('lgpl-3.0.txt','https://raw.githubusercontent.com/spdx/license-list-data/main/text/LGPL-3.0-only.txt','996AF0513DF21F7496288951C41428A03C174E9E4A9D63665C57D670F845CCB1')
)
foreach($entry in $licenses){
  $file=Get-CodexReleaseInput $entry[0] $entry[1] $entry[2]
  Copy-Item -LiteralPath $file -Destination (Join-Path $legal $entry[0])
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'THIRD-PARTY.md') -Destination $legal
foreach($file in @('app.js','compose.js','drafts.js','delivery.js','index.html','mobile.css','style.css','manifest.webmanifest',
  'notifications.js','sw.js','state.js','server.js','codex.js','tasks.js','live.js','media.js','uploads.js','lan-https.js','alerts.js',
  'package.json','package-lock.json')){
  Copy-Item -LiteralPath (Join-Path $source $file) -Destination $stage
}
foreach($folder in @('assets','vendor')){
  Copy-Item -LiteralPath (Join-Path $source $folder) -Destination $stage -Recurse
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'runtime-check.js') -Destination $stage
foreach($file in @('package.json','package-lock.json')){Copy-Item -LiteralPath (Join-Path $source $file) -Destination $deps}
Push-Location -LiteralPath $deps
try{
  & npm.cmd ci --omit=dev --ignore-scripts --no-fund --no-audit --prefer-offline
  if($LASTEXITCODE){throw 'npm ci failed'}
}finally{Pop-Location}
$packages=& $runtimePath -e "for(const [k,v] of Object.entries(require(process.argv[1]).packages))if(k&&!v.dev)console.log(k)" (Join-Path $source 'package-lock.json')
if($LASTEXITCODE){throw 'Cannot read locked package list'}
foreach($rel in $packages){
  if($rel -in @('node_modules/@img/sharp-wasm32','node_modules/@emnapi/runtime','node_modules/tslib')){continue}
  if($rel -notmatch '^node_modules/(@[a-z0-9-]+/)?[a-z0-9_.-]+$' -or $rel.Contains('..')){throw "Unexpected package $rel"}
  $dir=Join-Path $deps $rel
  if(!(Test-Path -LiteralPath $dir)){continue}
  $target=Join-Path $stage $rel
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
  Copy-Item -LiteralPath $dir -Destination $target -Recurse
}
$items=Get-ChildItem -LiteralPath $stage -Recurse -Force -File
if($items | Where-Object { $_.Name -match '(^\.env|\.local\.json$|\.pem$|\.cer$|\.key$|\.jsonl$|\.log$|^auth\.json$|^state-v3\.json$|^lan-https-v3\.json$)' }){throw 'Unexpected user data in package'}
Push-Location -LiteralPath $stage
try{
  & (Join-Path $stage 'node.exe') runtime-check.js
  if($LASTEXITCODE){throw 'Embedded runtime verification failed'}
}finally{Pop-Location}
# The ICO contains the same PNG as the web app. All files come from the release tree.
$png=[IO.File]::ReadAllBytes((Join-Path $stage 'assets\icon-192.png'))
$ico=Join-Path $build 'live.ico'
[byte[]]$header=@(0,0,1,0,1,0,192,192,0,0,1,0,32,0)
[IO.File]::WriteAllBytes($ico,([byte[]]($header+[BitConverter]::GetBytes($png.Length)+[BitConverter]::GetBytes([int]22)+$png)))
Add-Type -AssemblyName System.IO.Compression.FileSystem
$bundle=Join-Path $build 'app.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($stage,$bundle,[IO.Compression.CompressionLevel]::Optimal,$false)
& $csc /nologo /codepage:65001 /target:winexe /optimize+ /platform:x64 "/out:$exe" "/win32icon:$ico" "/resource:$bundle,CodexLive.Payload" /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll (Join-Path $PSScriptRoot 'Launcher.cs')
if($LASTEXITCODE){throw 'Windows launcher compilation failed'}
& $exe --self-test | Out-Host
if($LASTEXITCODE -ne 0){throw 'Portable self-test failed'}
Get-FileHash -LiteralPath $exe -Algorithm SHA256
