# Read-only: reads Windows' cached, already-parsed HID descriptor for each interface.
# Calls only CreateFile(access=0), HidD_GetPreparsedData, HidP_GetCaps/ValueCaps/ButtonCaps.
# None of these send USB traffic to the device (no string-descriptor or report requests).
param([string]$Vid = '0C45', [string]$ProductId = '800A')

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class HidCaps {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  public static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sa, uint disp, uint flags, IntPtr tmpl);
  [DllImport("hid.dll")] public static extern bool HidD_GetPreparsedData(SafeFileHandle h, out IntPtr pp);
  [DllImport("hid.dll")] public static extern bool HidD_FreePreparsedData(IntPtr pp);
  [DllImport("hid.dll")] public static extern int HidP_GetCaps(IntPtr pp, byte[] caps);
  [DllImport("hid.dll")] public static extern int HidP_GetValueCaps(int type, byte[] buf, ref ushort len, IntPtr pp);
  [DllImport("hid.dll")] public static extern int HidP_GetButtonCaps(int type, byte[] buf, ref ushort len, IntPtr pp);
}
'@

$guid = '{4d1e55b2-f16f-11cf-88cb-001111000030}'
$devs = Get-PnpDevice -PresentOnly -Class HIDClass,Keyboard,Mouse -ErrorAction SilentlyContinue |
  Where-Object { $_.InstanceId -match "^HID\\VID_$Vid&PID_$ProductId" } | Sort-Object InstanceId

foreach ($d in $devs) {
  $path = '\\?\' + ($d.InstanceId -replace '\\', '#') + '#' + $guid
  $h = [HidCaps]::CreateFile($path, 0, 3, [IntPtr]::Zero, 3, 0, [IntPtr]::Zero)
  if ($h.IsInvalid) { "{0}`n  open failed (err {1})" -f $d.InstanceId, [Runtime.InteropServices.Marshal]::GetLastWin32Error(); continue }
  $pp = [IntPtr]::Zero
  if (-not [HidCaps]::HidD_GetPreparsedData($h, [ref]$pp)) { "{0}`n  no preparsed data" -f $d.InstanceId; $h.Close(); continue }
  $c = New-Object byte[] 64
  [void][HidCaps]::HidP_GetCaps($pp, $c)
  $u = [BitConverter]::ToUInt16($c,0); $up = [BitConverter]::ToUInt16($c,2)
  $inL = [BitConverter]::ToUInt16($c,4); $outL = [BitConverter]::ToUInt16($c,6); $featL = [BitConverter]::ToUInt16($c,8)
  "{0}  [{1}]`n  UsagePage=0x{2:X4} Usage=0x{3:X4}  InputLen={4} OutputLen={5} FeatureLen={6}" -f $d.InstanceId, $d.FriendlyName, $up, $u, $inL, $outL, $featL
  foreach ($t in @(@{n='Input';v=0},@{n='Output';v=1},@{n='Feature';v=2})) {
    $ids = @()
    foreach ($fn in 'Value','Button') {
      $len = [uint16]64; $buf = New-Object byte[] (72*64)
      $st = if ($fn -eq 'Value') { [HidCaps]::HidP_GetValueCaps($t.v, $buf, [ref]$len, $pp) } else { [HidCaps]::HidP_GetButtonCaps($t.v, $buf, [ref]$len, $pp) }
      for ($i=0; $i -lt $len; $i++) {
        $o = $i*72
        $rid = $buf[$o+2]; $page = [BitConverter]::ToUInt16($buf,$o)
        $umin = [BitConverter]::ToUInt16($buf,$o+56)
        if ($fn -eq 'Value') { $bits=[BitConverter]::ToUInt16($buf,$o+18); $cnt=[BitConverter]::ToUInt16($buf,$o+20); $ids += ('id=0x{0:X2} page=0x{1:X4} usage=0x{2:X4} {3}x{4}bit' -f $rid,$page,$umin,$cnt,$bits) }
        else { $ids += ('id=0x{0:X2} page=0x{1:X4} buttons' -f $rid,$page) }
      }
    }
    if ($ids.Count) { "    {0}: {1}" -f $t.n, (($ids | Select-Object -Unique) -join '; ') }
  }
  [void][HidCaps]::HidD_FreePreparsedData($pp); $h.Close()
}
