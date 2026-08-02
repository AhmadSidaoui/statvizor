<#
CafeManager agent — PowerShell version.

Does the exact same job as index.js (poll for a queued query, run it against
the local SQL Server, report rows/errors back) using only what's already on
a Windows 7 SP1 (or later) machine with PowerShell 5.1 and .NET Framework —
no Node.js, no npm install, nothing else to maintain.

Reads the same .env file as the Node version (KEY=VALUE per line), so the
same file you were already given works here unchanged.

Run manually:
    powershell.exe -ExecutionPolicy Bypass -File agent.ps1

Run via Task Scheduler:
    Program:   powershell.exe
    Arguments: -ExecutionPolicy Bypass -File "C:\CafeManagerAgent\agent.ps1"
#>

# Windows 7's .NET defaults to TLS 1.0, which Render (and most modern HTTPS
# hosts) refuse outright — this must be set before any Invoke-RestMethod call.
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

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

$apiBaseUrl = $config['API_BASE_URL']
$agentToken = $config['AGENT_TOKEN']
$pollIntervalMs = if ($config['POLL_INTERVAL_MS']) { [int]$config['POLL_INTERVAL_MS'] } else { 30000 }
$sqlPort = if ($config['SQL_PORT']) { $config['SQL_PORT'] } else { '1433' }
$sqlEncrypt = if ($config['SQL_ENCRYPT'] -eq 'true') { 'True' } else { 'False' }
$sqlTrustCert = if ($config['SQL_TRUST_SERVER_CERTIFICATE'] -ne 'false') { 'True' } else { 'False' }

$connectionString = "Server=$($config['SQL_HOST']),$sqlPort;Database=$($config['SQL_DATABASE']);User Id=$($config['SQL_USERNAME']);Password=$($config['SQL_PASSWORD']);Encrypt=$sqlEncrypt;TrustServerCertificate=$sqlTrustCert;Connection Timeout=8;"

$headers = @{ 'x-agent-token' = $agentToken }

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
                    # Explicit ISO 8601 — PowerShell's default DateTime-to-JSON
                    # stringification is locale-dependent and the backend needs
                    # something JS's Date constructor parses unambiguously.
                    $row[$reader.GetName($i)] = $value.ToString('o')
                } else {
                    $row[$reader.GetName($i)] = $value
                }
            }
            [void]$rows.Add($row)
        }
        return ,@($rows)
    } finally {
        $conn.Close()
    }
}

function Get-NextJob {
    return Invoke-RestMethod -Uri "$apiBaseUrl/agent/next-job" -Headers $headers -Method Get -TimeoutSec 15
}

function Submit-Result($sourceId, $payload) {
    # @() forces array serialization even for 0/1 rows — ConvertTo-Json
    # otherwise unwraps a single-element array into a bare object.
    $body = $payload | ConvertTo-Json -Depth 6
    Invoke-RestMethod -Uri "$apiBaseUrl/agent/jobs/$sourceId/result" -Headers $headers -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 30 | Out-Null
}

function Invoke-PollCycle {
    $result = Get-NextJob
    if (-not $result.job) { return }

    $job = $result.job
    Write-Log "Picked up job for `"$($job.name)`" ($($job.sourceId))"
    try {
        $rows = Invoke-SqlQuery $job.query
        Submit-Result $job.sourceId @{ rows = @($rows) }
        Write-Log "Reported $($rows.Count) row(s) for `"$($job.name)`""
    } catch {
        $message = $_.Exception.Message
        Write-Log "Query failed for `"$($job.name)`": $message"
        try {
            Submit-Result $job.sourceId @{ error = $message }
        } catch {
            Write-Log "Also failed to report the error back: $($_.Exception.Message)"
        }
    }
}

Write-Log "CafeManager agent (PowerShell) starting — polling $apiBaseUrl every ${pollIntervalMs}ms"
while ($true) {
    try {
        Invoke-PollCycle
    } catch {
        Write-Log "Poll cycle failed: $($_.Exception.Message)"
    }
    Start-Sleep -Milliseconds $pollIntervalMs
}
