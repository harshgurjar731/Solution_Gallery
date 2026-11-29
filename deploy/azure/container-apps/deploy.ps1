<#
.SYNOPSIS
  Deploys Solution Gallery to Azure Container Apps (no local Docker required - the image is built in ACR).

.EXAMPLE
  ./deploy/azure/container-apps/deploy.ps1 -ResourceGroup rg-solution-gallery -Location westeurope -AdminEmail admin@contoso.com

.NOTES
  The admin email/password are configuration (re-applied on every start). Pass the same -AdminPassword
  (or $env:SG_ADMIN_PASSWORD) on every redeploy - a different value changes the admin password.
#>
param(
  [Parameter(Mandatory = $true)] [string] $ResourceGroup,
  [string] $Location = "westeurope",
  [string] $Prefix = "solgallery",
  [Parameter(Mandatory = $true)] [string] $AdminEmail,
  [string] $AdminPassword = $env:SG_ADMIN_PASSWORD,   # prompted for when omitted
  [string] $MistralApiKey = $env:MISTRAL_API_KEY
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot/../../.."
$bicep = Join-Path $PSScriptRoot "main.bicep"

function New-Secret([int] $len = 48) {
  $bytes = New-Object byte[] $len
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return ([Convert]::ToBase64String($bytes) -replace '[+/=]', '').Substring(0, [Math]::Min($len, 60))
}

$secretKey = if ($env:SG_SECRET_KEY) { $env:SG_SECRET_KEY } else { New-Secret 64 }
$pgPassword = if ($env:SG_PG_PASSWORD) { $env:SG_PG_PASSWORD } else { "Pg!" + (New-Secret 24) + "9a" }
function Get-AdminPassword([string] $given) {
  $pw = $given
  if (-not $pw) {
    $secure = Read-Host "Admin password for $AdminEmail (8+ chars, letters and numbers)" -AsSecureString
    $pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  }
  if ($pw.Length -lt 8 -or $pw -notmatch '[A-Za-z]' -or $pw -notmatch '[0-9]') { throw "Admin password must be at least 8 characters and contain letters and numbers." }
  if ($pw.Contains("'")) { throw "Admin password must not contain single quotes (')." }
  return $pw
}
$adminPassword = Get-AdminPassword $AdminPassword

Write-Host "==> Creating resource group $ResourceGroup ($Location)" -ForegroundColor Cyan
az group create --name $ResourceGroup --location $Location --output none

$common = @(
  "--resource-group", $ResourceGroup,
  "--template-file", $bicep,
  "--parameters", "prefix=$Prefix", "location=$Location",
  "secretKey=$secretKey", "pgAdminPassword=$pgPassword",
  "adminEmail=$AdminEmail", "adminPassword=$adminPassword",
  "mistralApiKey=$MistralApiKey"
)

Write-Host "==> Phase 1: registry, storage, database, environment" -ForegroundColor Cyan
$out = az deployment group create @common "deployApp=false" --query properties.outputs --output json | ConvertFrom-Json
$acr = $out.acrName.value

$tag = "solution-gallery:" + (Get-Date -Format "yyyyMMdd.HHmmss")
Write-Host "==> Phase 2: building image $tag in $acr" -ForegroundColor Cyan
az acr build --registry $acr --image $tag --file "$root/Dockerfile" $root

Write-Host "==> Phase 3: deploying container app" -ForegroundColor Cyan
$out = az deployment group create @common "deployApp=true" "imageTag=$tag" --query properties.outputs --output json | ConvertFrom-Json

Write-Host ""
Write-Host "Solution Gallery is live: $($out.appUrl.value)" -ForegroundColor Green
Write-Host "Admin sign-in : $AdminEmail"
Write-Host "Admin password: the one you provided (redeploy with a new -AdminPassword to change it)"
Write-Host ""
Write-Host "Store these secrets safely; re-use them on redeploys via env vars SG_SECRET_KEY, SG_PG_PASSWORD, SG_ADMIN_PASSWORD:" -ForegroundColor Yellow
Write-Host "  SG_SECRET_KEY=$secretKey"
Write-Host "  SG_PG_PASSWORD=$pgPassword"
