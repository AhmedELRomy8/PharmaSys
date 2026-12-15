interface Window {
  pharmasys?: {
    apiBaseUrl: string;
    isDesktop: boolean;
    station?: "standalone" | "host" | "client";
    stationAction: (token:string|null, action:StationAction, address?:string) => Promise<string>;
    printers: () => Promise<{name:string;displayName:string}[]>;
    backupStatus: (token:string|null)=>Promise<BackupScheduleStatus|null>;
    recover: (token:string|null)=>Promise<void>;
    print: (options:{deviceName:string;width:number;height:number;automatic?:boolean;kind:"receipt"|"label"|"report"})=>Promise<void>;
  };
}
type StationAction = "connect" | "import" | "renew" | "disconnect" | "now" | "share" | "stop" | "console";
interface BackupScheduleStatus {
  station: "standalone" | "host" | "client";
  addresses: string[]; activeAddress: string; networkError: boolean;
  bundledDrive?: boolean; driveConnected: boolean; driveUploaded:string; driveCode:number; lastOffline:string;
  mode: "local" | "cloud" | "drive"; folder:string; hours:number; days:number;
  provider:string; offlineFolder:string; offlineLocation:string;
  scheduled:boolean; location:string; error:string;
}
