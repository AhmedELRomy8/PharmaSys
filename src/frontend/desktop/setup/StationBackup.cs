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
        using(var form=new Form { Text="Recovery password / كلمة الاسترجاع",ClientSize=new Size(380,90),StartPosition=FormStartPosition.CenterScreen }){
            if(src.ShowDialog()!=DialogResult.OK)return;
            var password=new TextBox {UseSystemPasswordChar=true,Width=342,Left=15,Top=10};
            var submit=new Button {Text="Restore",DialogResult=DialogResult.OK,Left=273,Top=45};
            form.Controls.Add(password);form.Controls.Add(submit);form.AcceptButton=submit;
            if(form.ShowDialog()!=DialogResult.OK || dst.ShowDialog()!=DialogResult.OK)return;
            if(File.Exists(dst.FileName))throw new IOException("Choose a new file to preserve existing data.");
            Decrypt(src.FileName,dst.FileName,password.Text);MessageBox.Show("Recovered database: "+dst.FileName,"PharmaSys");
        }
    }
    internal static int Run(string userDir) {
        var cfg=StationSetup.ReadPolicy(StationSetup.Installed);
        string data=Path.GetFullPath(userDir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"PharmaSys"));
        string db=Path.Combine(data,"pharmasys.db");if(!File.Exists(db))return 0;
        string stateFile=Path.Combine(data,"backup-status.json");
        FileStream lease;
        try {lease=new FileStream(Path.Combine(data,"backup.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}catch(IOException){return 0;}
        using(lease){
            var state=new BackupState();
            try{
                if(File.Exists(stateFile))state=StationSetup.Json.Deserialize<BackupState>(File.ReadAllText(stateFile))??state;
                string policyId;
                using(var hash=SHA256.Create())
                    policyId=Convert.ToBase64String(hash.ComputeHash(File.ReadAllBytes(StationSetup.Installed)));
                if(state.policyId==policyId && state.lastSuccessUtc.ToUniversalTime()>DateTime.UtcNow.AddHours(-cfg.hours) && state.lastSuccessUtc.ToUniversalTime()<=DateTime.UtcNow)return 0;
                string root=String.IsNullOrEmpty(cfg.folder)?Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments):cfg.folder;
                if(cfg.mode=="cloud" && !Directory.Exists(root))throw new DirectoryNotFoundException("The configured sync folder is unavailable.");
                string identity;
                using(var hash=SHA256.Create())identity=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(StationSetup.Device()+data.ToUpperInvariant()))).Replace("-","").Substring(0,20);
                string folder=Path.Combine(root,"PharmaSys Backups",identity);Directory.CreateDirectory(folder);
                string stamp=DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmssfff'Z'",CultureInfo.InvariantCulture);
                string final=Path.Combine(folder,"snapshot-"+stamp+(cfg.mode=="cloud"?".psbackup":".sqlite3"));
                string tmp=final+"."+Guid.NewGuid().ToString("N")+".partial";
                string snapshot=cfg.mode=="cloud"?Path.Combine(data,"backup-"+Guid.NewGuid().ToString("N")+".tmp"):tmp;
                try{
                    var psi=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"backend","PharmaSysBackend.exe"),
                        "--snapshot \""+db+"\" \""+snapshot+"\""){UseShellExecute=false,CreateNoWindow=true};
                    using(var proc=Process.Start(psi)){proc.WaitForExit();if(proc.ExitCode!=0)throw new IOException("SQLite snapshot verification failed.");}
                    if(cfg.mode=="cloud"){
                        var password=Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(cfg.protectedKey),null,DataProtectionScope.LocalMachine));
                        Encrypt(snapshot,tmp,password);
                    }
                    File.Move(tmp,final);
                    state.lastSuccessUtc=DateTime.UtcNow;state.location=final;state.error=null;state.policyId=policyId;
                    foreach(var f in Directory.EnumerateFiles(folder,"snapshot-*")){
                        var match=SnapshotName.Match(Path.GetFileName(f));DateTime created;
                        if(f!=final && match.Success && DateTime.TryParseExact(Path.GetFileName(f).Substring(9,19),"yyyyMMdd'T'HHmmssfff'Z'",CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out created)
                                && created<DateTime.UtcNow.AddDays(-cfg.days)) File.Delete(f);
                    }
                } finally {if(File.Exists(tmp))File.Delete(tmp);if(File.Exists(snapshot))File.Delete(snapshot);}
            }catch(Exception e){state.error=e.Message;}
            StationSetup.WriteAtomic(stateFile,StationSetup.Json.Serialize(state));return state.error==null?0:1;
        }
    }
}
