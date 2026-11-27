// JSON Diff launcher. Built into "JSON Diff.exe" by scripts\build-launcher.ps1
// (uses the C# compiler that ships with Windows; no SDK needed).
//
//   JSON Diff.exe                  open the app empty
//   JSON Diff.exe a.json           open a.json in the left pane
//   JSON Diff.exe a.json b.json    open both and compare
//
// It opens the app in its own Edge "app" window (no tabs or address bar) and
// then exits. Nothing stays running in the background: closing the window
// with X closes the app. C# 5 syntax only (that is what the in-box compiler speaks).

using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

static class JsonDiffLauncher
{
    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string page = Path.Combine(root, "src", "index.html");
            if (!File.Exists(page))
            {
                Fail("Cannot find src\\index.html next to JSON Diff.exe.\n\nKeep the exe inside the JSON Diff folder.");
                return 1;
            }

            string url = new Uri(page).AbsoluteUri;
            string handoff = args.Length > 0 ? WriteHandoff(args) : null;
            if (handoff != null)
                url += "?open=" + Uri.EscapeDataString(new Uri(handoff).AbsoluteUri);

            string edge = FindEdge();
            if (edge == null)
            {
                // No Edge: open in whatever the default browser is.
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return 0;
            }
            Process.Start(new ProcessStartInfo(edge, "--window-size=1400,860 --app=\"" + url + "\"") { UseShellExecute = false });
            return 0;
        }
        catch (Exception ex)
        {
            Fail(ex.Message);
            return 1;
        }
    }

    // A page opened from file:// cannot read arbitrary files, and a command
    // line is limited to ~32K characters, so large JSON files cannot ride in
    // the URL. Instead the files are written into a small script in %LOCALAPPDATA%
    // that the page loads (see loadHandoff in app-src/main.js).
    static string WriteHandoff(string[] files)
    {
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JSON Diff", "open");
        Directory.CreateDirectory(dir);
        SweepOld(dir);

        StringBuilder sb = new StringBuilder("window.__jsonDiffOpen=[");
        int count = 0;
        foreach (string f in files)
        {
            if (count == 2) break; // two panes; ignore extras
            if (!File.Exists(f))
            {
                Fail("File not found:\n" + f);
                continue;
            }
            string text;
            try { text = File.ReadAllText(f); } // detects UTF-8/UTF-16 BOMs
            catch (Exception ex) { Fail("Could not read " + f + "\n\n" + ex.Message); continue; }
            if (count > 0) sb.Append(',');
            sb.Append("{\"name\":").Append(JsString(Path.GetFileName(f)));
            sb.Append(",\"size\":").Append(new FileInfo(f).Length);
            sb.Append(",\"text\":").Append(JsString(text)).Append('}');
            count++;
        }
        sb.Append("];");
        if (count == 0) return null;

        string path = Path.Combine(dir, Guid.NewGuid().ToString("N") + ".js");
        File.WriteAllText(path, sb.ToString(), new UTF8Encoding(false));
        return path;
    }

    static void SweepOld(string dir)
    {
        try
        {
            foreach (string f in Directory.GetFiles(dir, "*.js"))
                if (File.GetLastWriteTimeUtc(f) < DateTime.UtcNow.AddHours(-6)) File.Delete(f);
        }
        catch { /* best effort */ }
    }

    static string JsString(string s)
    {
        StringBuilder sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    // Characters 0x2028/0x2029 are line terminators in JS strings, so escape them too.
                    if (c < 0x20 || c == (char)0x2028 || c == (char)0x2029) sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.Append('"').ToString();
    }

    static string FindEdge()
    {
        string[] candidates = new string[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
        };
        foreach (string c in candidates) if (File.Exists(c)) return c;
        return null;
    }

    static void Fail(string message)
    {
        MessageBox.Show(message, "JSON Diff", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
