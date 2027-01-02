using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Diagnostics;
using System.Reflection;
using System.Text.Json;

namespace HatcherRelay;

static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new RelayWindow());
    }
}

sealed class RelayWindow : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly Sessions profiles;
    readonly ProjectNotes notes;
    List<Session> sessions = [];
    string? openKey;
    string? folder;
    readonly Library library;
    readonly GitReview git;
    static Library DefaultLibrary()=>new(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HatcherRelay","Library"));
    Selection? selection;
    bool busy;
    bool sent;

    public RelayWindow(ProjectNotes? storage=null,Sessions? index=null,Library? state=null)
    {
        notes=storage??ProjectNotes.Local();
        profiles=index??Sessions.Local();
        Text = "Hatcher Relay";
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(800,650);
        library=state??DefaultLibrary();
        git=new GitReview(library);
        Size = new Size(1240,880);
        Controls.Add(web);
        Shown += async (_,_) => await Init();
    }

    async Task Init()
    {
        try {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "HatcherRelay","WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null,profile);
            await web.EnsureCoreWebView2Async(env);
            var view = web.CoreWebView2;
            view.Settings.AreDevToolsEnabled = false;
            view.Settings.AreDefaultContextMenusEnabled = false;
            view.Settings.AreBrowserAcceleratorKeysEnabled = false;
            view.Settings.IsGeneralAutofillEnabled = false;
            view.Settings.IsPasswordAutosaveEnabled = false;
            view.Settings.AreHostObjectsAllowed = false;
            view.NewWindowRequested += (_,e)=>e.Handled=true;
            view.PermissionRequested += (_,e)=>e.State=CoreWebView2PermissionState.Deny;
            bool firstNavigation=true;
            view.NavigationStarting += (_,e)=>{ e.Cancel=!firstNavigation; firstNavigation=false; };
            view.WebMessageReceived += async (_,e)=>{
                if (e.Source!="about:blank" || busy) return;
                busy=true;
                try {
                    using var data=JsonDocument.Parse(e.WebMessageAsJson);
                    await OnRequest(data.RootElement);
                } catch (InvalidOperationException err) {
                    Reply(new {kind="error",error=err.Message});
                } catch {
                    Reply(new {kind="error",error="Could not complete the request. Refresh sessions and verify the project and CLI."});
                } finally {busy=false;}
            };
            using var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("Relay.html")!);
            var html=reader.ReadToEnd().Replace("<html lang=\"en\">","<html lang=\"en\" data-desktop=\"windows\">");
            view.NavigateToString(html);
        } catch {
            MessageBox.Show("Could not start Hatcher Relay. Install or update Microsoft Edge WebView2 Runtime, then retry.",
                "Hatcher Relay",MessageBoxButtons.OK,MessageBoxIcon.Error);
            Close();
        }
    }

    void Reply(object obj)
    {
        if (!IsDisposed && !web.IsDisposed) web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(obj));
    }

    async Task OnRequest(JsonElement req)
    {
        string? kind=req.GetProperty("kind").GetString();
        switch (kind) {
            case "ollama":
                try {
                    var summary=await LocalModel.Generate(req.GetProperty("model").GetString(),req.GetProperty("preview").GetString());
                    Reply(new {kind="summary",summary});
                } catch {
                    Reply(new {kind="summary",summary=""});
                }
                break;
            case "updates":
                library.Save("updates",req.GetProperty("enabled").GetBoolean()?"yes":"no");
                goto case "scan";
            case "wsl":
                library.Save("wsl",req.GetProperty("enabled").GetBoolean()?"yes":"no");
                goto case "scan";
            case "scan":
                sessions=await Task.Run(profiles.Scan);
                var wsl=library.Get("wsl")=="yes";
                if(wsl)sessions=sessions.Concat(await Task.Run(Library.Linux)).OrderByDescending(x=>x.Modified).ToList();
                var update=await library.Update();
                openKey=null; folder=null; selection=null;
                Reply(new {kind="sessions",wsl,update,updates=library.Get("updates")=="yes",codex=Sessions.Client("codex")!=null,claude=Sessions.Client("claude")!=null,
                    gemini=Sessions.Client("gemini")!=null,cursor=Sessions.Client("cursor")!=null,opencode=Sessions.Client("opencode")!=null,
                    rows=sessions.Select(s=>new {key=s.Key,agent=s.Agent,title=s.Title,folder=s.Folder,size=s.Size,modified=s.Modified})});
                break;
            case "read":
                var id=req.GetProperty("key").GetString();
                var row=sessions.SingleOrDefault(x=>x.Key==id) ?? throw new InvalidOperationException("Refresh the session list.");
                var result=await Task.Run(()=>Sessions.Read(row));
                selection=result; openKey=id; folder=row.Folder; sent=false;
                Reply(new {kind="session",key=id,agent=row.Agent,raw=result.Text,offset=library.Offset(result),partial=result.Partial,
                    folder,exists=Directory.Exists(folder),notes=notes.Read(folder),git=await git.Read(folder)});
                break;
            case "folder":
                var import=req.GetProperty("key").GetString()=="import";
                if (!import && openKey==null) throw new InvalidOperationException("Select the project session again.");
                using (var dialog=new FolderBrowserDialog {Description="Choose a trusted project for the new session",UseDescriptionForTitle=true}) {
                    if (dialog.ShowDialog(this)==DialogResult.OK) {
                        folder=Sessions.LocalPath(dialog.SelectedPath);
                        if(import){openKey="import";sent=false;}
                    } else {Reply(new {kind="cancel"});break;}
                }
                Reply(new {kind="folder",folder,exists=Directory.Exists(folder),notes=notes.Read(folder),git=await git.Read(folder)});
                break;
            case "git":
                if(folder==null||openKey==null||req.GetProperty("key").GetString()!=openKey)
                    throw new InvalidOperationException("Select the project session again.");
                var action=req.GetProperty("action").GetString();
                if(action is not ("pin" or "check" or "forget"))throw new InvalidOperationException("Invalid Git action.");
                var report=await git.Read(folder,action,req.GetProperty("sha").GetString()??"");
                Reply(new {kind="git",key=openKey,git=report});
                break;
            case "memory":
                if (folder==null || openKey==null || req.GetProperty("key").GetString()!=openKey)
                    throw new InvalidOperationException("Choose a project folder first.");
                var text=req.GetProperty("text").GetString() ?? throw new InvalidOperationException("Missing notes.");
                notes.Save(folder,text);
                Reply(new {kind="memory",notes=notes.Read(folder)});
                break;
            case "launch":
                var key=req.GetProperty("key").GetString();
                if (openKey==null || key!=openKey || sent || folder==null) throw new InvalidOperationException("Select the project session again.");
                var target=req.GetProperty("target").GetString()??"";
                if (key!="import" && sessions.Single(s=>s.Key==openKey).Agent==target)
                    throw new InvalidOperationException("Choose a different destination.");
                var binary=Sessions.Client(target) ?? throw new InvalidOperationException("Destination CLI not detected. Use Copy instead.");
                var prompt=req.GetProperty("prompt").GetString() ?? "";
                var comparison=await git.Read(folder);
                if(comparison?.Pause==true){
                    Reply(new {kind="git",key,git=comparison,paused=true});
                    break;
                }
                var start=Sessions.LaunchInfo(binary,folder,prompt,target);
                using (var process=Process.Start(start)) {
                    if(process==null) throw new InvalidOperationException("The terminal could not start.");
                    sent=true;
                    await Task.Delay(350);
                    if (process.HasExited) {
                        Reply(new {kind="closed",code=process.ExitCode});
                        break;
                    }
                    Reply(new {kind="launched",unsaved=key!="import"&&selection!=null&&!library.Mark(selection),pid=process.Id});
                }
                break;
        }
    }
}
