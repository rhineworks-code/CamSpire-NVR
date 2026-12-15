; CamSpire NVR – Windows-Setup (Inno Setup 6)
; Baut GitHub Actions (.github/workflows/windows.yml) -> Release "windows-setup" -> CamSpire-Setup.exe
;
; Ablauf für den Nutzer: Setup starten -> Weiter -> Weiter -> Fertig.
;  - Fehlt Docker Desktop, lädt das Setup es herunter, installiert es (mit WSL 2) und startet den PC neu.
;    Nach der Anmeldung geht die Einrichtung von selbst weiter.
;  - Danach läuft camspire-windows.ps1: Systemcheck, Empfehlung der Variante, Start von CamSpire.

#define AppName "CamSpire NVR"
#define AppVersion GetEnv("CAMSPIRE_VERSION")
#if AppVersion == ""
  #define AppVersion "0.0.0"
#endif
#define DockerUrl "https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe"

[Setup]
AppId={{6F3B1C2A-8E4D-4A7B-9C51-2D7E0F4A9B63}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=rhineworks
AppPublisherURL=https://camspire.de
DefaultDirName={sd}\CamSpire
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir=..\dist
OutputBaseFilename=CamSpire-Setup
SetupIconFile=camspire.ico
UninstallDisplayIcon={app}\camspire.ico
UninstallDisplayName={#AppName}
WizardStyle=modern
WizardSmallImageFile=wizard-small-55.bmp,wizard-small-110.bmp
Compression=lzma2
SolidCompression=yes
CloseApplications=no

[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[Messages]
de.WelcomeLabel2=Dieses Setup installiert [name/ver] auf deinem PC.%n%nFehlt Docker Desktop, wird es automatisch mitinstalliert. Danach prüft CamSpire deinen PC und empfiehlt die passende Variante.

[Tasks]
Name: "desktopicon"; Description: "Verknüpfung „CamSpire“ auf dem Desktop"; Flags: checkedonce

[Files]
Source: "..\camspire-windows.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\camspire-windows.cmd"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\docker-compose.windows.yml"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\docker-compose.windows-gpu.yml"; DestDir: "{app}"; Flags: ignoreversion
Source: "camspire.ico"; DestDir: "{app}"; Flags: ignoreversion

[Dirs]
Name: "{app}\config"

[INI]
Filename: "{app}\CamSpire.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:5080"
Filename: "{app}\CamSpire.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\camspire.ico"
Filename: "{app}\CamSpire.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"

[Icons]
Name: "{autoprograms}\CamSpire\CamSpire öffnen"; Filename: "{app}\CamSpire.url"; IconFilename: "{app}\camspire.ico"
Name: "{autoprograms}\CamSpire\CamSpire einrichten oder Variante wechseln"; Filename: "{app}\camspire-windows.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\camspire.ico"
Name: "{autoprograms}\CamSpire\System prüfen"; Filename: "{app}\camspire-windows.cmd"; Parameters: "-Check"; WorkingDir: "{app}"; IconFilename: "{app}\camspire.ico"
Name: "{autoprograms}\CamSpire\CamSpire deinstallieren"; Filename: "{uninstallexe}"
Name: "{autodesktop}\CamSpire"; Filename: "{app}\CamSpire.url"; IconFilename: "{app}\camspire.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\camspire-windows.cmd"; WorkingDir: "{app}"; Description: "CamSpire jetzt einrichten und starten"; Flags: postinstall nowait; Check: not RebootPending

[UninstallDelete]
Type: files; Name: "{app}\CamSpire.url"

[Code]
var
  DockerPage: TOutputMsgWizardPage;
  DownloadPage: TDownloadWizardPage;
  InstallDocker, RebootNeeded: Boolean;

function DockerInstalled: Boolean;
begin
  Result := FileExists(ExpandConstant('{commonpf64}\Docker\Docker\Docker Desktop.exe'))
         or RegKeyExists(HKLM64, 'SOFTWARE\Docker Inc.\Docker Desktop');
end;

function RebootPending: Boolean;
begin
  Result := RebootNeeded;
end;

procedure InitializeWizard;
begin
  InstallDocker := not DockerInstalled;
  DockerPage := CreateOutputMsgPage(wpWelcome, 'Docker Desktop wird mitinstalliert',
    'CamSpire läuft in Docker – das fehlt auf diesem PC noch.',
    'Das Setup lädt Docker Desktop (ca. 600 MB) herunter und installiert es zusammen mit WSL 2.' + #13#10 + #13#10 +
    'Danach ist ein Neustart nötig. Nach der Anmeldung geht die Einrichtung von CamSpire automatisch weiter' +
    ' (einmal die Windows-Abfrage „Änderungen zulassen“ bestätigen).' + #13#10 + #13#10 +
    'Docker Desktop ist für private Nutzung und kleine Firmen kostenlos.');
  DownloadPage := CreateDownloadPage(SetupMessage(msgWizardPreparing), 'Docker Desktop wird heruntergeladen …', nil);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = DockerPage.ID) and not InstallDocker;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = wpReady) and InstallDocker then begin
    DownloadPage.Clear;
    DownloadPage.Add('{#DockerUrl}', 'DockerDesktopInstaller.exe', '');
    DownloadPage.Show;
    try
      try
        DownloadPage.Download;
      except
        if DownloadPage.AbortedByUser then
          Result := False
        else begin
          MsgBox('Docker Desktop konnte nicht heruntergeladen werden:' + #13#10 + GetExceptionMessage + #13#10 + #13#10 +
                 'Internetverbindung prüfen und das Setup erneut starten – oder Docker Desktop selbst installieren:' + #13#10 +
                 'https://www.docker.com/products/docker-desktop/', mbError, MB_OK);
          Result := False;
        end;
      end;
    finally
      DownloadPage.Hide;
    end;
  end;
end;

procedure RunHidden(const FileName, Params: String);
var
  Code: Integer;
begin
  Exec(FileName, Params, '', SW_HIDE, ewWaitUntilTerminated, Code);
  Log(Format('%s %s -> %d', [FileName, Params, Code]));
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if (CurStep = ssPostInstall) and InstallDocker then begin
    WizardForm.StatusLabel.Caption := 'WSL 2 wird eingerichtet …';
    RunHidden(ExpandConstant('{sys}\wsl.exe'), '--install --no-distribution');
    RunHidden(ExpandConstant('{sys}\wsl.exe'), '--update');
    WizardForm.StatusLabel.Caption := 'Docker Desktop wird installiert (das dauert einige Minuten) …';
    if not Exec(ExpandConstant('{tmp}\DockerDesktopInstaller.exe'), 'install --quiet --accept-license --backend=wsl-2',
                '', SW_SHOW, ewWaitUntilTerminated, Code) or ((Code <> 0) and (Code <> 3010)) then begin
      MsgBox('Die Installation von Docker Desktop ist fehlgeschlagen (Code ' + IntToStr(Code) + ').' + #13#10 +
             'Bitte Docker Desktop selbst installieren und danach im Startmenü „CamSpire einrichten“ starten:' + #13#10 +
             'https://www.docker.com/products/docker-desktop/', mbError, MB_OK);
      Exit;
    end;
    // Nutzer darf Docker ohne Administrator verwenden
    RunHidden(ExpandConstant('{sys}\net.exe'), 'localgroup docker-users "' + GetUserNameString + '" /add');
    // Nach dem Neustart automatisch weitermachen
    RegWriteStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\RunOnce', 'CamSpireSetup',
      '"' + ExpandConstant('{app}\camspire-windows.cmd') + '" -AfterReboot');
    RebootNeeded := True;
  end;
end;

function NeedRestart: Boolean;
begin
  Result := RebootNeeded;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Code: Integer;
  Params: String;
  Purge: Boolean;
begin
  if CurUninstallStep = usUninstall then begin
    Params := '/c docker compose down --remove-orphans';
    Purge := MsgBox('Auch alle Aufnahmen, Gesichter und Einstellungen von CamSpire löschen?' + #13#10 + #13#10 +
              'Nein = Daten bleiben erhalten (bei einer neuen Installation sind sie wieder da).',
              mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
    if Purge then
      Params := '/c docker compose --profile ki down --remove-orphans --volumes --rmi all';
    // erst Container stoppen (braucht .env), dann ggf. Daten löschen
    Exec(ExpandConstant('{cmd}'), Params, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code);
    if Purge then begin
      DelTree(ExpandConstant('{app}\config'), True, True, True);
      DeleteFile(ExpandConstant('{app}\.env'));
    end;
    RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\RunOnce', 'CamSpireSetup');
  end;
end;
