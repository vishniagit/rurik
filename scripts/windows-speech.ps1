$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$engine = [Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$voice = $engine::AllVoices | Where-Object Language -eq 'ru-RU' | Select-Object -First 1
if (-not $voice) { throw 'No local Russian voice' }
$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))
if (-not $text -or $text.Length -gt 700) { throw 'Invalid text length' }
$speaker = $engine::new()
try {
    $speaker.Voice = $voice
    $pending = $speaker.SynthesizeTextToStreamAsync($text)
    $async = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $resultType = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
    $task = $async.MakeGenericMethod($resultType).Invoke($null, @($pending))
    $task.Wait()
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($task.Result)
    try { $stream.CopyTo([Console]::OpenStandardOutput()) }
    finally { $stream.Dispose() }
} finally { $speaker.Dispose() }
