interface Window {
  pharmasys?: {
    apiBaseUrl: string;
    isDesktop: boolean;
    printers: () => Promise<{name:string;displayName:string}[]>;
    print: (options:{deviceName:string;width:number;height:number})=>Promise<void>;
  };
}
