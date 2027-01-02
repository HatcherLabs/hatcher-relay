using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace HatcherRelay;

internal sealed class Library(string root)
{
    internal static string Digest(string value)=>Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    internal string ReadBaseline(string name){
        try{return File.ReadAllText(Path.Combine(root,name));}
        catch(FileNotFoundException){return "";}
        catch(DirectoryNotFoundException){return "";}
    }
    internal string Get(string name){
        try{return File.ReadAllText(Path.Combine(root,name));} catch{return "";}
    }
    internal bool Save(string name,string data){
        try{
            Directory.CreateDirectory(root);
            File.WriteAllText(Path.Combine(root,name),data);
            return true;
        }catch{return false;}
    }
    internal int Offset(Selection s){
        if(s.Partial)return 0;
        var parts=Get(Digest(s.Session.File)).Split(' ');
        return parts.Length==2 && int.TryParse(parts[0],out var n) && n>0 && n<=s.Text.Length &&
            Digest(s.Text[..n])==parts[1]?n:0;
    }
    internal bool Mark(Selection s)=>s.Partial||Save(Digest(s.Session.File),s.Text.Length+" "+Digest(s.Text));
    DateTime last;
    string tag="";
    internal async Task<string> Update(){
        if(Get("updates")!="yes")return "";
        if(DateTime.UtcNow-last<TimeSpan.FromDays(1))return tag;
        last=DateTime.UtcNow;
        try{
            using var client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false}){Timeout=TimeSpan.FromSeconds(4)};
            var current=typeof(Library).Assembly.GetName().Version!;
            client.DefaultRequestHeaders.UserAgent.ParseAdd("Hatcher-Relay/"+current.ToString(3));
            using var json=JsonDocument.Parse(await client.GetStringAsync("https://api.github.com/repos/HatcherLabs/hatcher-relay/releases/latest"));
            var value=json.RootElement.GetProperty("tag_name").GetString()??"";
            if(Regex.IsMatch(value,@"^v\d+\.\d+\.\d+$")&&Version.TryParse(value[1..],out var v)&&v>current)tag=value;
        }catch{}
        return tag;
    }
    static string Wsl(bool unicode,params string[] args){
        var info=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"wsl.exe")){
            RedirectStandardOutput=true,RedirectStandardError=true,UseShellExecute=false,CreateNoWindow=true,
            StandardOutputEncoding=unicode?Encoding.Unicode:Encoding.UTF8
        };
        foreach(var arg in args)info.ArgumentList.Add(arg);
        using var p=Process.Start(info)!;
        var output=p.StandardOutput.ReadToEndAsync();
        return p.WaitForExit(6000)&&p.ExitCode==0?output.Result.Trim():"";
    }
    internal static List<Session> Linux(){
        var rows=new List<Session>();
        try{
            foreach(var d in Wsl(true,"--list","--quiet").Split('\n',StringSplitOptions.TrimEntries)){
                if(!Regex.IsMatch(d,@"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$")||d.StartsWith("docker-desktop"))continue;
                try{
                    var home=Wsl(false,"-d",d,"--exec","/usr/bin/printenv","HOME");
                    if(!Regex.IsMatch(home,@"^/(home/[\w.-]+|root)$")||home.EndsWith("/..")||home.EndsWith("/."))continue;
                    string path=@"\\wsl.localhost\"+d+home.Replace('/','\\');
                    var source=new Sessions(Path.Combine(path,".codex"),Path.Combine(path,".claude"));
                    foreach(var s in source.Scan())rows.Add(s with {Title="WSL · "+d+" · "+s.Title,Folder=null});
                } catch{}
            }
        }catch{}
        return rows;
    }
}
