param()
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$writer = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$writer.AutoFlush = $true

function Send-Response($obj) {
  $json = $obj | ConvertTo-Json -Depth 10 -Compress
  $writer.WriteLine($json)
}

try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class SkyUiaNative {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
}
"@
} catch {
  Send-Response @{ ok = $false; ready = $false; reason = 'uia_unavailable'; error = $_.Exception.Message }
  exit 1
}

$AE = [System.Windows.Automation.AutomationElement]
$TS = [System.Windows.Automation.TreeScope]
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$script:InteractiveTypes = @('Button','Edit','Hyperlink','MenuItem','ListItem','TabItem','CheckBox','RadioButton','ComboBox','TreeItem','Slider','Spinner','SplitButton','DataItem')
$script:PointerRoles = @('Button','SplitButton','CheckBox','RadioButton','MenuItem','TabItem','Hyperlink','ListItem','TreeItem','ComboBox')

$conds = @()
foreach ($t in $script:InteractiveTypes) {
  $ct = [System.Windows.Automation.ControlType]::$t
  $conds += (New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $ct))
}
$script:InteractiveCondition = New-Object System.Windows.Automation.OrCondition -ArgumentList (,[System.Windows.Automation.Condition[]]$conds)

function Get-Scale($request) {
  $s = 1.0
  if ($request.display -and $request.display.scaleFactor) {
    $f = [double]$request.display.scaleFactor
    if ($f -gt 0.5 -and $f -lt 8) { $s = $f }
  }
  return $s
}

function Get-Area($request) {
  if (-not $request.area) { return $null }
  $a = $request.area
  $w = [double]$a.width; $h = [double]$a.height
  if ($w -lt 2 -or $h -lt 2) { return $null }
  return @{ x = [double]$a.x; y = [double]$a.y; width = $w; height = $h }
}

function Find-WindowByPid([int]$procId) {
  $best = $null; $bestArea = 0
  try {
    $cond = New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty, $procId)
    $wins = $AE::RootElement.FindAll($TS::Children, $cond)
    foreach ($w in $wins) {
      try {
        $c = $w.Current
        if ($c.IsOffscreen) { continue }
        $b = $c.BoundingRectangle
        if ([double]::IsInfinity($b.X) -or [double]::IsNaN($b.X) -or [double]::IsInfinity($b.Width) -or [double]::IsNaN($b.Width)) { continue }
        if ($b.Width -lt 20 -or $b.Height -lt 20) { continue }
        $a = [double]$b.Width * [double]$b.Height
        if ($a -gt $bestArea) { $best = $w; $bestArea = $a }
      } catch {}
    }
  } catch {}
  return $best
}

function Get-TargetWindow($request) {
  $win = $null; $hwnd = [long]0; $procId = 0
  $target = $request.target
  if ($target -is [string] -and $target -match '^(\d+):(\d+)$') {
    $hwnd = [long]$Matches[1]; $wantPid = [int]$Matches[2]
    try {
      if ($hwnd -gt 0 -and [SkyUiaNative]::IsWindow([IntPtr]$hwnd)) {
        $el = $AE::FromHandle([IntPtr]$hwnd)
        if ($el -and [int]$el.Current.ProcessId -eq $wantPid) { $win = $el; $procId = $wantPid }
      }
    } catch {}
  }
  if (-not $win -and $request.pid) {
    $wantPid = 0
    if ([int]::TryParse([string]$request.pid, [ref]$wantPid) -and $wantPid -gt 0) {
      $fg = [SkyUiaNative]::GetForegroundWindow()
      $fgPid = [uint32]0
      if ($fg -ne [IntPtr]::Zero) { [void][SkyUiaNative]::GetWindowThreadProcessId($fg, [ref]$fgPid) }
      if ([int]$fgPid -eq $wantPid) {
        try { $el = $AE::FromHandle($fg); if ($el -and -not $el.Current.IsOffscreen) { $win = $el; $procId = $wantPid } } catch {}
      }
      if (-not $win) {
        $win = Find-WindowByPid $wantPid
        if ($win) { $procId = $wantPid }
      }
    }
  }
  if (-not $win) { return $null }
  try {
    $hwnd = [long]$win.Current.NativeWindowHandle
    if ($hwnd -le 0) {
      $fg = [SkyUiaNative]::GetForegroundWindow()
      if ($fg -ne [IntPtr]::Zero) { $hwnd = [long]$fg }
    }
    if ($procId -eq 0) { $procId = [int]$win.Current.ProcessId }
    if ($hwnd -le 0 -or $procId -le 0) { return $null }
    return @{ element = $win; hwnd = $hwnd; pid = $procId; windowId = ('{0}:{1}' -f $hwnd, $procId) }
  } catch { return $null }
}

