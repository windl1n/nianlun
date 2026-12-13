# Run after npm run build. This archive contains the same static files as Pages.
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    # Archiving a second checkout must not retarget the caller's Android
    # SDK, signing profile or Gradle cache. Only Node is needed here.
    $Node = Join-Path (Get-Location) '.tools/node24/node_modules/node-win-x64/bin/node.exe'
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) {
        $Node = (Get-Command node -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    }
    & $Node scripts/verify-web.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Web verification failed' }
    $Version = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
    if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid package version' }
    $Root = (Resolve-Path -LiteralPath dist).Path
    $Out = New-Item -ItemType Directory -Path artifacts/web -Force
    $Filename = "nianlun-$Version-web.zip"
    $Destination = Join-Path $Out.FullName $Filename
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $SourceFiles = Get-ChildItem -LiteralPath $Root -File -Recurse -Force | Sort-Object FullName
    $Expected = @{}
    $Stream = [System.IO.File]::Open($Destination, [System.IO.FileMode]::Create)
    try {
        $Zip = [System.IO.Compression.ZipArchive]::new($Stream, [System.IO.Compression.ZipArchiveMode]::Create)
        try {
            foreach ($Source in $SourceFiles) {
                $Name = $Source.FullName.Substring($Root.Length + 1).Replace('\','/')
                $Expected[$Name] = (Get-FileHash -LiteralPath $Source.FullName -Algorithm SHA256).Hash
                $Entry = $Zip.CreateEntry($Name)
                $Entry.LastWriteTime = [DateTimeOffset]::new(2000, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
                $InputStream = [System.IO.File]::OpenRead($Source.FullName)
                try {
                    $OutputStream = $Entry.Open()
                    try { $InputStream.CopyTo($OutputStream) } finally { $OutputStream.Dispose() }
                } finally { $InputStream.Dispose() }
            }
        } finally { $Zip.Dispose() }
    } finally { $Stream.Dispose() }

    $Reader = [System.IO.Compression.ZipFile]::OpenRead($Destination)
    try {
        foreach ($Entry in $Reader.Entries) {
            $EntryStream = $Entry.Open()
            try {
                $Digest = (Get-FileHash -InputStream $EntryStream -Algorithm SHA256).Hash
                if ($Digest -ne $Expected[$Entry.FullName]) { throw "Archive mismatch $($Entry.FullName)" }
                $Expected.Remove($Entry.FullName)
            } finally { $EntryStream.Dispose() }
        }
        if ($Expected.Count -gt 0) { throw 'Incomplete archive' }
    } finally { $Reader.Dispose() }
    $ArchiveHash = (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$Destination.sha256", "$ArchiveHash  $Filename" + [char]10, [Text.Encoding]::ASCII)
    Write-Output "$ArchiveHash  $Filename"
} finally { Pop-Location }
