using System;
using System.Text;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Reflection;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Security.Cryptography;

[assembly: AssemblyTitle("Codex Live")]
[assembly: AssemblyDescription("Codex Live for Windows • iPhone 任务工作台")]
[assembly: AssemblyProduct("Codex Live")]
[assembly: AssemblyVersion("3.0.0.0")]
[assembly: AssemblyFileVersion("3.0.0.0")]

internal static class Launcher {
    internal const string Version="3.0.0";
    internal const string Repo="https://github.com/doanquang92114416-maker/codex-live";
    internal static string BaseUrl;
    internal static readonly string Home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexLive");
    internal static bool Quiet;

    [STAThread]
    private static int Main(string[] args) {
        bool test=Array.IndexOf(args,"--self-test")>=0;
        Quiet=test||Array.IndexOf(args,"--no-browser")>=0;
        try {
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            int port=47831;
            string configured=Environment.GetEnvironmentVariable("CODEX_LIVE_PORT");
            if(!String.IsNullOrEmpty(configured)&&(!Int32.TryParse(configured,out port)||port<1||port>=65535))
                throw new ApplicationException("端口设置不正确。请检查 CODEX_LIVE_PORT。");
            BaseUrl="http://127.0.0.1:"+port;
            if(test){
                var child=RunNode(Extract(),"runtime-check.js");
                if(!child.WaitForExit(35000))return 20;
                Console.WriteLine("Portable runtime test: "+child.ExitCode);
                return child.ExitCode;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool first;
            using(var mutex=new Mutex(true,"Local\\CodexLive-Tray-"+port,out first)){
                if(!first||Health()!=null){
                    if(!Quiet)Open(BaseUrl+"/#connect");
                    return 0;
                }
                using(var tray=new Tray()){Application.Run(tray);}
                GC.KeepAlive(mutex);
            }
            return 0;
        }catch(Exception e){
            if(Quiet) Console.Error.WriteLine(e.Message);
            else MessageBox.Show(e.Message,"Codex Live · 启动未完成",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
    internal static void Open(string address){
        Process.Start(new ProcessStartInfo(address){UseShellExecute=true});
    }
    internal static string Extract(){
        var assembly=Assembly.GetExecutingAssembly();
        using(var data=assembly.GetManifestResourceStream("CodexLive.Payload")){
            if(data==null)throw new InvalidDataException("内置运行包缺失，请重新下载程序。");
            string hash;
            using(var sha=SHA256.Create())hash=BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").Substring(0,16);
            var root=Path.Combine(Home,"versions");
            Directory.CreateDirectory(root);
            string target=Path.Combine(root,Version+"-"+hash);
            if(File.Exists(Path.Combine(target,".ready"))&&File.Exists(Path.Combine(target,"node.exe"))&&
               File.Exists(Path.Combine(target,"server.js")))return target;
            if(Directory.Exists(target))target+="-"+Guid.NewGuid().ToString("N").Substring(0,6);
            string folder=Path.Combine(root,"new-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            data.Position=0;
            using(var zip=new ZipArchive(data,ZipArchiveMode.Read)){
                foreach(ZipArchiveEntry entry in zip.Entries){
                    string path=Path.GetFullPath(Path.Combine(folder,entry.FullName));
                    if(!path.StartsWith(folder+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
                    if(String.IsNullOrEmpty(entry.Name))continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    entry.ExtractToFile(path);
                }
            }
            File.WriteAllText(Path.Combine(folder,".ready"),hash);
            Directory.Move(folder,target);
            return target;
        }
    }
    internal static Process RunNode(string folder,string script){
        var info=new ProcessStartInfo(Path.Combine(folder,"node.exe"),script){
            WorkingDirectory=folder,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
            RedirectStandardOutput=true,RedirectStandardError=true,
            StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        if(script=="server.js"&&String.IsNullOrEmpty(info.EnvironmentVariables["CODEX_LIVE_WORKSPACE"])){
            string place=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),"Codex Live");
            Directory.CreateDirectory(place);
            info.EnvironmentVariables["CODEX_LIVE_WORKSPACE"]=place;
        }
        info.EnvironmentVariables["NODE_PATH"]="";
        var child=new Process(){StartInfo=info};
        child.OutputDataReceived+=(s,e)=>{if(e.Data!=null&&Quiet)Console.WriteLine(e.Data);};
        child.ErrorDataReceived+=(s,e)=>{if(e.Data!=null&&Quiet)Console.Error.WriteLine(e.Data);};
        child.Start();child.BeginOutputReadLine();child.BeginErrorReadLine();
        return child;
    }
    internal static string ReadText(string address,bool post=false){
        var request=(HttpWebRequest)WebRequest.Create(address);
        request.UserAgent="CodexLive/"+Version;
        request.Timeout=request.ReadWriteTimeout=address.StartsWith(BaseUrl+"/")?1600:15000;
        if(address.StartsWith(BaseUrl+"/"))request.Proxy=null;
        request.KeepAlive=false;
        if(post){
            request.Method="POST";request.ContentType="application/json";
            request.Headers["Origin"]=BaseUrl;
            byte[] body=Encoding.UTF8.GetBytes("{}");
            request.ContentLength=body.Length;
            using(var stream=request.GetRequestStream())stream.Write(body,0,body.Length);
        }
        using(var res=request.GetResponse())
        using(var reader=new StreamReader(res.GetResponseStream(),Encoding.UTF8))return reader.ReadToEnd();
    }
    internal static Dictionary<string,object> Health(){
        try{
            var result=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(ReadText(BaseUrl+"/api/health"));
            if((string)result["name"]=="Codex Live"&&result.ContainsKey("pid"))return result;
        }catch{}
        return null;
    }
}

internal sealed class Tray:ApplicationContext{
    private readonly NotifyIcon icon;
    private readonly ContextMenuStrip menu;
    private Process service;
    private bool running,stopping;
    private readonly System.Windows.Forms.Timer tick;
    private readonly Stopwatch elapsed=Stopwatch.StartNew();
    public Tray(){
        menu=new ContextMenuStrip();
        menu.Items.Add("Codex Live   "+Launcher.Version).Enabled=false;
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("打开工作台",null,(s,e)=>Show(""));
        menu.Items.Add("连接手机",null,(s,e)=>Show("#connect"));
        menu.Items.Add("检查更新",null,CheckUpdates);
        menu.Items.Add("项目主页",null,(s,e)=>Launcher.Open(Launcher.Repo));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出 Codex Live",null,(s,e)=>Quit());
        icon=new NotifyIcon{Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),Text="Codex Live · 正在启动",ContextMenuStrip=menu,Visible=true};
        icon.DoubleClick+=(s,e)=>Show("#connect");
        tick=new System.Windows.Forms.Timer{Interval=450};
        tick.Tick+=Poll;
        Application.Idle+=Start;
    }
    private async void Start(object sender,EventArgs e){
        Application.Idle-=Start;
        try{
            var folder=await Task.Run<string>(()=>Launcher.Extract());
            if(stopping)return;
            service=Launcher.RunNode(folder,"server.js");
            tick.Start();
        }catch(Exception ex){Failed(ex.Message);}
    }
    private void Show(string hash){
        if(running)Launcher.Open(Launcher.BaseUrl+"/"+hash);
        else icon.ShowBalloonTip(2000,"Codex Live","正在连接本机 Codex，请稍候。",ToolTipIcon.Info);
    }
    private void Poll(object sender,EventArgs e){
        if(service==null)return;
        if(service.HasExited){
            if(!running&&Launcher.Health()!=null){if(!Launcher.Quiet)Launcher.Open(Launcher.BaseUrl+"/#connect");ExitThread();return;}
            if(!stopping&&(!running||service.ExitCode!=0)){
                Failed("未能连接本机 Codex。\n\n请打开 Windows 版 Codex 并登录，再启动工作台。如果已启动旧版，请先退出旧版服务。");
            }else ExitThread();
            return;
        }
        if(running)return;
        var status=Launcher.Health();
        if(status!=null&&Convert.ToInt32(status["pid"])==service.Id){
            running=true;icon.Text="Codex Live "+Launcher.Version+" · 正在运行";tick.Interval=1500;
            if(!Launcher.Quiet)Launcher.Open(Launcher.BaseUrl+"/#connect");
        }else if(elapsed.Elapsed.TotalSeconds>25){
            icon.Text="Codex Live · 正在等待电脑端响应";
            tick.Interval=2000;
        }
    }
    private void Quit(){
        if(service!=null&&!service.HasExited){
            var status=Launcher.Health();
            if(status==null||Convert.ToInt32(status["pid"])!=service.Id){
                icon.ShowBalloonTip(2200,"Codex Live","仍在连接本机服务，请稍后再试。",ToolTipIcon.Info);
                return;
            }
            if(Convert.ToBoolean(status["busy"])){
                MessageBox.Show("仍有图片正在上传或手机任务正在运行。请等待任务结束后再退出。","Codex Live");return;
            }
            try{Launcher.ReadText(Launcher.BaseUrl+"/api/stop",true);}
            catch{icon.ShowBalloonTip(2200,"Codex Live","未能确认服务空闲，工作台已保持运行。",ToolTipIcon.Info);return;}
            stopping=true;icon.Text="Codex Live · 正在退出";return;
        }
        stopping=true;ExitThread();
    }
    private async void CheckUpdates(object sender,EventArgs e){
        var button=(ToolStripItem)sender;button.Enabled=false;
        try{
            string raw=await Task.Run<string>(()=>Launcher.ReadText("https://api.github.com/repos/doanquang92114416-maker/codex-live/releases/latest"));
            var release=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(raw);
            Version next;
            if(!Version.TryParse(((string)release["tag_name"]).TrimStart('v'),out next))throw new InvalidDataException();
            if(next<=new Version(Launcher.Version)){MessageBox.Show("当前已是最新版本 "+Launcher.Version+"。","Codex Live");return;}
            if(MessageBox.Show("发现新版本 "+next+"，是否打开下载页？\n请先结束手机任务并退出旧版，再运行新版本。","Codex Live",MessageBoxButtons.YesNo)==DialogResult.Yes)
                Launcher.Open(Launcher.Repo+"/releases/latest");
        }catch{MessageBox.Show("暂时无法连接 GitHub，请稍后再试。","Codex Live");}
        finally{if(!stopping)button.Enabled=true;}
    }
    private void Failed(string message){
        if(Launcher.Quiet)Console.Error.WriteLine(message);
        else MessageBox.Show(message,"Codex Live · 启动未完成",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        ExitThread();
    }
    protected override void ExitThreadCore(){
        stopping=true;tick.Stop();tick.Dispose();icon.Visible=false;icon.Dispose();menu.Dispose();
        if(service!=null)service.Dispose();
        base.ExitThreadCore();
    }
}
