[CmdletBinding()]
param(
    [string]$Image,
    [ValidateRange(4096, 262144)]
    [int]$MemoryMB = 8192,
    [ValidateRange(2, 64)]
    [int]$CPUs = 4,
    [switch]$Offline,
    [switch]$ResetInstance,
    [string]$QemuPath,
    [string]$OvmfCode,
    [string]$OvmfVars
)

$ErrorActionPreference = 'Stop'
$scriptDirectory = [IO.Path]::GetFullPath($PSScriptRoot)
$distroDirectory = [IO.Path]::GetFullPath((Join-Path $scriptDirectory '..'))
$outputDirectory = Join-Path $distroDirectory 'mkosi.output'
$stateDirectory = [IO.Path]::GetFullPath((Join-Path $scriptDirectory '.state\windows'))
$expectedStateDirectory = [IO.Path]::GetFullPath((Join-Path $scriptDirectory '.state\windows'))

function Resolve-QemuExecutable {
    param([string]$ExplicitPath)

    if ($ExplicitPath) {
        if (-not (Test-Path -LiteralPath $ExplicitPath -PathType Leaf)) {
            throw "QEMU executable does not exist: $ExplicitPath"
        }
        return (Resolve-Path -LiteralPath $ExplicitPath).Path
    }

    $command = Get-Command 'qemu-system-x86_64.exe' -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }

    $candidates = @(
        (Join-Path $env:ProgramFiles 'qemu\qemu-system-x86_64.exe'),
        $(if (${env:ProgramFiles(x86)}) { Join-Path ${env:ProgramFiles(x86)} 'qemu\qemu-system-x86_64.exe' })
    ) | Where-Object { $_ }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    throw 'QEMU was not found. Install QEMU 9.2+ for Windows and add it to PATH, or pass -QemuPath.'
}

function Resolve-FirmwarePair {
    param(
        [string]$QemuExecutable,
        [string]$ExplicitCode,
        [string]$ExplicitVars
    )

    if ($ExplicitCode -or $ExplicitVars) {
        if (-not ($ExplicitCode -and $ExplicitVars)) {
            throw 'Pass both -OvmfCode and -OvmfVars.'
        }
        if (-not (Test-Path -LiteralPath $ExplicitCode -PathType Leaf) -or
            -not (Test-Path -LiteralPath $ExplicitVars -PathType Leaf)) {
            throw 'The explicit OVMF code or variables template does not exist.'
        }
        return @((Resolve-Path -LiteralPath $ExplicitCode).Path, (Resolve-Path -LiteralPath $ExplicitVars).Path)
    }

    $qemuDirectory = Split-Path -Parent $QemuExecutable
    $searchDirectories = @(
        (Join-Path $qemuDirectory 'share'),
        $qemuDirectory,
        (Join-Path $env:ProgramFiles 'qemu\share')
    ) | Select-Object -Unique
    $names = @(
        @('edk2-x86_64-code.fd', 'edk2-i386-vars.fd'),
        @('OVMF_CODE_4M.fd', 'OVMF_VARS_4M.fd'),
        @('OVMF_CODE.fd', 'OVMF_VARS.fd')
    )
    foreach ($directory in $searchDirectories) {
        foreach ($pair in $names) {
            $code = Join-Path $directory $pair[0]
            $vars = Join-Path $directory $pair[1]
            if ((Test-Path -LiteralPath $code -PathType Leaf) -and
                (Test-Path -LiteralPath $vars -PathType Leaf)) {
                return @((Resolve-Path -LiteralPath $code).Path, (Resolve-Path -LiteralPath $vars).Path)
            }
        }
    }
    throw 'A matching OVMF code/variables pair was not found. Pass -OvmfCode and -OvmfVars from the same QEMU/OVMF distribution.'
}

function Assert-QemuOptionPath {
    param(
        [string]$Label,
        [string]$Path
    )

    if ($Path.Contains(',') -or $Path.Contains("`r") -or $Path.Contains("`n")) {
        throw "$Label contains a comma or line break, which cannot be represented safely in the Phase 1 QEMU drive syntax: $Path"
    }
}

$qemu = Resolve-QemuExecutable -ExplicitPath $QemuPath
$qemuDirectory = Split-Path -Parent $qemu
$qemuImg = Join-Path $qemuDirectory 'qemu-img.exe'
if (-not (Test-Path -LiteralPath $qemuImg -PathType Leaf)) {
    $qemuImgCommand = Get-Command 'qemu-img.exe' -ErrorAction SilentlyContinue
    if (-not $qemuImgCommand) { throw 'qemu-img.exe was not found beside QEMU or on PATH.' }
    $qemuImg = $qemuImgCommand.Source
}

$machineList = (& $qemu -machine help 2>&1) -join "`n"
if ($LASTEXITCODE -ne 0 -or $machineList -notmatch '(?m)^\s*pc-q35-9\.2\s') {
    throw 'This alpha requires the pc-q35-9.2 machine type (QEMU 9.2 or newer).'
}

if (-not $Image) {
    $qcowCandidate = Join-Path $outputDirectory 'aetheros-phase1-alpha.qcow2'
    $rawCandidate = Join-Path $outputDirectory 'aetheros-phase1-alpha.raw'
    if (Test-Path -LiteralPath $qcowCandidate -PathType Leaf) { $Image = $qcowCandidate }
    elseif (Test-Path -LiteralPath $rawCandidate -PathType Leaf) { $Image = $rawCandidate }
    else { throw "No Phase 1 image exists under $outputDirectory. Build/download it first or pass -Image." }
}
if (-not (Test-Path -LiteralPath $Image -PathType Leaf)) { throw "Image does not exist: $Image" }
$resolvedImage = (Resolve-Path -LiteralPath $Image).Path
Assert-QemuOptionPath -Label 'Release image path' -Path $resolvedImage