function Get-RectDip($b, [double]$scale) {
  $x = [double]$b.X / $scale; $y = [double]$b.Y / $scale
  $w = [double]$b.Width / $scale; $h = [double]$b.Height / $scale
  if ([double]::IsInfinity($x) -or [double]::IsNaN($x) -or [double]::IsInfinity($y) -or [double]::IsNaN($y) -or [double]::IsInfinity($w) -or [double]::IsNaN($w) -or [double]::IsInfinity($h) -or [double]::IsNaN($h)) { return $null }
  if ($w -lt 2 -or $h -lt 2 -or $w -gt 12000 -or $h -gt 12000) { return $null }
  return @{ x = [math]::Round($x, 2); y = [math]::Round($y, 2); width = [math]::Round($w, 2); height = [math]::Round($h, 2) }
}

function Get-RuntimeId($el) {
  try { return (@($el.GetRuntimeId()) -join '.') } catch { return '' }
}

function Get-Role($el) {
  try { return ([string]$el.Current.ControlType.ProgrammaticName -replace '^ControlType\.', '') } catch { return 'Custom' }
}

function Clean-Text([string]$s, [int]$max = 80) {
  if ([string]::IsNullOrEmpty($s)) { return '' }
  $t = ($s -replace '[\u0000-\u001f\u007f]+', ' ' -replace '\s+', ' ').Trim()
  if ($t.Length -gt $max) { $t = $t.Substring(0, $max) }
  return $t
}

function Normalize-ToArea($rect, $area) {
  $cx = $rect.x + $rect.width / 2.0; $cy = $rect.y + $rect.height / 2.0
  $nx = [math]::Round((($cx - $area.x) * 1000.0) / [math]::Max(1.0, $area.width - 1.0))
  $ny = [math]::Round((($cy - $area.y) * 1000.0) / [math]::Max(1.0, $area.height - 1.0))
  if ($nx -lt 0) { $nx = 0 }; if ($nx -gt 1000) { $nx = 1000 }
  if ($ny -lt 0) { $ny = 0 }; if ($ny -gt 1000) { $ny = 1000 }
  $nw = [math]::Round(($rect.width * 1000.0) / [math]::Max(1.0, $area.width))
  $nh = [math]::Round(($rect.height * 1000.0) / [math]::Max(1.0, $area.height))
  if ($nw -lt 1) { $nw = 1 }; if ($nw -gt 1000) { $nw = 1000 }
  if ($nh -lt 1) { $nh = 1 }; if ($nh -gt 1000) { $nh = 1000 }
  return @{ x = [int]$nx; y = [int]$ny; width = [int]$nw; height = [int]$nh }
}

