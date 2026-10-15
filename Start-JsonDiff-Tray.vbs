' Launches the JSON Diff tray host with NO console window visible.
' Double-click this file (or put a shortcut to it in Startup) to start.
Dim root : root = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & root & "\tray-host.ps1""", 0, False
