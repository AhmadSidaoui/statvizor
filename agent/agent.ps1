<#
CafeManager agent - PowerShell version.

Does the exact same job as index.js (poll for a queued query, run it against
the local SQL Server, report rows/errors back) using only what's already on
an old Windows machine with PowerShell 2.0+, plus a portable copy of Python
(see below) - no Node.js, no npm install, no changes to Windows itself.

Deliberately avoids Invoke-RestMethod and ConvertTo-Json/ConvertFrom-Json
(both PowerShell 3.0+ only) in favor of raw .NET classes (JavaScriptSerializer
for JSON) so this runs unmodified on PowerShell 2.0 - it also works fine on
newer PowerShell, so there's only one version to maintain.

HTTPS calls are made by shelling out to a portable Python (http_client.py)
rather than .NET's own WebClient/HttpWebRequest. This is deliberate: on old
Windows (7 and earlier), the OS's own TLS component (Schannel) often can't
negotiate a modern TLS 1.2 connection with current servers, and .NET's
networking classes are built on top of Schannel - so they inherit that
limitation no matter what .NET Framework version is installed, and no matter
what's set in code. The usual fix is a Windows security update, but that's
off the table here by choice - so instead, Python's official Windows builds
bundle their own OpenSSL, working regardless of what the OS itself supports.
See the README for where to get the portable Python build this depends on.

Reads the same .env file as the Node version (KEY=VALUE per line), so the
same file you were already given works here unchanged.

Run manually:
    powershell.exe -ExecutionPolicy Bypass -File agent.ps1

Run via Task Scheduler:
    Program:   powershell.exe
    Arguments: -ExecutionPolicy Bypass -File "C:\CafeManagerAgent\agent.ps1"
#>

Add-Type -AssemblyName System.Web.Extensions
$jsonSerializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$jsonSerializer.MaxJsonLength = 50MB

function Write-Log($message) {
    Write-Host "[$(Get-Date -Format 'yyyy-MM-ddTHH:mm:ss')] $message"
}

function Read-EnvFile($path) {
    $config = @{}
    if (-not (Test-Path $path)) {
        throw "Missing .env file at $path"
    }
    Get-Content $path | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith('#')) {
            $idx = $line.IndexOf('=')
            if ($idx -gt 0) {
                $key = $line.Substring(0, $idx).Trim()
                $val = $line.Substring($idx + 1).Trim()
                $config[$key] = $val
            }
        }
    }
    return $config
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$config = Read-EnvFile (Join-Path $scriptDir '.env')

$required = @('API_BASE_URL', 'AGENT_TOKEN', 'SQL_HOST', 'SQL_DATABASE', 'SQL_USERNAME', 'SQL_PASSWORD')
$missing = $required | Where-Object { -not $config[$_] }
if ($missing.Count -gt 0) {
    throw "Missing required .env values: $($missing -join ', ')"
}

$apiBaseUrl = $config['API_BASE_URL'].TrimEnd('/')
$agentToken = $config['AGENT_TOKEN']
$pollIntervalMs = if ($config['POLL_INTERVAL_MS']) { [int]$config['POLL_INTERVAL_MS'] } else { 30000 }
$sqlPort = if ($config['SQL_PORT']) { $config['SQL_PORT'] } else { '1433' }
$sqlEncrypt = if ($config['SQL_ENCRYPT'] -eq 'true') { 'True' } else { 'False' }
$sqlTrustCert = if ($config['SQL_TRUST_SERVER_CERTIFICATE'] -ne 'false') { 'True' } else { 'False' }

$connectionString = "Server=$($config['SQL_HOST']),$sqlPort;Database=$($config['SQL_DATABASE']);User Id=$($config['SQL_USERNAME']);Password=$($config['SQL_PASSWORD']);Encrypt=$sqlEncrypt;TrustServerCertificate=$sqlTrustCert;Connection Timeout=8;"

$pythonPath = Join-Path $scriptDir 'python\python.exe'
$httpClientScript = Join-Path $scriptDir 'http_client.py'
if (-not (Test-Path $pythonPath)) {
    throw "python.exe not found at $pythonPath - see README for where to get it."
}

