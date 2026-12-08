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
    public string mode { get; set; }
    public string folder { get; set; }
    public int hours { get; set; }
    public int days { get; set; }
    public string protectedKey { get; set; }
}

internal static class StationSetup {
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    internal static readonly string Installed = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "workstation.json");
    internal static Policy Defaults() { return new Policy { mode="local", folder="", hours=24, days=30 }; }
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
                !(value.mode == "local" || value.mode == "cloud"))
            throw new InvalidDataException("Invalid backup configuration.");
        if (!String.IsNullOrEmpty(value.folder) && !Path.IsPathRooted(value.folder))
            throw new InvalidDataException("Choose an absolute backup directory.");
        if (value.mode == "cloud" && (String.IsNullOrWhiteSpace(value.folder) || String.IsNullOrEmpty(value.protectedKey)))
            throw new InvalidDataException("Cloud backups require a sync directory and recovery password.");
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
    static bool Edit(Policy cfg, string nearbyLicense) {
        using (var form=new Form {Text="PharmaSys | تفعيل الجهاز والنسخ الاحتياطي", StartPosition=FormStartPosition.CenterScreen,
            AutoScaleMode=AutoScaleMode.Dpi, ClientSize=new Size(715,425),MinimumSize=new Size(690,460),
            Font=new Font("Segoe UI",10),ShowInTaskbar=true}) {
            var grid=new TableLayoutPanel {Dock=DockStyle.Fill,Padding=new Padding(15),ColumnCount=3,AutoScroll=true};
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,154));grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));grid.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,94));
            form.Controls.Add(grid);
            var help=new Label {Text="ابعت كود الجهاز لصاحب البرنامج وخُد منه ملف التفعيل.\\nSend this device code to the publisher and select the signed license.".Replace("\\n","\n"),AutoSize=true};
            grid.Controls.Add(help,0,grid.RowCount++);grid.SetColumnSpan(help,3);
            var copy=new Button {Text="Copy / نسخ",AutoSize=true};
            var device=new TextBox {Text=Device(),ReadOnly=true};
            Row(grid,"Device / الجهاز",device,copy);copy.Click+=(s,e)=>Clipboard.SetText(device.Text);
            var license=new TextBox {Text=File.Exists(nearbyLicense)?nearbyLicense:""};
            var browse=new Button {Text="Browse…",AutoSize=true};
            Row(grid,"License / التفعيل",license,browse);
            browse.Click+=(s,e)=>{string f=ChooseLicense();if(f!=null)license.Text=f;};
            if(cfg.license!=null)license.AccessibleDescription="Leave blank to reuse the existing activation.";
            var mode=new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList};
            mode.Items.AddRange(new object[]{"Local / على الجهاز","Cloud sync folder / مجلد سحابي"});
            Row(grid,"Backups / النسخ",mode);
            var folder=new TextBox {Text=cfg.folder};
            var pick=new Button {Text="Browse…",AutoSize=true};
            Row(grid,"Folder / المجلد",folder,pick);
            pick.Click+=(s,e)=>{using(var dialog=new FolderBrowserDialog()) if(dialog.ShowDialog()==DialogResult.OK)folder.Text=dialog.SelectedPath;};
            var interval=new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList};
            interval.Items.AddRange(new object[]{1,6,24,168});interval.SelectedItem=cfg.hours;
            Row(grid,"Every (hours) / كل كام ساعة",interval);
            var keep=new NumericUpDown {Minimum=1,Maximum=3650,Value=cfg.days};Row(grid,"Keep (days) / الاحتفاظ بالأيام",keep);
            var pass=new TextBox {UseSystemPasswordChar=true};
            Row(grid,"Recovery password / كلمة استرجاع",pass);
            var confirm=new TextBox {UseSystemPasswordChar=true};
            Row(grid,"Confirm / تأكيد",confirm);
            var note=new Label {AutoSize=true,MaximumSize=new Size(660,0)};
            grid.Controls.Add(note,0,grid.RowCount++);grid.SetColumnSpan(note,3);
            mode.SelectedIndexChanged+=(s,e)=>{
                bool cloud=mode.SelectedIndex==1;
                pass.Enabled=confirm.Enabled=cloud;
                if(cloud && String.IsNullOrWhiteSpace(folder.Text))folder.Text=Environment.GetEnvironmentVariable("OneDrive")??"";
                note.Text=cloud?"اختر مجلدًا متزامنًا مثل OneDrive. احفظ كلمة الاسترجاع خارج الجهاز. Choose a synced folder and keep the recovery password separately.":
                    "اترك المجلد فارغًا للحفظ في مستندات المستخدم. Leave the folder blank to use Documents.";
            };
            mode.SelectedIndex=cfg.mode=="cloud"?1:0;
            var buttons=new FlowLayoutPanel {AutoSize=true,Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft};
            var ok=new Button {Text="Continue / متابعة",AutoSize=true};
            var cancel=new Button {Text="Cancel / إلغاء",AutoSize=true,DialogResult=DialogResult.Cancel};
            buttons.Controls.Add(ok);buttons.Controls.Add(cancel);grid.Controls.Add(buttons,0,grid.RowCount++);grid.SetColumnSpan(buttons,3);
            form.CancelButton=cancel;
            ok.Click+=(s,e)=>{
                try {
                    if(license.Text.Trim().Length>0)cfg.license=Json.Deserialize<SignedLicense>(File.ReadAllText(license.Text.Trim()));
                    Verify(cfg.license);
                    string path=folder.Text.Trim();
                    if(path.Length>0 && !Path.IsPathRooted(path))throw new InvalidDataException("Choose an absolute backup directory.");
                    if(mode.SelectedIndex==1){
                        if(!Directory.Exists(path))throw new InvalidDataException("Choose an existing synced folder.");
                        if(pass.Text.Length>0 || String.IsNullOrEmpty(cfg.protectedKey)){
                            if(pass.Text.Length<12 || pass.Text!=confirm.Text)throw new InvalidDataException("Enter matching recovery passwords of at least 12 characters.");
                            cfg.protectedKey=Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(pass.Text),null,DataProtectionScope.LocalMachine));
                        }
                    }
                    cfg.mode=mode.SelectedIndex==1?"cloud":"local"; cfg.folder=path;cfg.hours=(int)interval.SelectedItem;cfg.days=(int)keep.Value;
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
            if(args[0]=="device") {Console.WriteLine(Device());return 0;}
            if(args[0]=="verify") {ReadPolicy(Installed);return 0;}
            if(args[0]=="schedule" && args.Length==2){ReadPolicy(Installed);BackupSchedule.Configure(args[1],false);return 0;}
            if(args[0]=="unschedule"){BackupSchedule.Configure(null,true);return 0;}
            if(args[0]=="backup") return StationBackup.Run(args.Length>1?args[1]:null);
            if(args[0]=="restore"){StationBackup.RestoreDialog();return 0;}
            if(args[0]=="restore-file" && args.Length==3){StationBackup.Decrypt(args[1],args[2],Console.ReadLine());return 0;}
            if((!interactive && args[0]!="silent") || args.Length!=4)return 2;
            string sidecar=Path.Combine(args[1],"PharmaSys.pharmalic");
            string prior=Path.Combine(args[3],"resources","workstation.json");
            var policy=File.Exists(prior)?ReadPolicy(prior):Defaults();
            if(interactive) {
                Application.EnableVisualStyles();
                if(!Edit(policy,sidecar))return 3;
            } else {
                if(File.Exists(sidecar))policy.license=Json.Deserialize<SignedLicense>(File.ReadAllText(sidecar));
                Verify(policy.license);
            }
            WriteAtomic(args[2],Json.Serialize(policy));return 0;
        } catch(Exception ex) {
            if(interactive || args[0]=="restore")MessageBox.Show(ex.Message,"PharmaSys",MessageBoxButtons.OK,MessageBoxIcon.Error);
            Console.Error.WriteLine(ex.Message);return 4;
        }
    }
}