function Get-States($el, $role) {
  $st = @{}
  try { if ($el.Current.HasKeyboardFocus) { $st.focused = $true } } catch {}
  try {
    if ($role -eq 'CheckBox' -or $role -eq 'RadioButton' -or $role -eq 'MenuItem' -or $role -eq 'Button') {
      $p = $null
      if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) {
        $v = $p.Current.ToggleState
        if ($v -eq [System.Windows.Automation.ToggleState]::On) { $st.checked = $true }
        elseif ($v -eq [System.Windows.Automation.ToggleState]::Off) { $st.checked = $false }
        elseif ($v -eq [System.Windows.Automation.ToggleState]::Indeterminate) { $st.checked = 'mixed' }
      }
    }
  } catch {}
  try {
    if ($role -eq 'ListItem' -or $role -eq 'TabItem' -or $role -eq 'TreeItem' -or $role -eq 'DataItem') {
      $p = $null
      if ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) {
        if ($p.Current.IsSelected) { $st.selected = $true }
      }
    }
  } catch {}
  try {
    if ($role -eq 'ComboBox' -or $role -eq 'MenuItem' -or $role -eq 'TreeItem') {
      $p = $null
      if ($el.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$p)) {
        if ($p.Current.ExpandCollapseState -eq [System.Windows.Automation.ExpandCollapseState]::Expanded) { $st.expanded = $true }
      }
    }
  } catch {}
  return $st
}

function Invoke-Snapshot($request) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $scale = Get-Scale $request
  $area = Get-Area $request
  if (-not $area) { return @{ ok = $false; reason = 'bad_area' } }
  $excludePid = 0
  if ($request.excludePid) { [void][int]::TryParse([string]$request.excludePid, [ref]$excludePid) }
  $win = Get-TargetWindow $request
  if (-not $win) { return @{ ok = $false; reason = 'no_window' } }
  if ($excludePid -gt 0 -and $win.pid -eq $excludePid) { return @{ ok = $false; reason = 'excluded_window' } }
  $windowId = $win.windowId
  $maxNodes = 60
  if ($request.maxNodes) { $maxNodes = [math]::Max(1, [math]::Min(120, [int]$request.maxNodes)) }
  $els = $win.element.FindAll($TS::Descendants, $script:InteractiveCondition)
  $found = $els.Count
  $candidates = New-Object System.Collections.ArrayList
  $bindings = @{}
  $protected = New-Object System.Collections.ArrayList
  $skipped = 0
  for ($i = 0; $i -lt $els.Count; $i++) {
    if ($candidates.Count -ge $maxNodes) { break }
    try {
      $e = $els[$i]
      $c = $e.Current
      if ([int]$c.ProcessId -eq $excludePid) { continue }
      if ($c.IsOffscreen -or -not $c.IsEnabled) { continue }
      $role = Get-Role $e
      if ($script:InteractiveTypes -notcontains $role) { continue }
      $rect = Get-RectDip $c.BoundingRectangle $scale
      if (-not $rect) { continue }
      $cx = $rect.x + $rect.width / 2.0; $cy = $rect.y + $rect.height / 2.0
      if ($cx -lt ($area.x - 2) -or $cx -gt ($area.x + $area.width + 2) -or $cy -lt ($area.y - 2) -or $cy -gt ($area.y + $area.height + 2)) { continue }
      if ($rect.width -gt $area.width * 0.9 -or $rect.height -gt $area.height * 0.9) { $skipped++; continue }
      $norm = Normalize-ToArea $rect $area
      $isPassword = $false
      try { $isPassword = [bool]$c.IsPassword } catch {}
      if ($isPassword) {
        [void]$protected.Add(@{ rawRect = $rect; x = $norm.x; y = $norm.y; width = $norm.width; height = $norm.height })
        continue
      }
      $name = Clean-Text ([string]$c.Name) 80
      if (-not $name) { $name = Clean-Text ([string]$c.AutomationId) 80 }
      if (-not $name) { $skipped++; continue }
      $nativeId = Get-RuntimeId $e
      $id = 'c' + ($candidates.Count + 1)
      $cand = @{ id = $id; role = $role; name = $name; x = $norm.x; y = $norm.y; width = $norm.width; height = $norm.height }
      $states = Get-States $e $role
      foreach ($k in $states.Keys) { $cand[$k] = $states[$k] }
      [void]$candidates.Add($cand)
      $bindings[$id] = @{ id = $id; pid = $win.pid; windowId = $windowId; hwnd = $win.hwnd; role = $role; rawRole = $role; name = $name; nativeId = $nativeId; rawRect = $rect }
    } catch { $skipped++ }
  }
  $scope = @{ area = $area; panels = @($request.panels); display = $request.display }
  $observation = @{ observationId = $(if ($request.observationId) { [string]$request.observationId } else { [guid]::NewGuid().ToString() }); windowId = $windowId; capturedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); scope = $scope; candidates = @($candidates); bindings = $bindings; protectedRects = @($protected) }
  return @{ ok = $true; observation = $observation; stats = @{ elapsedMs = $sw.ElapsedMilliseconds; found = $found; exported = $candidates.Count; skipped = $skipped } }
}

