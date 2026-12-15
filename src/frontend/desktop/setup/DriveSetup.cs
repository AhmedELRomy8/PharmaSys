using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

internal static class DriveSetup {
    const string Title = "PharmaSys Setup | Google Drive";

    // Launched by NSIS in the interactive user's Windows session, not the elevated account.
    internal static int Run(uint id) {
        using(var finished=new EventWaitHandle(false, EventResetMode.ManualReset, @"Local\PharmaSysDrive"+id)){
            try {
                var policy=StationSetup.ReadPolicy(StationSetup.Installed);
                if(policy.station=="client" || policy.mode!="drive")return 0;
                Application.EnableVisualStyles();
                var data=Environment.GetEnvironmentVariable("PHARMASYS_DATA_DIR");
                if(String.IsNullOrWhiteSpace(data))
                    data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"PharmaSys");
                data=Path.GetFullPath(data);
                Directory.CreateDirectory(data);
                string access=Path.Combine(data,"drive-access.bin");
                bool connected=File.Exists(access);
                string root=AppDomain.CurrentDomain.BaseDirectory;
                string client=Path.Combine(root,"drive-desktop.json");
                bool bundled=File.Exists(client) && new FileInfo(client).Length>10;
                string instructions="Encrypted backups will be uploaded to the selected account now and every 6 hours. " +
                    "On a new PC, the first upload starts when the pharmacy database is ready.\n\n";
                bool link=!connected;
                if(connected){
                    var choice=MessageBox.Show(instructions+"Use the existing Drive connection?\n\nYes: Keep this account\nNo: Disconnect and choose another account\nCancel: Disconnect and set up later",
                        Title,MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question);
                    if(choice!=DialogResult.Yes){
                        // Never upload to a previous account when a user chooses to switch or defer.
                        File.Delete(access);
                        if(choice==DialogResult.Cancel)return 0;
                        link=true;
                    }
                } else if(MessageBox.Show(instructions+"Connect Google Drive in your browser now?\n\nChoose No to keep only the encrypted offline copy until you connect in Settings.",
                    Title,MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return 0;
                if(link){
                    string source="bundled";
                    if(!bundled){
                        using(var picker=new OpenFileDialog {Title="Select a Google Desktop OAuth configuration",Filter="Desktop OAuth client|*.json"}){
                            if(picker.ShowDialog()!=DialogResult.OK)return 0;
                            source=picker.FileName;
                        }
                    }
                    while(true){
                        var start=new ProcessStartInfo(Path.Combine(root,"backend","PharmaSysBackend.exe"),
                            "--drive connect \""+data+"\" \""+source+"\""){UseShellExecute=false,CreateNoWindow=true};
                        using(var child=Process.Start(start)){
                            if(!child.WaitForExit(340000)){child.Kill();child.WaitForExit();}
                            if(child.ExitCode==0 && File.Exists(access))break;
                        }
                        if(MessageBox.Show("Google sign-in did not finish. Check your connection and retry, or cancel to connect later from Settings. Offline backups stay enabled.",
                            Title,MessageBoxButtons.RetryCancel,MessageBoxIcon.Warning)!=DialogResult.Retry)return 0;
                    }
                }
                bool scheduled=true;
                try{BackupSchedule.Configure(data,false);}catch{scheduled=false;}
                string info;
                if(File.Exists(Path.Combine(data,"pharmasys.db"))){
                    DateTime started=DateTime.UtcNow;
                    int result=StationBackup.Run(data,true);
                    string log=Path.Combine(data,"backup-status.json");
                    BackupState state=File.Exists(log) ? StationSetup.Json.Deserialize<BackupState>(File.ReadAllText(log)) : null;
                    DateTime uploaded;
                    bool verified=state!=null && (state.driveCode==0 || state.driveCode==16) &&
                        DateTime.TryParse(state.driveUploaded, System.Globalization.CultureInfo.InvariantCulture,
                            System.Globalization.DateTimeStyles.RoundtripKind, out uploaded) && uploaded.ToUniversalTime()>=started;
                    info=verified ? "The first encrypted upload was verified." :
                        "Upload is pending. Open Backup settings to review the status and retry.";
                    if(verified && result!=0)info+="\nCheck the offline backup location in Settings.";
                    if(verified && state.driveCode==16)info+="\nCheck the retention of older backups in Drive.";
                }else info="The first backup will start automatically when PharmaSys creates its database.";
                if(!scheduled)info+="\nKeep PharmaSys open for scheduled backups on this computer.";
                MessageBox.Show(info,Title,MessageBoxButtons.OK,MessageBoxIcon.Information);
                return 0;
            }catch(Exception){
                MessageBox.Show("Setup could not confirm Google Drive backups. Check Backup settings before relying on cloud copies.",
                    Title,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                return 1;
            }finally{finished.Set(); Thread.Sleep(500);}
        }
    }
}
