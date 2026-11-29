<#
.SYNOPSIS
  Deploys Solution Gallery to a single Azure Virtual Machine (Ubuntu 24.04 + Docker + Caddy HTTPS + PostgreSQL).

.DESCRIPTION
  1. Creates (or reuses) a resource group, a Storage Account for assets and an Ubuntu VM with a public DNS name.
  2. Opens ports 80/443 (and 22, optionally restricted to your IP range).
  3. Packages this repository, copies it to ~/solution-gallery on the VM and runs the same steps as a manual setup:
       bash deploy/azure/vm-setup.sh     (Docker + Compose, swap, automatic security updates)
       bash deploy/azure/deploy.sh       (creates deploy/.env with random secrets once, builds, starts Caddy HTTPS)
  Re-run the same command to deploy a new version - data, secrets and certificates are preserved.

  Requirements on this machine: Azure CLI (az login), OpenSSH client (ssh/scp) and tar - all built into Windows 10/11.

.EXAMPLE
  ./deploy/azure-vm/deploy-vm.ps1 -ResourceGroup rg-solution-gallery -AdminEmail admin@contoso.com

.EXAMPLE
  ./deploy/azure-vm/deploy-vm.ps1 -ResourceGroup rg-sg -AdminEmail admin@contoso.com -Domain gallery.contoso.com `
      -SshAllowedCidr 203.0.113.0/24 -MistralApiKey $env:MISTRAL_API_KEY
#>
param(
  [Parameter(Mandatory = $true)] [string] $ResourceGroup,
  [Parameter(Mandatory = $true)] [string] $AdminEmail,
  [string] $Location = "westeurope",
  [string] $VmName = "solution-gallery-vm",
  [string] $VmSize = "Standard_B2s",
  [string] $AdminUsername = "azureuser",
  [string] $DnsLabel = "",
  [string] $Domain = "",              # optional custom domain (create a CNAME/A record to the VM first)
  [string] $SshAllowedCidr = "*",     # e.g. 203.0.113.10/32 - strongly recommended
  [string] $AdminPassword = $env:SG_ADMIN_PASSWORD,   # prompted on the first deployment; on redeploys passing one changes it
  [string] $MistralApiKey = $env:MISTRAL_API_KEY,
  [switch] $SkipStorage               # use local disk / configure storage later in Admin -> Settings -> Storage
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot/../..").Path

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Invoke-Az { $out = & az @args; if ($LASTEXITCODE -ne 0) { throw "az $($args -join ' ') failed" }; return $out }
# Runs a native command without failing on stderr (Windows PowerShell 5.1 turns redirected stderr into errors)
function Invoke-Quiet([string] $exe) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { $out = & $exe @args 2>$null } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -eq 0) { return $out } else { return $null }
}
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
function Resolve-Tool([string] $name, [string] $preferred) {
  if ($preferred -and (Test-Path $preferred)) { return $preferred }
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if (-not $cmd) { throw "'$name' was not found on PATH." }
  return $cmd.Source
}
function Get-Hash([string] $text, [int] $len) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))
  return (($bytes | ForEach-Object { $_.ToString("x2") }) -join "").Substring(0, $len)
}

$sys = $env:SystemRoot
$tar = Resolve-Tool "tar" "$sys\System32\tar.exe"   # Windows bsdtar understands C:\ paths (GNU tar from Git does not)
$ssh = Resolve-Tool "ssh" "$sys\System32\OpenSSH\ssh.exe"
$scp = Resolve-Tool "scp" "$sys\System32\OpenSSH\scp.exe"
Resolve-Tool "az" "" | Out-Null

$suffix = Get-Hash "$ResourceGroup/$VmName" 8
if (-not $DnsLabel) { $DnsLabel = "solgallery-$suffix" }
$storageName = "sgvm$suffix" + (Get-Hash "$ResourceGroup/storage" 6)

Step "Resource group $ResourceGroup ($Location)"
Invoke-Az group create --name $ResourceGroup --location $Location --output none

# ------------------------------------------------------------------ storage account
$connection = ""
if (-not $SkipStorage) {
  Step "Storage account $storageName"
  $exists = Invoke-Quiet az storage account show --name $storageName --resource-group $ResourceGroup --query name -o tsv
  if (-not $exists) {
    Invoke-Az storage account create --name $storageName --resource-group $ResourceGroup --location $Location `
      --sku Standard_LRS --kind StorageV2 --access-tier Hot --min-tls-version TLS1_2 `
      --allow-blob-public-access false --https-only true --output none
    Invoke-Az storage account blob-service-properties update --account-name $storageName --resource-group $ResourceGroup `
      --enable-delete-retention true --delete-retention-days 7 --output none
  }
  $connection = Invoke-Az storage account show-connection-string --name $storageName --resource-group $ResourceGroup --query connectionString -o tsv
}