function Invoke-HitTest($request) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $b = $request.binding
  if (-not $b -or -not $request.point) { return @{ ok = $false; matched = $false; reason = 'bad_request' } }
  $scale = 1.0
  if ($request.scale) { $scale = [double]$request.scale }
  if ($request.display -and $request.display.scaleFactor) { $scale = [double]$request.display.scaleFactor }
  $wantHwnd = 0; [void][long]::TryParse([string]$b.hwnd, [ref]$wantHwnd)
  if ($wantHwnd -le 0) { return @{ ok = $false; matched = $false; reason = 'bad_binding' } }
  $root = $null
  try { $root = $AE::FromHandle([IntPtr]$wantHwnd) } catch { return @{ ok = $false; matched = $false; reason = 'no_element' } }
  if (-not $root) { return @{ ok = $false; matched = $false; reason = 'no_element' } }
  $wantId = [string]$b.nativeId
  $wantPid = 0; [void][int]::TryParse([string]$b.pid, [ref]$wantPid)
  $rect0 = $b.rawRect
  $ptx = [double]$request.point.x; $pty = [double]$request.point.y
  $els = $root.FindAll($TS::Descendants, $script:InteractiveCondition)
  for ($i = 0; $i -lt $els.Count; $i++) {
    try {
      $e = $els[$i]
      $c = $e.Current
      if ($wantPid -gt 0 -and [int]$c.ProcessId -ne $wantPid) { continue }
      if ($c.IsOffscreen -or -not $c.IsEnabled) { continue }
      $rid = Get-RuntimeId $e
      $sameId = ($wantId -and $rid -and $rid -eq $wantId)
      if (-not $sameId) {
        $role = Get-Role $e
        $name = Clean-Text ([string]$c.Name) 80
        $sameId = ($role -eq $b.role -and $name -eq $b.name)
      }
      if (-not $sameId) { continue }
      $rect = Get-RectDip $c.BoundingRectangle $scale
      if (-not $rect) { continue }
      if ($ptx -lt $rect.x -or $ptx -gt ($rect.x + $rect.width) -or $pty -lt $rect.y -or $pty -gt ($rect.y + $rect.height)) { continue }
      $near = $false
      if ($rect0) {
        $dx = [math]::Abs($rect.x - [double]$rect0.x); $dy = [math]::Abs($rect.y - [double]$rect0.y)
        $dw = [math]::Abs($rect.width - [double]$rect0.width); $dh = [math]::Abs($rect.height - [double]$rect0.height)
        $near = ($dx -le 6 -and $dy -le 6 -and $dw -le 6 -and $dh -le 6)
      }
      if (-not $near) { return @{ ok = $false; matched = $false; reason = 'target_moved'; stats = @{ elapsedMs = $sw.ElapsedMilliseconds } } }
      return @{ ok = $true; matched = $true; reason = 'matched'; stats = @{ elapsedMs = $sw.ElapsedMilliseconds } }
    } catch {}
  }
  return @{ ok = $false; matched = $false; reason = 'different_element'; stats = @{ elapsedMs = $sw.ElapsedMilliseconds } }
}

