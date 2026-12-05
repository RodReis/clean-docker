Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = dir & "\node_modules\electron\dist\electron.exe"
If Not fso.FileExists(exe) Then
  MsgBox "Electron nao encontrado. Rode 'npm install' nesta pasta primeiro.", 16, "Limpador"
  WScript.Quit 1
End If
CreateObject("WScript.Shell").Run """" & exe & """ """ & dir & """", 1, False
