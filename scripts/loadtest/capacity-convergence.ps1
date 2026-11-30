Set-StrictMode -Version Latest

function Get-CapacitySuccessfulIterations {
    param([Parameter(Mandatory)][pscustomobject]$Metrics)

    return [long][math]::Round($Metrics.iterationCount * (1 - $Metrics.businessErrorRate))
}

function Confirm-CapacityDanmu {
    param([long]$VideoId, [string]$RunId, [pscustomobject]$Scenario)

    $expectedWarmup = Get-CapacitySuccessfulIterations -Metrics $Scenario.warmup.metrics
    $expectedMeasurement = Get-CapacitySuccessfulIterations -Metrics $Scenario.measurement.metrics
    $where = "from danmu where video_id=$VideoId and status=0"
    $warmupQuery = "select count(distinct content) $where and content like 'p2-capacity danmu $RunId-warmup-%'"
    $measurementQuery = "select count(distinct content) $where and content like 'p2-capacity danmu $RunId-measurement-%'"
    $total = "select count(*) $where"
    $markerCount = "select count(*) $where and content like 'p2-capacity danmu $RunId-%'"
    $stats = "select danmu_count from video_stats where video_id=$VideoId"

    Wait-Until -TimeoutSeconds 120 -IntervalSeconds 2 -Description "P2 danmu persisted $expectedWarmup warmup and $expectedMeasurement measured messages" -Condition {
        [long](Get-MySqlScalar $warmupQuery) -eq $expectedWarmup -and
        [long](Get-MySqlScalar $measurementQuery) -eq $expectedMeasurement -and
        [long](Get-MySqlScalar $markerCount) -eq ($expectedWarmup + $expectedMeasurement) -and
        [long](Get-MySqlScalar $stats) -eq [long](Get-MySqlScalar $total)
    }
    return [pscustomobject]@{
        warmup = $expectedWarmup
        measurement = $expectedMeasurement
        totalVisible = [long](Get-MySqlScalar $total)
        videoCounter = [long](Get-MySqlScalar $stats)
    }
}

function Confirm-CapacityTranscode {
    param([string]$FileMd5, [string[]]$WorkerNames, [pscustomobject]$Scenario)

    $expected = (Get-CapacitySuccessfulIterations -Metrics $Scenario.warmup.metrics) +
        (Get-CapacitySuccessfulIterations -Metrics $Scenario.measurement.metrics)
    $where = "from video_transcode_task where file_md5='$FileMd5'"
    $completed = "$where and status=3 and rendition_status=2 and output_url is not null"
    Wait-Until -TimeoutSeconds 120 -IntervalSeconds 2 -Description "P2 $expected fully encoded uploads" -Condition {
        $expected -gt 0 -and [long](Get-MySqlScalar "select count(*) $where") -eq $expected -and
        [long](Get-MySqlScalar "select count(*) $completed") -eq $expected
    }

    $workers = foreach ($worker in $WorkerNames) {
        $logs = @(& docker logs $worker 2>&1)
        if ($LASTEXITCODE -ne 0) { throw "Cannot read P2 Worker logs for $worker" }
        $taskIds = @($logs | ForEach-Object {
            if ($_ -match 'Transcode task claimed, taskId=(direct_[a-f0-9]{32}), generation=') { $Matches[1] }
        } | Sort-Object -Unique)
        Assert-True ($taskIds.Count -gt 0) "Worker $worker did not claim a P2 upload"
        $ids = "'" + ($taskIds -join "','") + "'"
        $count = [long](Get-MySqlScalar "select count(*) $completed and task_id in ($ids)")
        Assert-True ($count -gt 0) "Worker $worker did not claim any completed P2 upload"
        $sample = Get-MySqlScalar "select output_url $completed and task_id in ($ids) order by task_id limit 1"
        $manifest = Invoke-CurlNoProxy -CurlArguments @('--fail', '--silent', '--show-error', '--max-time', '10', $sample)
        Assert-True ($script:CurlExitCode -eq 0 -and $manifest -match '^#EXTM3U') "Worker $worker produced an unreadable HLS master"
        [pscustomobject]@{ container = $worker; completedClaims = $count; hlsMaster = $sample }
    }
    return [pscustomobject]@{ completed = $expected; workers = @($workers) }
}