function Invoke-Pointer($request) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $scale = Get-Scale $request
  $area = Get-Area $request
  if (-not $request.point) { return @{ ok = $false; matched = $false; reason = 'bad_point' } }
  $win = Get-TargetWindow $request
  if (-not $win) { return @{ ok = $false; matched = $false; reason = 'no_window'; stats = @{ elapsedMs = $sw.ElapsedMilliseconds } } }
  $els = $win.element.FindAll($TS::Descendants, $script:InteractiveCondition)
  $seen = $els.Count
  $allSeen = 0
  try { $allSeen = $win.element.FindAll($TS::Descendants, [System.Windows.Automation.Condition]::TrueCondition).Count } catch {}
  $best = $null
  $bestArea = [double]::MaxValue
  $ptx = [double]$request.point.x; $pty = [double]$request.point.y
  for ($i = 0; $i -lt $els.Count; $i++) {
    try {
      $e = $els[$i]
      $role = Get-Role $e
      if ($script:PointerRoles -notcontains $role) { continue }
      $c = $e.Current
      if (-not $c.IsEnabled -or $c.IsOffscreen) { continue }
      try { if ([bool]$c.IsPassword) { continue } } catch {}
      $name = Clean-Text ([string]$c.Name) 80
      if (-not $name) { continue }
      $rect = Get-RectDip $c.BoundingRectangle $scale
      if (-not $rect) { continue }
      if ($ptx -lt $rect.x -or $ptx -gt ($rect.x + $rect.width) -or $pty -lt $rect.y -or $pty -gt ($rect.y + $rect.height)) { continue }
      $a = [double]$rect.width * [double]$rect.height
      if ($a -ge $bestArea) { continue }
      $bestArea = $a
      $hw = [long]$c.NativeWindowHandle
      if ($hw -le 0) { $hw = $win.hwnd }
      $best = @{ role = $role; name = $name; rawRect = $rect; runtimeId = (Get-RuntimeId $e); hwnd = $hw; pid = [int]$c.ProcessId }
    } catch {}
  }
  if (-not $best) { return @{ ok = $false; matched = $false; reason = 'no_named_control'; stats = @{ elapsedMs = $sw.ElapsedMilliseconds }; debug = @{ windowId = $win.windowId; found = $seen; all = $allSeen; name = [string]$win.element.Current.Name; point = @{ x = $ptx; y = $pty }; scale = $scale } } }
  if ($area) {
    $norm = Normalize-ToArea $best.rawRect $area
    $best.x = $norm.x; $best.y = $norm.y; $best.width = $norm.width; $best.height = $norm.height
  }
  $best.ok = $true; $best.matched = $true
  $best.stats = @{ elapsedMs = $sw.ElapsedMilliseconds }
  return $best
}

Send-Response @{ ok = $true; ready = $true; backend = 'uia'; platform = 'win32' }

while ($true) {
  $line = $null
  try { $line = $reader.ReadLine() } catch { break }
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $req = $null
  try { $req = $line | ConvertFrom-Json } catch {
    Send-Response @{ id = $null; ok = $false; reason = 'bad_json' }
    continue
  }
  $id = $req.id
  if ($req.type -eq 'shutdown' -or $req.type -eq 'close') { break }
  try {
    if ($req.type -eq 'ping') { Send-Response @{ id = $id; ok = $true; pong = $true }; continue }
    if ($req.type -eq 'snapshot') {
      $r = Invoke-Snapshot $req.request
      $r.id = $id
      Send-Response $r
      continue
    }
    if ($req.type -eq 'hitTest') {
      $r = Invoke-HitTest $req.request
      $r.id = $id
      Send-Response $r
      continue
    }
    if ($req.type -eq 'pointer') {
      $r = Invoke-Pointer $req.request
      $r.id = $id
      Send-Response $r
      continue
    }
    Send-Response @{ id = $id; ok = $false; reason = 'unknown_type' }
  } catch {
    Send-Response @{ id = $id; ok = $false; reason = 'uia_error'; error = $_.Exception.Message }
  }
}
