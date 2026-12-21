using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Reflection;
using System.Drawing;
using System.Windows.Forms;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Microsoft.Win32;

internal sealed class SignedLicense { public string payload { get; set; } public string signature { get; set; } }
internal sealed class Grant { public string product { get; set; } public string device { get; set; } public string customer { get; set; } }
internal sealed class Policy {
    public SignedLicense license { get; set; }
    public string station { get; set; }
    public string mode { get; set; }
    public string folder { get; set; }
    public string offlineFolder { get; set; }
    public string provider { get; set; }
    public int hours { get; set; }
    public int days { get; set; }
    public string protectedKey { get; set; }
}

internal static class StationSetup {
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    internal static readonly string Installed = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "workstation.json");
    internal static Policy Defaults() { return new Policy { station="standalone", mode="local", folder="", hours=6, days=30 }; }
    internal static string Device() {
        using (var registry = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
        using (var key = registry.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography"))
        using (var sha = SHA256.Create()) {
            var id = key == null ? null : key.GetValue("MachineGuid") as string;
            Guid guid;
            if (!Guid.TryParse(id, out guid)) throw new InvalidDataException("Windows device ID is unavailable.");
            return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes("PharmaSys:v1:" + guid.ToString("D")))).Replace("-","");
        }
    }
    internal static Grant Verify(SignedLicense signed) {
        if (signed == null) throw new InvalidDataException("Select a PharmaSys license file for this device.");
        byte[] bytes = Convert.FromBase64String(signed.payload);
        using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("publisher.xml")))
        using (var rsa = new RSACryptoServiceProvider(new CspParameters(24) { Flags = CspProviderFlags.CreateEphemeralKey })) {
            rsa.FromXmlString(reader.ReadToEnd());
            if (!rsa.VerifyData(bytes, "SHA256", Convert.FromBase64String(signed.signature)))
                throw new InvalidDataException("Invalid publisher signature.");
        }
        var grant = Json.Deserialize<Grant>(Encoding.UTF8.GetString(bytes));
        if (grant.product != "PharmaSys-Desktop-v1" || grant.device != Device())
            throw new InvalidDataException("This license belongs to a different device or product.");
        return grant;
    }
    internal static Policy ReadPolicy(string file) {
        var value = Json.Deserialize<Policy>(File.ReadAllText(file));
        Verify(value.license);
        if (!(new [] {1,6,24,168}).Contains(value.hours) || value.days < 1 || value.days > 3650 ||
                !(value.mode == "local" || value.mode == "cloud" || value.mode == "drive"))
            throw new InvalidDataException("Invalid backup configuration.");
        if (!String.IsNullOrEmpty(value.folder) && !Path.IsPathRooted(value.folder))
            throw new InvalidDataException("Choose an absolute backup directory.");
        if (value.mode == "cloud" && (String.IsNullOrWhiteSpace(value.folder) || String.IsNullOrEmpty(value.protectedKey)))
            throw new InvalidDataException("Cloud backups require a sync directory and recovery password.");
        if(value.station!=null && value.station!="host" && value.station!="client" && value.station!="standalone")
            throw new InvalidDataException("Invalid workstation role.");
        if(value.mode=="drive" && (value.hours!=6 || String.IsNullOrWhiteSpace(value.offlineFolder) ||
                !Path.IsPathRooted(value.offlineFolder) || String.IsNullOrEmpty(value.protectedKey)))
            throw new InvalidDataException("Google Drive backups require a recovery password and offline folder.");
        return value;
    }
    internal static void WriteAtomic(string file, string value) {
        string tmp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllText(tmp, value, new UTF8Encoding(false));
        try {
            if (File.Exists(file)) File.Replace(tmp, file, null); else File.Move(tmp, file);
        } finally { if (File.Exists(tmp)) File.Delete(tmp); }
    }
    static string ChooseLicense() {
        using (var dialog = new OpenFileDialog { Filter="PharmaSys license (*.pharmalic)|*.pharmalic" })
            return dialog.ShowDialog() == DialogResult.OK ? dialog.FileName : null;
    }
    static Control Row(TableLayoutPanel grid, string label, Control field, Button action=null) {
        int row=grid.RowCount++;
        grid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        grid.Controls.Add(new Label {Text=label,AutoSize=true,Anchor=AnchorStyles.Left,MaximumSize=new Size(150,0)},0,row);
        field.Dock=DockStyle.Fill; grid.Controls.Add(field,1,row);
        if(action!=null) grid.Controls.Add(action,2,row);
        return field;
    }
    static readonly string[] Providers = {"OneDrive", "Google Drive", "Dropbox", "Other sync folder"};
    static string SyncRoot(string provider) {
        if(provider=="OneDrive")return Environment.GetEnvironmentVariable("OneDrive") ??
            Environment.GetEnvironmentVariable("OneDriveCommercial") ?? Environment.GetEnvironmentVariable("OneDriveConsumer");
        if(provider=="Dropbox" || provider=="Google Drive"){
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),provider);
            if(Directory.Exists(folder))return folder;
        }
        return null;
    }
    static bool ContainsFolder(string root,string child) {
        if(String.IsNullOrWhiteSpace(root))return false;
        return (Path.GetFullPath(child).TrimEnd('\\')+"\\").StartsWith(
            Path.GetFullPath(root).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase);
    }
    static string ExistingFolder(string value) {
        string folder=(value??"").Trim();
        if(!Path.IsPathRooted(folder) || !Directory.Exists(folder) ||
            (folder.Length>=2 && folder[1]==':' && (folder.Length<3 || !@"\/".Contains(folder[2]))))
            throw new InvalidDataException("Select an existing folder using its full path.");
        return Path.GetFullPath(folder);
    }
    static string OfflineFolder(string value,string sync) {
        if(String.IsNullOrWhiteSpace(value))throw new InvalidDataException("Select the required offline folder.");
        var local=ExistingFolder(value);
        var root=Path.GetPathRoot(local);
        if(root.StartsWith(@"\\") || new DriveInfo(root).DriveType==DriveType.Network)
            throw new InvalidDataException("Choose an offline folder on a local disk.");
        if(ContainsFolder(sync,local) || (!String.IsNullOrEmpty(sync) && ContainsFolder(local,sync)) ||
           Providers.Any(p=>ContainsFolder(SyncRoot(p),local)) ||
           ContainsFolder(Environment.GetEnvironmentVariable("OneDriveCommercial"),local) ||
           ContainsFolder(Environment.GetEnvironmentVariable("OneDriveConsumer"),local))
            throw new InvalidDataException("Select a separate offline folder outside the sync folder.");
        return local;
    }
    static TableLayoutPanel Page() {
        var grid=new TableLayoutPanel {Dock=DockStyle.Fill,Padding=new Padding(22,10,22,14),ColumnCount=3,AutoScroll=true};
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,165));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,99));
        return grid;
    }
    static Label Note(TableLayoutPanel grid,string value) {
        var note=new Label {Text=value,AutoSize=true,MaximumSize=new Size(650,0),
            ForeColor=Color.FromArgb(0x52,0x64,0x88),Margin=new Padding(3,6,3,14)};
        grid.Controls.Add(note,0,grid.RowCount++);
        grid.SetColumnSpan(note,3);
        return note;
    }
    static Button FolderPicker(TableLayoutPanel grid,string label,TextBox field) {
        var button=new Button {Text="Browse...",AutoSize=true};
        Row(grid,label,field,button);
        button.Click+=(s,e)=>{
            using(var dialog=new FolderBrowserDialog {Description=label,SelectedPath=field.Text}) {
                if(dialog.ShowDialog()==DialogResult.OK)field.Text=dialog.SelectedPath;
            }
        };
        return button;
    }
    static bool Edit(Policy cfg, string nearbyLicense) {
        using (var form=new Form {Text="PharmaSys Setup", StartPosition=FormStartPosition.CenterScreen,
            AutoScaleMode=AutoScaleMode.Dpi, ClientSize=new Size(790,385), MinimumSize=new Size(630,315),
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            ForeColor=Color.FromArgb(0x18,0x25,0x4B),BackColor=Color.White,Font=new Font("Segoe UI",10), ShowInTaskbar=true}) {
            var title=new Label {Dock=DockStyle.Top,Height=56,Padding=new Padding(22,16,0,0),
                ForeColor=Color.FromArgb(0x23,0x4F,0xBE),Font=new Font("Segoe UI",15,FontStyle.Bold),Text="1 of 2    Activate PharmaSys"};
            var actions=new FlowLayoutPanel {Dock=DockStyle.Bottom,Height=62,FlowDirection=FlowDirection.RightToLeft,
                Padding=new Padding(15,10,15,10),BackColor=Color.FromArgb(0xEE,0xF2,0xFB)};
            var next=new Button {Text="Next", Width=104, Height=32, FlatStyle=FlatStyle.Flat,
                BackColor=Color.FromArgb(0x26,0x58,0xD6), ForeColor=Color.White};
            next.FlatAppearance.BorderSize=0;
            next.FlatAppearance.MouseOverBackColor=title.ForeColor;
            var back=new Button {Text="Back",Width=94,Height=32,Visible=false};
            var cancel=new Button {Text="Cancel",Width=94,Height=32,DialogResult=DialogResult.Cancel};
            actions.Controls.AddRange(new Control[]{next,back,cancel});
            form.AcceptButton=next;form.CancelButton=cancel;
            var activation=Page();
            var backups=Page();backups.Visible=false;
            form.Controls.AddRange(new Control[]{activation,backups,title,actions});
            Note(activation,"Copy the device code and send it to your publisher to get a signed license for this computer.");
            var device=new TextBox {Text=Device(),ReadOnly=true,Font=new Font("Consolas",9)};
            var copy=new Button {Text="Copy",AutoSize=true};
            Row(activation,"Device code",device,copy);
            copy.Click+=(s,e)=>{try{Clipboard.SetText(device.Text);copy.Text="Copied";}catch{device.SelectAll();device.Focus();}};
            var license=new TextBox {Text=File.Exists(nearbyLicense)?nearbyLicense:""};
            var browse=new Button {Text="Browse...",AutoSize=true};
            Row(activation,"License file",license,browse);
            browse.Click+=(s,e)=>{string f=ChooseLicense();if(f!=null)license.Text=f;};
            Note(activation,cfg.license==null?"Select the .pharmalic file supplied by your publisher.":
                "This device is already activated. Leave the license field empty to keep your activation.");
            var role=new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList};
            role.Items.AddRange(new object[]{"Standalone - this PC only","Main computer - share on the local network","Connected computer - use the main database"});
            Row(activation,"Computer role",role);
            var explanation=Note(activation,"");
            role.SelectedIndexChanged+=(s,e)=>{
                next.Text=role.SelectedIndex==2?"Continue":"Next";
                explanation.Text=role.SelectedIndex==0?"Keep the database and run backups on this PC. You can change this role by running Setup again.":
                    role.SelectedIndex==1?"Keep this computer running while other computers are using it. Export a connection file from Settings after setup.":
                    "Use a connection file from the main computer on first launch. No local sales database or backup jobs will run. Existing local records stay separate.";
            };
            role.SelectedIndex=cfg.station=="host"?1:cfg.station=="client"?2:0;
            Note(backups,"Choose an offline folder for one emergency copy. Keep this folder outside your cloud storage.");
            var local=new TextBox {Text=cfg.offlineFolder ?? (cfg.mode=="local"?cfg.folder:"")};
            FolderPicker(backups,"Offline folder *",local);
            var method=new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList};
            method.Items.Add("Google Drive - direct upload");
            method.Items.Add("Offline only");
            if(cfg.mode=="cloud")method.Items.Add("Keep my existing sync folder");
            Row(backups,"Backup method",method);
            Row(backups,"Schedule",new Label {Text="Every 6 hours",AutoSize=true,Margin=new Padding(4,6,4,6)});
            var keep=new NumericUpDown {Minimum=1,Maximum=3650,Value=cfg.days};
            Row(backups,"Cloud history (days)",keep);
            var pass=new TextBox {UseSystemPasswordChar=true};
            Row(backups,"Recovery password",pass);
            var confirm=new TextBox {UseSystemPasswordChar=true};
            Row(backups,"Confirm password",confirm);
            var note=Note(backups,"");
            method.SelectedIndexChanged+=(s,e)=>{
                bool use=method.SelectedIndex!=1;
                pass.Enabled=confirm.Enabled=keep.Enabled=use;
                note.Text=use?(method.SelectedIndex==0?
                    "Before Setup finishes, connect the pharmacy Google account in your browser. Offline backups stay enabled if you skip sign-in. ":
                    "The current sync folder will be retained. ")+
                    (String.IsNullOrEmpty(cfg.protectedKey)?"Use at least 12 characters and keep the recovery password separately.":
                        "Leave both passwords blank to keep the existing recovery password."):
                    "Only the latest local copy will be kept. This local-only SQLite copy is not encrypted.";
            };
            method.SelectedIndex=cfg.mode=="cloud"?2:0;
            Action<int> resize=height=>{
                var area=Screen.FromControl(form).WorkingArea;
                form.ClientSize=new Size(form.ClientSize.Width,Math.Min(area.Height-48,height));
                form.Top=area.Top+Math.Max(0,(area.Height-form.Height)/2);
            };
            back.Click+=(s,e)=>{
                backups.Visible=false;activation.Visible=true;back.Visible=false;
                resize(385);
                title.Text="1 of 2    Activate PharmaSys";next.Text="Next";
            };
            next.Click+=(s,e)=>{
                try {
                    if(activation.Visible) {
                        var signed=license.Text.Trim().Length>0 ?
                            Json.Deserialize<SignedLicense>(File.ReadAllText(license.Text.Trim())):cfg.license;
                        Verify(signed);cfg.license=signed;
                        cfg.station=role.SelectedIndex==2?"client":role.SelectedIndex==1?"host":"standalone";
                        if(cfg.station=="client"){form.DialogResult=DialogResult.OK;return;}
                        activation.Visible=false;backups.Visible=true;back.Visible=true;
                        resize(475);
                        title.Text="2 of 2    Backups";next.Text="Continue";local.Focus();return;
                    }
                    bool use=method.SelectedIndex!=1;
                    string sync=method.SelectedIndex==2?ExistingFolder(cfg.folder):null;
                    var offline=OfflineFolder(local.Text,sync);
                    if(use && (pass.Text.Length>0 || confirm.Text.Length>0 || String.IsNullOrEmpty(cfg.protectedKey))){
                        if(pass.Text.Length<12 || pass.Text!=confirm.Text)
                            throw new InvalidDataException("Enter matching recovery passwords of at least 12 characters.");
                        cfg.protectedKey=Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(pass.Text),null,DataProtectionScope.LocalMachine));
                    }
                    if(!use)cfg.protectedKey=null;
                    cfg.mode=sync!=null?"cloud":use?"drive":"local";
                    cfg.provider=sync!=null?cfg.provider:use?"Google Drive":null;
                    cfg.offlineFolder=offline;cfg.folder=sync??offline;cfg.hours=6;cfg.days=(int)keep.Value;
                    form.DialogResult=DialogResult.OK;
                } catch(Exception ex){MessageBox.Show(form,ex.Message,"PharmaSys",MessageBoxButtons.OK,MessageBoxIcon.Warning);}
            };
            return form.ShowDialog()==DialogResult.OK;
        }
    }
    [STAThread]
    static int Main(string[] args) {
        bool interactive=args.Length>0 && args[0]=="setup";
        try {
            if(args.Length==0)return 2;
            if(args[0]=="drive-setup" && args.Length==2)return DriveSetup.Run(UInt32.Parse(args[1]));
            if(args[0]=="device") {Console.WriteLine(Device());return 0;}
            if(args[0]=="verify") {ReadPolicy(Installed);return 0;}
            if(args[0]=="schedule" && args.Length==2){ReadPolicy(Installed);BackupSchedule.Configure(args[1],false);return 0;}
            if(args[0]=="unschedule"){BackupSchedule.Configure(null,true);return 0;}
            if(args[0]=="backup" || args[0]=="backup-now")
                return StationBackup.Run(args.Length>1?args[1]:null,args[0]=="backup-now");
            if(args[0]=="restore"){StationBackup.RestoreDialog();return 0;}
            if(args[0]=="restore-file" && args.Length==3){StationBackup.Decrypt(args[1],args[2],Console.ReadLine());return 0;}
            if((!interactive && args[0]!="silent") || args.Length!=4)return 2;
            string sidecar=Path.Combine(args[1],"PharmaSys.pharmalic");
            string prior=Path.Combine(args[3],"resources","workstation.json");
            var policy=File.Exists(prior)?ReadPolicy(prior):Defaults();
            if(interactive) {
                Application.EnableVisualStyles();
                if(!Edit(policy,sidecar))return 3;
            } else if(policy.station!="client") {
                if(File.Exists(sidecar))policy.license=Json.Deserialize<SignedLicense>(File.ReadAllText(sidecar));
                Verify(policy.license);
                string selected=Environment.GetEnvironmentVariable("PHARMASYS_OFFLINE_FOLDER");
                if(String.IsNullOrWhiteSpace(selected))selected=policy.offlineFolder;
                if(String.IsNullOrWhiteSpace(selected) && policy.mode=="local")selected=policy.folder;
                policy.offlineFolder=OfflineFolder(selected,policy.mode=="cloud"?policy.folder:null);
                if(policy.mode=="local")policy.folder=policy.offlineFolder;
            }
            WriteAtomic(args[2],Json.Serialize(policy));
            if(interactive && policy.mode=="drive" && policy.station!="client")File.WriteAllText(args[2]+".drive","1");
            return 0;
        } catch(Exception ex) {
            if(interactive || args[0]=="restore")MessageBox.Show(ex.Message,"PharmaSys",MessageBoxButtons.OK,MessageBoxIcon.Error);
            Console.Error.WriteLine(ex.Message);return 4;
        }
    }
}