# ------------------------------------------------------------------ virtual machine
Step "Virtual machine $VmName ($VmSize)"
$vmExists = Invoke-Quiet az vm show --name $VmName --resource-group $ResourceGroup --query name -o tsv
if (-not $vmExists -or $AdminPassword) { $AdminPassword = Get-AdminPassword $AdminPassword }
if (-not $vmExists) {
  Invoke-Az vm create --resource-group $ResourceGroup --name $VmName --location $Location `
    --image "Canonical:ubuntu-24_04-lts:server:latest" --size $VmSize `
    --admin-username $AdminUsername --generate-ssh-keys `
    --public-ip-sku Standard --public-ip-address-dns-name $DnsLabel `
    --os-disk-size-gb 64 --storage-sku StandardSSD_LRS --output none
  Invoke-Az vm open-port --resource-group $ResourceGroup --name $VmName --port "80,443" --priority 1010 --output none
}
$nsg = "$($VmName)NSG"
Invoke-Quiet az network nsg rule update --resource-group $ResourceGroup --nsg-name $nsg --name default-allow-ssh `
  --source-address-prefixes $SshAllowedCidr --output none | Out-Null
if ($SshAllowedCidr -eq "*") { Write-Host "    SSH is open to the internet. Pass -SshAllowedCidr <your-ip>/32 to restrict it." -ForegroundColor Yellow }

$fqdn = Invoke-Az vm show --show-details --resource-group $ResourceGroup --name $VmName --query fqdns -o tsv
$fqdn = ($fqdn -split ",")[0].Trim()
$site = if ($Domain) { $Domain } else { $fqdn }
$target = "$AdminUsername@$fqdn"

# ------------------------------------------------------------------ package & ship
Step "Packaging release"
$tmp = Join-Path ([IO.Path]::GetTempPath()) "sg-deploy-$suffix"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$archive = Join-Path $tmp "release.tgz"
$envFile = Join-Path $tmp "deploy.env"
if (Test-Path $archive) { Remove-Item $archive -Force }
& $tar -czf $archive --exclude=node_modules --exclude=.venv --exclude=.git --exclude=__pycache__ `
  --exclude=.pytest_cache --exclude=frontend/dist --exclude=backend/data --exclude=backend/static --exclude=.env `
  -C $root .
if ($LASTEXITCODE -ne 0) { throw "tar failed" }

$lines = @(
  "ADMIN_PASSWORD='$AdminPassword'",
  "SITE_DOMAIN='$site'",
  "ADMIN_EMAIL='$AdminEmail'",
  "MISTRAL_API_KEY='$MistralApiKey'",
  "AZURE_STORAGE_CONNECTION_STRING='$connection'"
)
[IO.File]::WriteAllText($envFile, ($lines -join "`n") + "`n")

Step "Waiting for SSH on $fqdn"
$sshOpts = @("-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=30")
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
  Invoke-Quiet $ssh @sshOpts $target "true" | Out-Null
  if ($LASTEXITCODE -eq 0) { $ready = $true; break }
  Start-Sleep -Seconds 10
}
if (-not $ready) { throw "Could not connect to $target over SSH" }

Step "Uploading release"
& $scp @sshOpts $archive $envFile "$root/deploy/azure/install-release.sh" "$($target):/tmp/"
if ($LASTEXITCODE -ne 0) { throw "scp failed" }
Remove-Item $envFile -Force

Step "Installing on the VM (first run: ~5-10 minutes)"
& $ssh @sshOpts $target "bash /tmp/install-release.sh /tmp/release.tgz /tmp/deploy.env; rc=`$?; rm -f /tmp/install-release.sh; exit `$rc"
if ($LASTEXITCODE -ne 0) { throw "Remote setup failed - see output above" }

Write-Host ""
Write-Host "Solution Gallery is live at https://$site" -ForegroundColor Green
if ($Domain) { Write-Host "Make sure DNS for $Domain points to $fqdn (CNAME) so the HTTPS certificate can be issued." -ForegroundColor Yellow }
Write-Host "SSH            : ssh $target"
Write-Host "Logs           : ssh $target 'cd ~/solution-gallery && docker compose -f deploy/azure/docker-compose.yml logs -f app'"
Write-Host "Settings file  : ~/solution-gallery/deploy/.env on the VM (edit it, then run: bash deploy/azure/deploy.sh)"
if (-not $SkipStorage) { Write-Host "Blob storage   : $storageName (container 'solution-gallery'; manage in Admin -> Settings -> Storage)" }
