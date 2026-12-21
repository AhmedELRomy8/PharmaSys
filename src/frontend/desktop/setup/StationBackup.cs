using System;
using System.Linq;
using System.Text;
using System.IO;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Windows.Forms;
using System.Drawing;
using System.Globalization;
using System.Text.RegularExpressions;

internal sealed class BackupState {
    public int driveCode {get;set;}
    public string driveUploaded {get;set;}
    public string lastOffline {get;set;}
    public string offlineLocation {get;set;}
    public DateTime lastSuccessUtc {get;set;}
    public string location {get;set;}
    public string error {get;set;}
    public string policyId {get;set;}
}
internal static class StationBackup {
    const int Iterations=250000;
    static readonly byte[] Magic=Encoding.ASCII.GetBytes("PHARMAB1");
    static readonly Regex SnapshotName=new Regex(@"^snapshot-\d{8}T\d{9}Z\.(sqlite3|psbackup)$",RegexOptions.CultureInvariant);
    static byte[] Random(int count) {var b=new byte[count];using(var r=RandomNumberGenerator.Create())r.GetBytes(b);return b;}
    static byte[] Read(FileStream file,int count) {
        byte[] b=new byte[count];int n=0;
        while(n<count){int k=file.Read(b,n,count-n);if(k==0)throw new InvalidDataException("Incomplete backup.");n+=k;}
        return b;
    }
    static byte[] Mac(FileStream f,byte[] key,long length) {
        using(var mac=new HMACSHA256(key)){
            f.Position=0;byte[] buf=new byte[65536];
            while(length>0){int n=f.Read(buf,0,(int)Math.Min(length,buf.Length));if(n==0)throw new EndOfStreamException();mac.TransformBlock(buf,0,n,buf,0);length-=n;}
            mac.TransformFinalBlock(new byte[0],0,0);return mac.Hash;
        }
    }
    internal static void Encrypt(string input,string output,string password) {
        byte[] salt=Random(16),iv=Random(16);
        using(var keys=new Rfc2898DeriveBytes(password,salt,Iterations,HashAlgorithmName.SHA256))
        using(var aes=Aes.Create())
        using(var f=new FileStream(output,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
            aes.Key=keys.GetBytes(32);aes.IV=iv;byte[] auth=keys.GetBytes(32);
            f.Write(Magic,0,8);f.Write(salt,0,16);f.Write(iv,0,16);
            using(var stream=new CryptoStream(f,aes.CreateEncryptor(),CryptoStreamMode.Write,true))
            using(var source=File.OpenRead(input)){source.CopyTo(stream);stream.FlushFinalBlock();}
            byte[] tag=Mac(f,auth,f.Length);f.Write(tag,0,tag.Length);f.Flush(true);
        }
    }
    internal static void Decrypt(string input,string output,string password) {
        using(var f=File.OpenRead(input)){
            if(f.Length<88 || !Read(f,8).SequenceEqual(Magic))throw new InvalidDataException("Unknown or incomplete backup.");
            byte[] salt=Read(f,16),iv=Read(f,16);
            using(var keys=new Rfc2898DeriveBytes(password,salt,Iterations,HashAlgorithmName.SHA256))
            using(var aes=Aes.Create()){
                aes.Key=keys.GetBytes(32);aes.IV=iv;
                var expected=Mac(f,keys.GetBytes(32),f.Length-32);var actual=Read(f,32);
                int diff=0;for(int i=0;i<32;i++)diff|=expected[i]^actual[i];
                if(diff!=0)throw new InvalidDataException("Incorrect password or damaged backup.");
                string tmp=output+"."+Guid.NewGuid().ToString("N")+".partial";f.Position=40;
                try {
                    using(var dst=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write))
                    using(var plain=new CryptoStream(dst,aes.CreateDecryptor(),CryptoStreamMode.Write)){
                        byte[] buffer=new byte[65536];long left=f.Length-72;
                        while(left>0){int n=f.Read(buffer,0,(int)Math.Min(left,buffer.Length));if(n==0)throw new EndOfStreamException();plain.Write(buffer,0,n);left-=n;}
                        plain.FlushFinalBlock();
                    }
                    File.Move(tmp,output);
                } finally {if(File.Exists(tmp)) File.Delete(tmp);}
            }
        }
    }
    internal static void RestoreDialog() {
        Application.EnableVisualStyles();
        using(var src=new OpenFileDialog {Filter="Encrypted PharmaSys backup|*.psbackup"})
        using(var dst=new SaveFileDialog {Filter="Recovered SQLite database|*.sqlite3",FileName="recovered.sqlite3"})
        using(var form=new Form { Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text="Recovery password",ClientSize=new Size(380,90),StartPosition=FormStartPosition.CenterScreen }){
            if(src.ShowDialog()!=DialogResult.OK)return;
            var password=new TextBox {UseSystemPasswordChar=true,Width=342,Left=15,Top=10};
            var submit=new Button {Text="Restore",DialogResult=DialogResult.OK,Left=273,Top=45};
            form.Controls.Add(password);form.Controls.Add(submit);form.AcceptButton=submit;
            if(form.ShowDialog()!=DialogResult.OK || dst.ShowDialog()!=DialogResult.OK)return;
            if(File.Exists(dst.FileName))throw new IOException("Choose a new file to preserve existing data.");
            Decrypt(src.FileName,dst.FileName,password.Text);MessageBox.Show("Recovered database: "+dst.FileName,"PharmaSys");
        }
    }
    // Copy within the destination filesystem so readers only see complete snapshots.
    static void Publish(string source,string target,bool replace) {
        string tmp=target+"."+Guid.NewGuid().ToString("N")+".partial";
        try {
            File.Copy(source,tmp);
            if(replace && File.Exists(target))File.Replace(tmp,target,null);
            else File.Move(tmp,target);
        } finally {if(File.Exists(tmp))File.Delete(tmp);}
    }
    static void ExpireHistory(string folder,string latest,int days) {
        foreach(var f in Directory.EnumerateFiles(folder,"snapshot-*")){
            var name=Path.GetFileName(f);DateTime created;
            if(f!=latest && SnapshotName.IsMatch(name) && Path.GetExtension(f)==Path.GetExtension(latest)
              && DateTime.TryParseExact(name.Substring(9,19),"yyyyMMdd'T'HHmmssfff'Z'",CultureInfo.InvariantCulture,
                  DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out created)
              && created<DateTime.UtcNow.AddDays(-days))File.Delete(f);
        }
    }
    static int Upload(string data,string source,string identity,string stamp,int days) {
        if(!File.Exists(Path.Combine(data,"drive-access.bin")))return 11;
        var args=String.Format(CultureInfo.InvariantCulture,"--drive upload \"{0}\" \"{1}\" {2} {3} {4}",data,source,identity,stamp,days);
        var psi=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"backend","PharmaSysBackend.exe"),args)
            {UseShellExecute=false,CreateNoWindow=true};
        using(var process=Process.Start(psi)){
            if(!process.WaitForExit(900000)){process.Kill();process.WaitForExit();return 15;}
            return process.ExitCode;
        }
    }
    internal static int Run(string userDir,bool force=false) {
        var cfg=StationSetup.ReadPolicy(StationSetup.Installed);
        if(cfg.station=="client")return 0;
        string data=Path.GetFullPath(userDir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"PharmaSys"));
        string db=Path.Combine(data,"pharmasys.db");if(!File.Exists(db))return 0;
        string stateFile=Path.Combine(data,"backup-status.json");
        FileStream lease;
        try {lease=new FileStream(Path.Combine(data,"backup.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}catch(IOException){return force?2:0;}
        using(lease){
            var state=new BackupState();
            try{
                if(File.Exists(stateFile))state=StationSetup.Json.Deserialize<BackupState>(File.ReadAllText(stateFile))??state;
                string policyId;
                using(var hash=SHA256.Create())
                    policyId=Convert.ToBase64String(hash.ComputeHash(File.ReadAllBytes(StationSetup.Installed)));
                var started=DateTime.UtcNow;
                bool direct=cfg.mode=="drive";
                if(!direct){state.driveCode=0;state.driveUploaded=null;}
                bool connected=File.Exists(Path.Combine(data,"drive-access.bin"));
                bool pending=direct && connected && ((state.driveCode!=0 && state.driveCode!=16) ||
                    String.IsNullOrEmpty(state.driveUploaded) || File.GetLastWriteTimeUtc(Path.Combine(data,"drive-access.bin"))>state.lastSuccessUtc.ToUniversalTime());
                if(!force && !pending && String.IsNullOrEmpty(state.error) && state.policyId==policyId &&
                    state.lastSuccessUtc.ToUniversalTime()>started.AddHours(-cfg.hours).AddMinutes(2) &&
                    state.lastSuccessUtc.ToUniversalTime()<=started)return 0;
                bool cloud=cfg.mode=="cloud" || direct;
                bool emergency=!String.IsNullOrWhiteSpace(cfg.offlineFolder);
                string root=String.IsNullOrEmpty(cfg.folder)?Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments):cfg.folder;
                string identity;
                using(var hash=SHA256.Create())identity=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(StationSetup.Device()+data.ToUpperInvariant()))).Replace("-","").Substring(0,20);
                string stamp=DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmssfff'Z'",CultureInfo.InvariantCulture);
                string ext=cloud?".psbackup":".sqlite3";
                string snapshot=Path.Combine(data,"backup-"+Guid.NewGuid().ToString("N")+".tmp");
                string payload=cloud?snapshot+".encrypted":snapshot;
                if(state.policyId!=policyId) state=new BackupState();
                try{
                    var psi=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"backend","PharmaSysBackend.exe"),
                        "--snapshot \""+db+"\" \""+snapshot+"\""){UseShellExecute=false,CreateNoWindow=true};
                    using(var proc=Process.Start(psi)){proc.WaitForExit();if(proc.ExitCode!=0)throw new IOException("SQLite snapshot verification failed.");}
                    if(cloud){
                        var password=Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(cfg.protectedKey),null,DataProtectionScope.LocalMachine));
                        Encrypt(snapshot,payload,password);
                    }
                    string failure=null;
                    if(emergency){
                        try {
                            if(!Directory.Exists(cfg.offlineFolder))throw new IOException("Offline folder unavailable.");
                            string local=Path.Combine(cfg.offlineFolder,"PharmaSys Backups",identity);
                            Directory.CreateDirectory(local);
                            string latest=Path.Combine(local,"latest"+ext);
                            Publish(payload,latest,true);
                            state.offlineLocation=latest;
                            state.lastOffline=DateTime.UtcNow.ToString("o",CultureInfo.InvariantCulture);
                            if(!cloud)state.location=latest;
                        } catch(Exception e) {failure="Offline copy: "+e.Message;}
                    }
                    // Older policies without an emergency folder retain their existing schedule and history.
                    if(direct) {
                        state.driveCode=Upload(data,payload,identity,stamp,cfg.days);
                        if(state.driveCode==0 || state.driveCode==16) {
                            state.driveUploaded=DateTime.UtcNow.ToString("o",CultureInfo.InvariantCulture);
                            state.location="PharmaSys Backups - "+identity+"/snapshot-"+stamp+".psbackup";
                        }
                    } else if(cloud || !emergency){
                        try {
                            if(cloud && !Directory.Exists(root))throw new DirectoryNotFoundException("Sync folder unavailable.");
                            string folder=Path.Combine(root,"PharmaSys Backups",identity);
                            Directory.CreateDirectory(folder);
                            string final=Path.Combine(folder,"snapshot-"+stamp+ext);
                            Publish(payload,final,false);
                            state.location=final;
                            ExpireHistory(folder,final,cfg.days);
                        } catch(Exception e) {failure=(failure==null?"":failure+" ")+(cloud?"Sync folder: ":"Local backup: ")+e.Message;}
                    }
                    state.policyId=policyId;
                    if(failure!=null)throw new IOException(failure);
                    state.lastSuccessUtc=started;state.error=null;
                } finally {
                    if(File.Exists(snapshot))File.Delete(snapshot);
                    if(cloud && File.Exists(payload))File.Delete(payload);
                }
            }catch(Exception e){state.error=e.Message;}
            StationSetup.WriteAtomic(stateFile,StationSetup.Json.Serialize(state));
            return state.error==null && (state.driveCode==0 || state.driveCode==16 || state.driveCode==11)?0:1;
        }
    }
}
