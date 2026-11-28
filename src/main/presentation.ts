import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

/*
 * Turns presentation files into one picture per slide (1920×1080 PNGs named Slide1.png, Slide2.png, …):
 *  - PowerPoint and anything PowerPoint opens (pptx, ppt, pps, templates, OpenDocument .odp), with the speaker notes;
 *  - PDF (slides saved as PDF, Keynote / Google Slides / Canva exports) using Windows' own PDF renderer, so no
 *    other program is needed.
 * Paths go to the scripts through environment variables, never spliced into the script text.
 */

export const POWERPOINT_EXTENSIONS = ['pptx', 'ppt', 'pptm', 'pps', 'ppsx', 'ppsm', 'pot', 'potx', 'potm', 'odp']
export const PRESENTATION_EXTENSIONS = [...POWERPOINT_EXTENSIONS, 'pdf']

const POWERPOINT_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ppt = New-Object -ComObject PowerPoint.Application
try {
  $pres = $ppt.Presentations.Open($env:SA_PPT_FILE, $true, $false, $false)
  $pres.Export($env:SA_PPT_OUT, 'PNG', 1920, 1080)
  # Speaker notes: the body placeholder (type 2) of each slide's notes page.
  $notes = @()
  foreach ($s in $pres.Slides) {
    $t = ''
    try {
      foreach ($ph in $s.NotesPage.Shapes.Placeholders) {
        if ($ph.PlaceholderFormat.Type -eq 2 -and $ph.HasTextFrame) { $t = [string]$ph.TextFrame.TextRange.Text }
      }
    } catch { }
    $notes += , ($t -replace [char]13, [char]10)
  }
  $json = ConvertTo-Json -InputObject @($notes) -Compress
  [IO.File]::WriteAllText((Join-Path $env:SA_PPT_OUT 'notes.json'), $json, (New-Object Text.UTF8Encoding($false)))
  $pres.Close()
} finally {
  if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }
}`

const PDF_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$opTask = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1' } | Select-Object -First 1
$actTask = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Op($op, [Type]$type) { $t = $opTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
function Wait-Act($op) { $t = $actTask.Invoke($null, @($op)); $t.Wait(-1) | Out-Null }
[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.StorageFolder, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:SA_PPT_FILE)) ([Windows.Storage.StorageFile])
$doc = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
$folder = Wait-Op ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($env:SA_PPT_OUT)) ([Windows.Storage.StorageFolder])
for ($i = 0; $i -lt $doc.PageCount; $i++) {
  $page = $doc.GetPage($i)
  # Fit inside 1920x1080, keeping the page's shape.
  $scale = [Math]::Min(1920 / $page.Size.Width, 1080 / $page.Size.Height)
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = [uint32][Math]::Round($page.Size.Width * $scale)
  $opts.DestinationHeight = [uint32][Math]::Round($page.Size.Height * $scale)
  $out = Wait-Op ($folder.CreateFileAsync("Slide$($i + 1).png", [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
  $stream = Wait-Op ($out.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
  try { Wait-Act ($page.RenderToStreamAsync($stream, $opts)) } finally { $stream.Dispose(); $page.Dispose() }
}`

function run(script: string, file: string, outDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { env: { ...process.env, SA_PPT_FILE: file, SA_PPT_OUT: outDir }, timeout: 300_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, _out, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve())
    )
  })
}

/** Exports every slide (or PDF page) of `file` into `outDir`. Returns the speaker notes, one per slide ('' when none). */
export async function exportPresentation(file: string, outDir: string): Promise<{ notes: string[] }> {
  if (extname(file).toLowerCase() === '.pdf') {
    try {
      await run(PDF_SCRIPT, file, outDir)
    } catch (e) {
      throw new Error(`Couldn't read the PDF: ${e instanceof Error ? e.message : String(e)}`)
    }
    return { notes: [] }
  }
  try {
    await run(POWERPOINT_SCRIPT, file, outDir)
  } catch (e) {
    throw new Error(`PowerPoint couldn't export it (is Microsoft PowerPoint installed?): ${e instanceof Error ? e.message : String(e)}`)
  }
  const notesFile = join(outDir, 'notes.json')
  let notes: string[] = []
  if (existsSync(notesFile)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(notesFile, 'utf8').replace(/^﻿/, ''))
      if (Array.isArray(parsed)) notes = parsed.map((n) => (typeof n === 'string' ? n.trim() : ''))
    } catch {
      // notes are a bonus; the slides still import
    }
  }
  return { notes }
}
