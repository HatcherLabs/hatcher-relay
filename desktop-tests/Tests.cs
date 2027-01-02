using HatcherRelay;
using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.WinForms;

internal static class RelayTests
{
    static void Check(bool ok,string key)
    {
        if(!ok) throw new Exception(key);
        Console.WriteLine("OK "+key);
    }

    [STAThread]
    static int Main(string[] args)
    {
        if(args.Length==1 && args[0]=="--inventory") {
            var rows=Sessions.Local().Scan();
            foreach(var group in rows.GroupBy(r=>r.Agent)) {
                Console.WriteLine($"{group.Key} sessions={group.Count()} withFolder={group.Count(x=>x.Folder!=null)} large={group.Count(x=>x.Size>16777216)} client={Sessions.Client(group.Key)!=null}");
            }
            return 0;
        }
        // All destination executables are isolated copies of this apphost.
        if (Environment.GetEnvironmentVariable("RELAY_TEST_OUT") is string file && args.Length>0) {
            File.WriteAllText(file,JsonSerializer.Serialize(new{cwd=Environment.CurrentDirectory,prompt=args.Last(),flags=args.SkipLast(1).ToArray(),agent=Path.GetFileNameWithoutExtension(Environment.ProcessPath)}));
            return 0;
        }
        string temp=Directory.CreateTempSubdirectory("relay-test-").FullName;
        try {
            var dir=Directory.CreateDirectory(Path.Combine(temp,"project with spaces")).FullName;
            Check(ModelFixture.Verify(),"local model summary and rejection of remote metadata");
            string codex=Directory.CreateDirectory(Path.Combine(temp,"sessions","2026","12","01")).FullName;
            string claude=Directory.CreateDirectory(Path.Combine(temp,"projects","project")).FullName;
            string agents=Directory.CreateDirectory(Path.Combine(claude,"id","subagents")).FullName;
            var user="Finish export & check \"columns\" | fără duplicare";
            var meta=JsonSerializer.Serialize(new{type="session_meta",payload=new{id="demo",cwd=dir}});
            var text=JsonSerializer.Serialize(new{type="event_msg",payload=new{type="user_message",message=user}});
            var source=Path.Combine(codex,"first.jsonl");
            File.WriteAllText(source,meta+"\n"+text+"\n"+new string('x',18*1024*1024)+"\n"+text+"\n");
            File.WriteAllText(Path.Combine(temp,"session_index.jsonl"),"{\"id\":\"demo\",\"thread_name\":\"Demo project\"}\n");
            File.WriteAllText(Path.Combine(claude,"second.jsonl"),JsonSerializer.Serialize(new{type="user",cwd=dir,message=new{role="user",content=user}}));
            File.WriteAllText(Path.Combine(agents,"side.jsonl"),"{}");
            File.WriteAllText(Path.Combine(codex,"nested.jsonl"),JsonSerializer.Serialize(new{type="session_meta",payload=new{source=new{subagent="test"},cwd=dir}}));
            var index=new Sessions(temp,temp);
            var items=index.Scan();
            Check(items.Count==2,"both agents, no subagents");
            var cursor=Directory.CreateDirectory(Path.Combine(temp,".cursor","projects","project","agent-transcripts")).FullName;
            var gemini=Directory.CreateDirectory(Path.Combine(temp,".gemini","tmp","project","chats")).FullName;
            File.WriteAllText(Path.Combine(cursor,"fixture.jsonl"),"{\"role\":\"user\",\"message\":{\"content\":\"Cursor text\"}}");
            File.WriteAllText(Path.Combine(gemini,"session-one.json"),"{\"messages\":[{\"type\":\"gemini\",\"content\":\"Gemini text\"}]}");
            File.WriteAllText(Path.Combine(gemini,"session-two.jsonl"),"{\"type\":\"user\",\"content\":\"question\"}");
            var more=new Sessions(temp,temp,temp).Scan();
            Check(more.Count==5 && more.Where(x=>x.Agent=="cursor"||x.Agent=="gemini").All(x=>Sessions.Read(x).Text.Length>0),"Cursor and Gemini profile discovery");
            var notes=new ProjectNotes(Path.Combine(temp,"notes"));
            notes.Save(dir,"Private project note");
            Check(notes.Read(dir)=="Private project note" && notes.Read(temp)=="","memory isolated by project");
            notes.Save(dir,"");
            Check(notes.Read(dir)=="","forget project notes");
            var log=Sessions.Read(items.Single(x=>x.Agent=="codex"));
            Check(log.Partial && log.Text.Split('\n',StringSplitOptions.RemoveEmptyEntries).Length==2,"bounded head and tail");
            Check(log.Session.Title=="Demo project"&&log.Session.Folder==dir,"index title and project");
            Check(Sessions.LocalPath(@"\\example\remote")==null && Sessions.LocalPath("relative")==null,"reject remote and relative projects");
            var binary=Environment.ProcessPath!;
            var launch=Sessions.LaunchInfo(binary,dir,user);
            Check(!launch.UseShellExecute && launch.ArgumentList.Single()==user && launch.WorkingDirectory==dir,"one literal argument without shell");
            foreach(string invalid in new[]{"","  --help",new string('a',16001)}) {
                try {Sessions.LaunchInfo(binary,dir,invalid); throw new Exception("accepted invalid input");}
                catch(InvalidOperationException) {}
            }
            var gitFixture=new GitReview(new Library(Path.Combine(temp,"git-only")));
            var targets=new[]{"codex","claude","cursor","gemini","opencode"};
            string ClientName(string target)=>target=="cursor"?"cursor-agent":target;
            foreach (var target in targets)
                File.Copy(binary,Path.Combine(AppContext.BaseDirectory,ClientName(target)+".exe"),true);
            var gitDir=(Environment.GetEnvironmentVariable("PATH")??"").Split(';')
                .Select(s=>s.Trim('"')).First(s=>Path.IsPathFullyQualified(s)&&File.Exists(Path.Combine(s,"git.exe")));
            Environment.SetEnvironmentVariable("PATH",AppContext.BaseDirectory+";"+gitDir);
            void Git(params string[] args){
                var start=new ProcessStartInfo(Path.Combine(gitDir,"git.exe")){WorkingDirectory=dir,UseShellExecute=false,CreateNoWindow=true};
                foreach(var a in new[]{"-c","user.name=Test","-c","user.email=test@example.org","-c","commit.gpgSign=false",
                    "-c","core.hooksPath="+Path.Combine(temp,"empty")}.Concat(args))start.ArgumentList.Add(a);
                using var process=Process.Start(start)!;
                if(!process.WaitForExit(10000)||process.ExitCode!=0)throw new Exception("Git fixture failed");
            }
            Git("init","-q","-b","main");
            var testPath=Path.Combine(dir,"math.test.js");
            File.WriteAllText(testPath,"strict");
            Git("add",".");Git("commit","-qm","fixture");
            foreach(var name in new[]{"Latest.java","WidgetTests.cs","test.py","test.mjs"})File.WriteAllText(Path.Combine(dir,name),"test");
            var sample=gitFixture.Read(dir,"pin").GetAwaiter().GetResult();
            Check(sample?.local.tests==3&&sample.local.files==4,"Git filename boundaries");
            foreach(var name in new[]{"Latest.java","WidgetTests.cs","test.py","test.mjs"})File.Delete(Path.Combine(dir,name));
            Environment.SetEnvironmentVariable("CODEX_HOME",temp);
            Environment.SetEnvironmentVariable("CLAUDE_CONFIG_DIR",temp);
            Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER",Path.Combine(temp,"wv"));
            var result=Path.Combine(temp,"sent.json");
            Environment.SetEnvironmentVariable("RELAY_TEST_OUT",result);
            foreach (var target in targets)
                Check(Sessions.Client(target)==Path.Combine(AppContext.BaseDirectory,ClientName(target)+".exe"),"isolated "+target+" fixture");
            ApplicationConfiguration.Initialize();
            var storage=new Library(Path.Combine(temp,"storage"));
            log=Sessions.Read(items.Single(x=>x.Agent=="claude"));
            Check(storage.Mark(log)&&storage.Offset(log with {Text=log.Text+"more"})==log.Text.Length,"append checkpoint");
            Check(storage.Offset(log with {Text="changed"})==0&&storage.Offset(log with {Partial=true})==0,"ignore stale checkpoint");
            using var form=new RelayWindow(notes,index,storage);
            var view=(WebView2)form.Controls[0];
            form.ShowInTaskbar=false;
            form.Opacity=0;
            int exit=1;
            form.Shown+=async (_,_)=>{
                try {
                    async Task WaitFor(string expression) {
                        for(var i=0;i<70;i++){
                            if(view.CoreWebView2!=null && await view.CoreWebView2.ExecuteScriptAsync("Boolean("+expression+")")=="true") return;
                            await Task.Delay(100);
                        }
                        if(view.CoreWebView2!=null)
                            Console.WriteLine(await view.CoreWebView2.ExecuteScriptAsync("JSON.stringify([location.href.slice(0,30), document.body?.innerText.slice(0,350),window.chrome?.webview!=null,document.documentElement.dataset.desktop])"));
                        throw new Exception("Timeout at "+expression);
                    }
                    await WaitFor("document.querySelectorAll('.historyRow').length===2");
                    Check(true,"WebView2 native message bridge and discovery");
                    foreach(var target in targets){
                        var agent=target=="codex"?"claude":"codex";
                        await view.CoreWebView2.ExecuteScriptAsync($"document.getElementById('{agent}').click();document.querySelector('.historyRow').click()");
                        await WaitFor("document.querySelector('#launch:not([hidden]):enabled')");
                        await view.CoreWebView2.ExecuteScriptAsync($"document.querySelector('#to select').value='{target}';document.querySelector('#to select').dispatchEvent(new Event('change'))");
                        if(target=="codex"){
                            async Task Click(string id)=>await view.CoreWebView2.ExecuteScriptAsync($"document.getElementById('{id}').click()");
                            await Click("gitSet");await Click("gitPin");
                            await WaitFor("document.querySelector('#gitPanel').dataset.state==='match'");
                            File.WriteAllText(testPath,"different");
                            Git("commit","-qam","changed test");
                            await Click("launch");
                            await WaitFor("document.querySelector('#gitState').textContent==='Tests or config changed' && document.querySelector('#launch').disabled");
                            Check(!File.Exists(result),"preflight catches committed test change before starting a client");
                            await Click("gitAttach");
                            await WaitFor("document.querySelector('#editor').value.includes('Recheck reported results')");
                            await Click("gitSet");await Click("gitPin");
                            await WaitFor("document.querySelector('#gitPanel').dataset.state==='match'");
                            File.WriteAllText(Path.Combine(dir,"local.txt"),"temporary");
                            await Click("gitCheck");
                            await WaitFor("document.querySelector('#gitState').textContent==='Results may be stale'");
                            File.Delete(Path.Combine(dir,"local.txt"));
                            await Click("gitCheck");
                            await WaitFor("document.querySelector('#gitPanel').dataset.state==='match'");
                            Check(true,"baseline repin, local edit warning and clean recheck");
                            await view.CoreWebView2.ExecuteScriptAsync("window.confirm=()=>true");
                            await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#memoryButton').click();document.querySelector('#memoryNotes').value='Keep CSV';document.querySelector('#saveMemory').click()");
                            await WaitFor("document.querySelector('#memoryStatus').textContent.startsWith('Saved for')");
                            await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#attachMemory').click()");
                            Check(notes.Read(dir)=="Keep CSV","memory persisted from Windows UI");
                        }
                        if(target=="claude"){
                            await WaitFor("document.querySelector('#memoryButton').textContent==='Memory saved'");
                            await WaitFor("document.querySelector('#gitPanel').dataset.state==='match'");
                            Check(true,"project baseline automatically checked on next session");
                        }
                        var preview=JsonSerializer.Deserialize<string>(await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#editor').value"));
                        Check(preview!.Contains("Keep CSV")== (target=="codex"),"only explicitly attached notes are sent");
                        Check(preview!.Contains(user),"selected session content");
                        await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#findMessage').value='COLUMNS';document.querySelector('#findMessage').dispatchEvent(new Event('input'));document.querySelector('#selectedOnly').click()");
                        await WaitFor("document.querySelector('#messages mark')?.textContent==='columns'");
                        Check(preview==JsonSerializer.Deserialize<string>(await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#editor').value")),"filter preserves prompt");
                        await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#launch').click();document.querySelector('#launch').click()");
                        await WaitFor("document.querySelector('#launch').textContent==='Launch requested'");
                        for (int i=0;i<40&&!File.Exists(result);i++) await Task.Delay(100);
                        using var receipt=JsonDocument.Parse(File.ReadAllText(result));
                        var data=receipt.RootElement;
                        Check(data.GetProperty("prompt").GetString()==preview && data.GetProperty("cwd").GetString()==dir &&
                          data.GetProperty("agent").GetString()==ClientName(target),"click launches "+target+" with exact preview in selected project");
                        var flags=data.GetProperty("flags").EnumerateArray().Select(x=>x.GetString());
                        Check(string.Join(" ",flags)==(target=="gemini"?"--prompt-interactive":target=="opencode"?"--prompt":""),"destination flags");
                        File.Delete(result);
                        await view.CoreWebView2.ExecuteScriptAsync("document.querySelector('#reset').click()");
                    }
                    exit=0;
                } catch(Exception e){Console.Error.WriteLine(e);}
                finally{form.Close();}
            };
            Application.Run(form);
            return exit;
        } finally {
            for(int i=0;i<10;i++){
                try {Directory.Delete(temp,true);break;}
                catch(IOException){Thread.Sleep(200);}
                catch(UnauthorizedAccessException){Thread.Sleep(200);}
            }
        }
    }
}
