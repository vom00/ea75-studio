' Opens EA75 Studio from the Start menu: starts its bridge if it isn't running yet (no window), waits until it
' answers, then opens the app in its own browser window. Installed by deploy\install.ps1.
'   wscript launch.vbs "<path to chrome.exe or msedge.exe>"
Option Explicit
Dim sh, url, browser, i
Set sh = CreateObject("WScript.Shell")
url = "http://127.0.0.1:5176/"
browser = WScript.Arguments(0)

If Not BridgeUp() Then
  sh.Run "schtasks /run /tn ""EA75 Studio bridge""", 0, True
  For i = 1 To 40
    If BridgeUp() Then Exit For
    WScript.Sleep 250
  Next
End If
sh.Run """" & browser & """ --app=" & url, 1, False

Function BridgeUp()
  Dim x
  On Error Resume Next
  Set x = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  x.setTimeouts 1000, 1000, 1000, 1000
  x.open "GET", url & "api/status", False
  x.send
  BridgeUp = (Err.Number = 0)
  If BridgeUp Then BridgeUp = (x.Status = 200)
  On Error GoTo 0
End Function
