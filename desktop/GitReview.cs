using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;

namespace HatcherRelay;

internal sealed record PathCounts(int files,int tests,int config,string[]? paths=null);
internal sealed record GitReport(string sha,string head,PathCounts committed,PathCounts local,bool unavailable=false)
{
    public bool reviewRequired=>committed.tests+local.tests+committed.config+local.config>0;
    internal bool Pause=>unavailable||committed.files+local.files>0;
    internal static readonly GitReport Unknown=new("","",new(0,0,0),new(0,0,0),true);
}

internal sealed class GitReview(Library storage)
{
    static readonly Regex TestPath=new(@"(^|/)(__tests__|tests?|specs?|e2e)(/|$)|(^|/)test_|(^|[/._-])(test|spec)s?\.[^/]+$|(?-i:Tests?|Specs?)\.(java|kt|cs)$", RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    static readonly Regex ConfigPath=new(@"(^|/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|pyproject\.toml|pytest\.ini|tox\.ini|Cargo\.toml|go\.mod|Makefile|\.hatcher-ci\.yml|tsconfig[^/]*\.json|[^/]+\.config\.[^/]+)$|(^|/)\.github/workflows/", RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    static PathCounts Count(params string[] output){
        var files=output.SelectMany(s=>s.Split('\0',StringSplitOptions.RemoveEmptyEntries)).ToHashSet(StringComparer.Ordinal);
        return new(files.Count,files.Count(p=>TestPath.IsMatch(p)),files.Count(p=>!TestPath.IsMatch(p)&&ConfigPath.IsMatch(p)),files.Take(100).ToArray());
    }

    static async Task<GitReport> Compare(string folder,string sha){
        if(sha!=""&&!Regex.IsMatch(sha,@"\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z"))throw new IOException();
        var git=(Environment.GetEnvironmentVariable("PATH")??"").Split(';')
            .Select(s=>Sessions.LocalPath(s.Trim('"'))).Where(s=>s!=null)
            .Select(s=>Path.Combine(s!,"git.exe")).First(File.Exists);
        using var limit=new CancellationTokenSource(TimeSpan.FromSeconds(10));
        async Task<string> Run(params string[] args){
            var info=new ProcessStartInfo(git){WorkingDirectory=folder,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardOutput=true,RedirectStandardInput=true,RedirectStandardError=true};
            info.Environment["GIT_NO_LAZY_FETCH"]="1";
            info.Environment["GIT_ALLOW_PROTOCOL"]="";
            info.Environment["GIT_TERMINAL_PROMPT"]="0";
            foreach(var a in new[]{"--no-optional-locks","--no-replace-objects","-c","core.fsmonitor=false"}.Concat(args))
                info.ArgumentList.Add(a);
            using var child=Process.Start(info)??throw new IOException();
            try{
                child.StandardInput.Close();
                var errors=child.StandardError.BaseStream.CopyToAsync(Stream.Null,limit.Token);
                using var buffer=new MemoryStream();
                byte[] chunk=new byte[16384];
                int n;
                while((n=await child.StandardOutput.BaseStream.ReadAsync(chunk,limit.Token))!=0){
                    if(buffer.Length+n>8*1024*1024)throw new IOException();
                    buffer.Write(chunk,0,n);
                }
                await child.WaitForExitAsync(limit.Token);
                await errors;
                if(child.ExitCode!=0)throw new IOException();
                return new UTF8Encoding(false,true).GetString(buffer.ToArray());
            }finally{if(!child.HasExited)child.Kill(true);}
        }
        var head=(await Run("rev-parse","--verify","HEAD")).Trim();
        if(!Regex.IsMatch(head,@"\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z"))throw new IOException();
        if(sha=="")sha=head;
        if(sha.Length!=head.Length||(await Run("cat-file","-t",sha)).Trim()!="commit")throw new IOException();
        string[] diff=["diff","--name-only","-z","--no-renames","--no-ext-diff","--no-textconv","--ignore-submodules=none"];
        var committed=Count(await Run([..diff,sha,head,"--"]));
        var local=Count(await Run([..diff,"--cached",head,"--"]),await Run([..diff,"--"]),
            await Run("ls-files","--others","--exclude-standard","--full-name","-z","--",":/"));
        if((await Run("rev-parse","--verify","HEAD")).Trim()!=head)throw new IOException();
        return new(sha,head,committed,local);
    }

    internal async Task<GitReport?> Read(string? folder,string action="check",string value=""){
        if(string.IsNullOrEmpty(folder))return null;
        string name="git-"+Library.Digest(folder);
        if(action=="forget"){
            if(!storage.Save(name,""))throw new InvalidOperationException("Could not clear this baseline.");
            return null;
        }
        try{
            string sha=action=="pin"?value:storage.ReadBaseline(name);
            if(action!="pin"&&sha=="")return null;
            var report=await Compare(folder,sha);
            if(action=="pin"&&!storage.Save(name,report.sha))throw new IOException();
            return report;
        }catch{
            if(action=="pin")throw new InvalidOperationException("Cannot pin the commit. Check Git, the project folder and the full commit ID.");
            return GitReport.Unknown;
        }
    }
}