# Shells out to the bundled portable Python for every HTTPS call - see the
# top-of-file comment for why. Request/response bodies go through temp files
# rather than captured console output, so encoding never depends on the
# console's codepage.
function Invoke-HttpRequest($method, $url, $body) {
    $outFile = [System.IO.Path]::GetTempFileName()
    $bodyFile = $null
    try {
        $pyArgs = @($httpClientScript, $method, $url, $agentToken, $outFile)
        if ($body -ne $null) {
            $bodyFile = [System.IO.Path]::GetTempFileName()
            [System.IO.File]::WriteAllText($bodyFile, $body, (New-Object System.Text.UTF8Encoding($false)))
            $pyArgs += $bodyFile
        }
        & $pythonPath @pyArgs
        if ($LASTEXITCODE -ne 0) {
            throw "python http_client.py exited with code $LASTEXITCODE calling $method $url"
        }
        return [System.IO.File]::ReadAllText($outFile, [System.Text.Encoding]::UTF8)
    } finally {
        Remove-Item $outFile -Force -ErrorAction SilentlyContinue
        if ($bodyFile) { Remove-Item $bodyFile -Force -ErrorAction SilentlyContinue }
    }
}

function Invoke-SqlQuery($query) {
    $conn = New-Object System.Data.SqlClient.SqlConnection($connectionString)
    try {
        $conn.Open()
        $cmd = $conn.CreateCommand()
        $cmd.CommandText = $query
        $cmd.CommandTimeout = 60
        $reader = $cmd.ExecuteReader()
        $rows = New-Object System.Collections.ArrayList
        while ($reader.Read()) {
            $row = @{}
            for ($i = 0; $i -lt $reader.FieldCount; $i++) {
                $value = $reader.GetValue($i)
                if ($reader.IsDBNull($i)) {
                    $row[$reader.GetName($i)] = $null
                } elseif ($value -is [DateTime]) {
                    # Explicit ISO 8601 as a plain string, converted *before*
                    # JSON serialization - JavaScriptSerializer's own default
                    # DateTime format (ASP.NET AJAX's "/Date(...)/ ") isn't
                    # something JS's Date constructor understands directly.
                    $row[$reader.GetName($i)] = $value.ToString('o')
                } else {
                    $row[$reader.GetName($i)] = $value
                }
            }
            [void]$rows.Add($row)
        }
        # .ToArray(), not the raw ArrayList - JavaScriptSerializer.Serialize()
        # throws a spurious "circular reference" error on an ArrayList nested
        # inside a hashtable (a PowerShell/.NET interop quirk with how it
        # walks ArrayList's indexer); a plain array serializes cleanly.
        return $rows.ToArray()
    } finally {
        $conn.Close()
    }
}

function Get-NextJob {
    $wc = New-ApiClient
    try {
        $responseText = $wc.DownloadString("$apiBaseUrl/agent/next-job")
    } finally {
        $wc.Dispose()
    }
    # A raw Dictionary<string,object>/ArrayList graph, not a PSObject - index
    # with ['key'], not .key.
    return $jsonSerializer.DeserializeObject($responseText)
}

function Submit-Result($sourceId, $payload) {
    $body = $jsonSerializer.Serialize($payload)
    $wc = New-ApiClient
    $wc.Headers.Add('Content-Type', 'application/json')
    try {
        [void]$wc.UploadString("$apiBaseUrl/agent/jobs/$sourceId/result", 'POST', $body)
    } finally {
        $wc.Dispose()
    }
}

function Invoke-PollCycle {
    $result = Get-NextJob
    if (-not $result['job']) { return }

    $job = $result['job']
    $sourceId = $job['sourceId']
    $name = $job['name']
    Write-Log "Picked up job for `"$name`" ($sourceId)"
    try {
        $rows = Invoke-SqlQuery $job['query']
        Submit-Result $sourceId @{ rows = $rows }
        Write-Log "Reported $($rows.Count) row(s) for `"$name`""
    } catch {
        $message = $_.Exception.Message
        Write-Log "Query failed for `"$name`": $message"
        try {
            Submit-Result $sourceId @{ error = $message }
        } catch {
            Write-Log "Also failed to report the error back: $($_.Exception.Message)"
        }
    }
}

Write-Log "CafeManager agent (PowerShell) starting - polling $apiBaseUrl every ${pollIntervalMs}ms"
while ($true) {
    try {
        Invoke-PollCycle
    } catch {
        Write-Log "Poll cycle failed: $($_.Exception.Message)"
    }
    Start-Sleep -Milliseconds $pollIntervalMs
}
