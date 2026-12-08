using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;

internal static class BackupSchedule {
    internal static void Configure(string dataDir, bool remove) {
        dynamic service=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service",true));
        service.Connect();
        dynamic root=service.GetFolder(@"\");
        string executable=Assembly.GetExecutingAssembly().Location;
        if(remove){
            var names=new List<string>();
            foreach(dynamic entry in root.GetTasks(0)){
                if(((string)entry.Name).StartsWith("PharmaSys-Backup-",StringComparison.Ordinal) &&
                    entry.Definition.Actions.Count==1 && entry.Definition.Actions.Item(1).Type==0 &&
                    String.Equals((string)entry.Definition.Actions.Item(1).Path,executable,StringComparison.OrdinalIgnoreCase))
                    names.Add((string)entry.Name);
            }
            foreach(string old in names)root.DeleteTask(old,0);
            return;
        }
        string data=Path.GetFullPath(dataDir);
        string account=WindowsIdentity.GetCurrent().Name;
        string identity=account.ToUpperInvariant()+"|"+data.ToUpperInvariant()+"|"+executable.ToUpperInvariant();
        string name;
        using(var sha=SHA256.Create())name="PharmaSys-Backup-"+BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(identity))).Replace("-","").Substring(0,20);
        try {
            dynamic found = root.GetTask(name);
            if (found.Enabled && found.Definition.Actions.Item(1).Path == executable) return;
        } catch (FileNotFoundException) {
            // Task Scheduler maps ERROR_FILE_NOT_FOUND to this exception on .NET Framework.
        } catch (System.Runtime.InteropServices.COMException ex) {
            if (ex.ErrorCode != unchecked((int)0x80070002)) throw;
        }
        dynamic task=service.NewTask(0);
        task.RegistrationInfo.Description="Check the local PharmaSys SQLite backup schedule while the user is signed in.";
        task.Settings.StartWhenAvailable=true;task.Settings.DisallowStartIfOnBatteries=false;task.Settings.StopIfGoingOnBatteries=false;
        task.Settings.MultipleInstances=2;task.Settings.ExecutionTimeLimit="PT3H";
        dynamic trigger=task.Triggers.Create(1);
        trigger.StartBoundary=DateTime.Now.AddHours(1).ToString("yyyy-MM-dd'T'HH:mm:ss");
        trigger.Repetition.Interval="PT1H";
        dynamic action=task.Actions.Create(0);action.Path=executable;action.Arguments="backup \""+data+"\"";
        task.Principal.UserId=account;task.Principal.LogonType=3;
        root.RegisterTaskDefinition(name,task,6,account,null,3,null);
    }
}
