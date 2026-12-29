# Installs the package for the Microsoft Store, starts Fairuz the way the Start menu does, and takes it
# away again. It looks at what only Windows decides: whether it starts at all, and whether what people
# have is still there afterwards.
#
# It trusts a certificate and removes Fairuz, so it runs on the machines of GitHub only.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'This changes what the computer trusts. Run it on GitHub.' }

function Check([bool] $ok, [string] $what) {
  if (-not $ok) { throw "Failed: $what" }
  Write-Output "ok  $what"
}

$package = Get-Item (Join-Path $PSScriptRoot '..\release\Store-*.appx')
# A copy, because the Store signs the real one.
$signed = Join-Path $env:RUNNER_TEMP 'store-signed.appx'
Copy-Item $package $signed

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($signed)
try {
  $reader = New-Object IO.StreamReader($zip.GetEntry('AppxManifest.xml').Open())
  [xml] $manifest = $reader.ReadToEnd()
  $reader.Close()
} finally { $zip.Dispose() }
$identity = $manifest.Package.Identity
Write-Output "Checking $($identity.Name) $($identity.Version)"

$certificate = New-SelfSignedCertificate -Type Custom -Subject $identity.Publisher `
  -KeyUsage DigitalSignature -CertStoreLocation 'Cert:\CurrentUser\My' `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
$public = Join-Path $env:RUNNER_TEMP 'store.cer'
Export-Certificate -Cert $certificate -FilePath $public | Out-Null
Import-Certificate -FilePath $public -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null
$signtool = Get-Item "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
  Sort-Object FullName | Select-Object -Last 1
& $signtool.FullName sign /fd SHA256 /sha1 $certificate.Thumbprint $signed
Check ($LASTEXITCODE -eq 0) 'the copy is signed'

Add-AppxPackage $signed
$app = Get-AppxPackage -Name $identity.Name
Check ($null -ne $app) 'Windows installs it'

$data = Join-Path $env:USERPROFILE 'Fairuz'
$log = Join-Path $data 'logs\*.log'
$start = "shell:AppsFolder\$($app.PackageFamilyName)!$($manifest.Package.Applications.Application.Id)"

function WaitFor([scriptblock] $isSo) {
  for ($i = 0; $i -lt 120; $i++) {
    if (& $isSo) { return $true }
    Start-Sleep -Seconds 1
  }
  if (Test-Path $log) { Get-Content $log | Out-Host }
  return $false
}

Start-Process $start
$isReady = WaitFor {
  # While there is no such folder yet, `Select-String` would end this script, whatever `-ErrorAction` says.
  (Test-Path $log) -and (Select-String -Path $log -SimpleMatch 'server: ready' -Quiet)
}
Check $isReady 'it starts, and so does its server'

$hidden = Join-Path $env:LOCALAPPDATA "Packages\$($app.PackageFamilyName)\LocalCache"
Check (-not (Test-Path "$hidden\Local\Fairuz") -and -not (Test-Path "$hidden\Roaming\Fairuz")) `
  'nothing is kept where Windows deletes it'

Get-Process Fairuz -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-AppxPackage $app.PackageFullName
Check ($null -eq (Get-AppxPackage -Name $identity.Name)) 'Windows removes it'
Check (Test-Path (Join-Path $data 'fairuz.sqlite')) 'what people have is still there'

# As after “Delete everything” (`src/delete-everything.ts`), which goes on at the next start.
Add-AppxPackage $signed
[IO.File]::WriteAllText((Join-Path $data 'delete-everything'), 'en')
Start-Process $start
Check (WaitFor { -not (Test-Path (Join-Path $data '*')) }) 'it deletes everything when it is asked to'
# It says so in a window that nobody closes here.
Get-Process Fairuz -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-AppxPackage $app.PackageFullName
