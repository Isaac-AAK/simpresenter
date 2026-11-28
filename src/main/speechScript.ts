/**
 * PowerShell script that listens with the Windows speech recogniser (offline, built into Windows) and prints one
 * JSON object per line: {type:'ready'} | {type:'heard', texts, confidence, rejected} | {type:'level', value} | {type:'end'} | {type:'error', text}.
 * "texts" is the best guess and up to two alternatives ("one nine" is often heard as "one nineteen"; the app takes the first
 * that is a real passage).
 * "rejected" results are the recogniser's best guess when it wasn't sure; short references ("Psalm twenty three")
 * often land there, so they're passed on too (the app only ever suggests those, never puts them live by itself).
 * Environment: SP_GRAMMAR = SRGS grammar file; SP_WAV = a WAV file to read instead of the microphone (for testing);
 * SP_STDIN = 1: read sound from standard input (16 kHz, 16-bit, mono PCM) instead of the default microphone, for a
 * chosen input device that the app captures itself;
 * SP_PARENT = the app's process id: the script stops when the app is gone, so the microphone is never left listening.
 */
export const SPEECH_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Get-Texts($r) {
  # Best guess first, then the recogniser's alternatives; "..." marks the words around the reference.
  @($r) + @($r.Alternates | Select-Object -First 3) | ForEach-Object { ($_.Words | Where-Object { $_.Text -ne '...' } | ForEach-Object { $_.Text }) -join ' ' } |
    Where-Object { $_ } | Select-Object -Unique -First 3
}
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Speech
  $culture = [System.Globalization.CultureInfo]::GetCultureInfo('en-US')
  $info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq 'en-US' } | Select-Object -First 1
  if (-not $info) { Out-Json @{ type = 'error'; text = 'English (US) speech recognition is not installed. Add it in Windows Settings > Time & language > Speech.' }; exit 2 }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.Grammar($env:SP_GRAMMAR)))
  # Don't wait long for more words after a pause: references should appear quickly.
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(400)
  $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(600)
  if ($env:SP_WAV) { $engine.SetInputToWaveFile($env:SP_WAV) }
  elseif ($env:SP_STDIN) {
    # The recogniser wants a seekable stream; a live pipe isn't. This wrapper says it is, and reports how far it has read.
    Add-Type -TypeDefinition @'
public class LiveInput : System.IO.Stream {
  private readonly System.IO.Stream inner; private long read;
  public LiveInput(System.IO.Stream inner) { this.inner = inner; }
  public override bool CanRead { get { return true; } }
  public override bool CanSeek { get { return true; } }
  public override bool CanWrite { get { return false; } }
  public override long Length { get { return long.MaxValue; } }
  public override long Position { get { return read; } set { } }
  public override void Flush() { }
  public override long Seek(long offset, System.IO.SeekOrigin origin) { return read; }
  public override void SetLength(long value) { }
  public override void Write(byte[] buffer, int offset, int count) { throw new System.NotSupportedException(); }
  // The recogniser takes a short read as the end of the sound, so wait until the whole request is filled.
  public override int Read(byte[] buffer, int offset, int count) {
    int total = 0;
    while (total < count) { int n = inner.Read(buffer, offset + total, count - total); if (n <= 0) break; total += n; }
    read += total; return total;
  }
}
'@
    $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
    $engine.SetInputToAudioStream((New-Object LiveInput([Console]::OpenStandardInput())), $format)
  }
  else { $engine.SetInputToDefaultAudioDevice() }
} catch {
  Out-Json @{ type = 'error'; text = "Couldn't start listening: $($_.Exception.Message)" }
  exit 2
}
$lastLevel = [DateTime]::MinValue
$lastCheck = [DateTime]::UtcNow
Register-ObjectEvent $engine SpeechRecognized -SourceIdentifier heard | Out-Null
Register-ObjectEvent $engine SpeechRecognitionRejected -SourceIdentifier unsure | Out-Null
Register-ObjectEvent $engine AudioLevelUpdated -SourceIdentifier level | Out-Null
Register-ObjectEvent $engine RecognizeCompleted -SourceIdentifier done | Out-Null
$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Out-Json @{ type = 'ready' }
while ($true) {
  if ($env:SP_PARENT -and ([DateTime]::UtcNow - $lastCheck).TotalSeconds -ge 2) {
    $lastCheck = [DateTime]::UtcNow
    if (-not (Get-Process -Id ([int]$env:SP_PARENT) -ErrorAction SilentlyContinue)) { exit 0 }
  }
  $e = Wait-Event -Timeout 1
  if (-not $e) { continue }
  Remove-Event -EventIdentifier $e.EventIdentifier
  switch ($e.SourceIdentifier) {
    'heard' {
      $r = $e.SourceEventArgs.Result
      Out-Json @{ type = 'heard'; texts = @(Get-Texts $r); confidence = [Math]::Round($r.Confidence, 3); rejected = $false }
    }
    'unsure' {
      $r = $e.SourceEventArgs.Result
      if ($r -and $r.Words.Count -gt 0) {
        $texts = @(Get-Texts $r)
        if ($texts.Count -gt 0) { Out-Json @{ type = 'heard'; texts = $texts; confidence = [Math]::Round($r.Confidence, 3); rejected = $true } }
      }
    }
    'level' {
      $now = [DateTime]::UtcNow
      if (($now - $lastLevel).TotalMilliseconds -ge 150) { $lastLevel = $now; Out-Json @{ type = 'level'; value = $e.SourceEventArgs.AudioLevel } }
    }
    'done' { Out-Json @{ type = 'end' }; exit 0 }
  }
}
`