if ($stateDirectory -ne $expectedStateDirectory) {
    throw "Refusing to use an unexpected state directory: $stateDirectory"
}
if ($ResetInstance -and (Test-Path -LiteralPath $stateDirectory)) {
    Remove-Item -LiteralPath $stateDirectory -Recurse -Force
    Write-Host 'Removed the Windows launcher instance overlay and UEFI variable state.'
}
New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null

$imageInfoText = (& $qemuImg info --output=json $resolvedImage 2>&1) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "qemu-img could not inspect the image: $imageInfoText" }
$imageInfo = $imageInfoText | ConvertFrom-Json
if ($imageInfo.format -notin @('raw', 'qcow2')) {
    throw "Only raw and QCOW2 bases are supported (found $($imageInfo.format))."
}

Write-Host 'Hashing the immutable release base...'
$baseHash = (Get-FileHash -LiteralPath $resolvedImage -Algorithm SHA256).Hash.ToLowerInvariant()
$metadataPath = Join-Path $stateDirectory 'instance.json'
$overlayPath = Join-Path $stateDirectory 'aetheros-phase1-instance.qcow2'
if (Test-Path -LiteralPath $metadataPath -PathType Leaf) {
    $metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
    if ($metadata.basePath -ne $resolvedImage -or $metadata.baseSha256 -ne $baseHash) {
        throw 'The release base differs from the base bound to this instance. Run again with -ResetInstance to discard only old instance state.'
    }
} else {
    [ordered]@{
        schema = 1
        basePath = $resolvedImage
        baseSha256 = $baseHash
        baseFormat = $imageInfo.format
    } | ConvertTo-Json | Set-Content -LiteralPath $metadataPath -Encoding utf8
}

if (-not (Test-Path -LiteralPath $overlayPath -PathType Leaf)) {
    & $qemuImg create -f qcow2 -F $imageInfo.format -b $resolvedImage $overlayPath
    if ($LASTEXITCODE -ne 0) { throw 'qemu-img failed to create the writable instance overlay.' }
}
& $qemuImg check -q -f qcow2 $overlayPath
if ($LASTEXITCODE -ne 0) { throw 'The writable instance overlay failed qemu-img validation.' }

$firmware = Resolve-FirmwarePair -QemuExecutable $qemu -ExplicitCode $OvmfCode -ExplicitVars $OvmfVars
$firmwareCode = $firmware[0]
$firmwareTemplate = $firmware[1]
$firmwareVars = Join-Path $stateDirectory 'OVMF_VARS.fd'
Assert-QemuOptionPath -Label 'OVMF code path' -Path $firmwareCode
Assert-QemuOptionPath -Label 'OVMF variables-template path' -Path $firmwareTemplate
Assert-QemuOptionPath -Label 'Writable overlay path' -Path $overlayPath
Assert-QemuOptionPath -Label 'Writable OVMF variables path' -Path $firmwareVars
$firmwareHashPath = Join-Path $stateDirectory 'firmware.sha256'
$firmwareHashMaterial = @(
    (Get-FileHash -LiteralPath $firmwareCode -Algorithm SHA256).Hash,
    (Get-FileHash -LiteralPath $firmwareTemplate -Algorithm SHA256).Hash
) -join ':'
$sha256 = [Security.Cryptography.SHA256]::Create()
try {
    $firmwareHash = ([BitConverter]::ToString(
        $sha256.ComputeHash([Text.Encoding]::UTF8.GetBytes($firmwareHashMaterial))
    )).Replace('-', '').ToLowerInvariant()
} finally {
    $sha256.Dispose()
}
if (Test-Path -LiteralPath $firmwareHashPath -PathType Leaf) {
    $recordedFirmwareHash = (Get-Content -LiteralPath $firmwareHashPath -Raw).Trim()
    if ($recordedFirmwareHash -ne $firmwareHash) {
        throw 'OVMF changed for this instance. Use -ResetInstance so firmware variables remain paired.'
    }
} elseif (Test-Path -LiteralPath $firmwareVars -PathType Leaf) {
    throw 'This instance has unbound OVMF variable state. Use -ResetInstance to recreate it safely.'
}
if (-not (Test-Path -LiteralPath $firmwareVars -PathType Leaf)) {
    Copy-Item -LiteralPath $firmwareTemplate -Destination $firmwareVars
    Set-Content -LiteralPath $firmwareHashPath -Value $firmwareHash -Encoding ascii
}

$networkArguments = if ($Offline) { @('-nic', 'none') } else { @('-nic', 'user,model=virtio-net-pci') }
$arguments = @(
    '-name', 'AetherOS Phase 1 Alpha',
    '-machine', 'pc-q35-9.2,accel=whpx:tcg',
    '-smp', $CPUs,
    '-m', $MemoryMB,
    '-drive', "if=pflash,format=raw,unit=0,readonly=on,file=$firmwareCode",
    '-drive', "if=pflash,format=raw,unit=1,file=$firmwareVars",
    '-drive', "if=virtio,format=qcow2,discard=unmap,detect-zeroes=unmap,file=$overlayPath",
    '-device', 'virtio-vga',
    '-device', 'qemu-xhci',
    '-device', 'usb-tablet',
    '-device', 'virtio-rng-pci',
    '-device', 'ich9-intel-hda',
    '-device', 'hda-duplex'
) + $networkArguments + @('-monitor', 'stdio')

Write-Host 'Starting AetherOS Phase 1 with WHPX preferred and TCG fallback. No host ports are forwarded.'
Write-Host "Shut down from GNOME. Persistent instance state: $overlayPath"
& $qemu @arguments
if ($LASTEXITCODE -ne 0) { throw "QEMU exited with code $LASTEXITCODE." }
