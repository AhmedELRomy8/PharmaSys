interface Window {
  pharmasys?: {
    apiBaseUrl: string;
    isDesktop: boolean;
    printers: () => Promise<{name:string;displayName:string}[]>;
    backupStatus: (token:string|null)=>Promise<BackupScheduleStatus|null>;
    recover: (token:string|null)=>Promise<void>;
    print: (options:{deviceName:string;width:number;height:number;automatic?:boolean})=>Promise<void>;
  };
}
interface BackupScheduleStatus {
  mode: "local" | "cloud"; folder:string; hours:number; days:number;
  scheduled:boolean; location:string; error:string;
}
