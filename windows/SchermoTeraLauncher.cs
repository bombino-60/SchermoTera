// SchermoTera.exe - launcher standalone: contiene il runtime Node.js e l'app in un unico eseguibile.
// Al primo avvio estrae il runtime in %LOCALAPPDATA%\SchermoTera\runtime\<hash> (o in SCHERMOTERA_HOME)
// e avvia server.mjs usando il Node.js incluso. I dati restano in %LOCALAPPDATA%\SchermoTera\data.
//
// Compilazione (C# 5, .NET Framework 4.x):
//   csc.exe /nologo /target:exe /optimize+ /codepage:65001 /utf8output /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /resource:runtime.zip,runtime.zip /out:..\release\SchermoTera.exe SchermoTeraLauncher.cs
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace SchermoTeraLauncher
{
    internal static class Program
    {
        private static bool PortInUse(int port)
        {
            try
            {
                using (TcpClient c = new TcpClient())
                {
                    IAsyncResult ar = c.BeginConnect("127.0.0.1", port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(250)) return false;
                    c.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }

        private static bool IsSchermoTeraRunning(int port)
        {
            HttpWebRequest req = null;
            try
            {
                req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/state");
                req.Method = "GET";
                req.Timeout = 900;
                req.ReadWriteTimeout = 900;
                req.Proxy = null;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    if (resp.StatusCode != HttpStatusCode.OK) return false;
                    using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    {
                        string text = sr.ReadToEnd();
                        return text.IndexOf("\"version\"", StringComparison.Ordinal) >= 0
                            && text.IndexOf("\"records\"", StringComparison.Ordinal) >= 0
                            && text.IndexOf("\"httpPort\"", StringComparison.Ordinal) >= 0;
                    }
                }
            }
            catch
            {
                try { if (req != null) req.Abort(); } catch { }
                return false;
            }
        }

        private static int DesiredPort(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--port" && i + 1 < args.Length)
                {
                    int p;
                    if (int.TryParse(args[i + 1], out p) && p > 0 && p < 65536) return p;
                }
            }
            string env = Environment.GetEnvironmentVariable("SCHERMOTERA_PORT");
            int ep;
            if (!string.IsNullOrEmpty(env) && int.TryParse(env, out ep) && ep > 0 && ep < 65536) return ep;
            return 51800;
        }

        private static bool PortExplicit(string[] args)
        {
            for (int i = 0; i < args.Length; i++) if (args[i] == "--port") return true;
            string env = Environment.GetEnvironmentVariable("SCHERMOTERA_PORT");
            int ep;
            return !string.IsNullOrEmpty(env) && int.TryParse(env, out ep) && ep > 0;
        }

        private static int ShowAlreadyRunning(int port)
        {
            Console.WriteLine();
            Console.WriteLine("SchermoTera e' gia' in esecuzione sulla porta " + port + ".");
            Console.WriteLine("Pagina web locale: http://localhost:" + port + "/");
            Console.WriteLine("(Usa gli indirizzi del telefono mostrati nella finestra di SchermoTera gia' aperta.)");
            Console.WriteLine("Chiudi la finestra di SchermoTera gia' aperta se vuoi riavviarlo con questo file.");
            Console.WriteLine();
            Console.WriteLine("Premi Invio per chiudere...");
            try { Console.ReadLine(); } catch { }
            return 0;
        }

        private static string GetHomeDir()
        {
            string env = Environment.GetEnvironmentVariable("SCHERMOTERA_HOME");
            if (!string.IsNullOrEmpty(env)) return Path.GetFullPath(env);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "SchermoTera");
        }

        private static string QuoteArg(string arg)
        {
            if (arg == null) return "\"\"";
            if (arg.Length > 0 && arg.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return arg;
            StringBuilder sb = new StringBuilder();
            sb.Append('"');
            int backslashes = 0;
            for (int i = 0; i < arg.Length; i++)
            {
                char c = arg[i];
                if (c == '\\')
                {
                    backslashes++;
                }
                else if (c == '"')
                {
                    sb.Append('\\', backslashes * 2 + 1);
                    sb.Append('"');
                    backslashes = 0;
                }
                else
                {
                    if (backslashes > 0) { sb.Append('\\', backslashes); backslashes = 0; }
                    sb.Append(c);
                }
            }
            if (backslashes > 0) sb.Append('\\', backslashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        private static string ResourceHash(Stream stream)
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(stream);
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < 6; i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }

        private static void ExtractRuntime(string zipPath, string targetDir)
        {
            string tmp = targetDir + ".tmp-" + Process.GetCurrentProcess().Id;
            try
            {
                if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
            }
            catch { }
            Directory.CreateDirectory(tmp);
            ZipFile.ExtractToDirectory(zipPath, tmp);
            // Crea la cartella definitiva; se un'altra istanza l'ha gia' creata, usa quella.
            try
            {
                if (!Directory.Exists(targetDir)) Directory.Move(tmp, targetDir);
            }
            catch
            {
                if (!Directory.Exists(targetDir)) throw;
            }
            try { if (Directory.Exists(tmp)) Directory.Delete(tmp, true); } catch { }
        }

        private static int Main(string[] args)
        {
            string tempZip = null;
            try
            {
                string home = GetHomeDir();
                Directory.CreateDirectory(home);
                string runtimeRoot = Path.Combine(home, "runtime");

                Assembly asm = Assembly.GetExecutingAssembly();
                using (Stream res = asm.GetManifestResourceStream("runtime.zip"))
                {
                    if (res == null) throw new Exception("Risorse runtime mancanti nell'eseguibile.");
                    string hash = ResourceHash(res);
                    res.Seek(0, SeekOrigin.Begin);
                    string appDir = Path.Combine(runtimeRoot, hash);
                    string nodeExe = Path.Combine(appDir, "node.exe");
                    string serverMjs = Path.Combine(appDir, "server.mjs");
                    if (!File.Exists(nodeExe) || !File.Exists(serverMjs))
                    {
                        Console.WriteLine("Preparazione SchermoTera (primo avvio)...");
                        tempZip = Path.Combine(home, "runtime-" + Process.GetCurrentProcess().Id + ".zip");
                        using (FileStream fs = new FileStream(tempZip, FileMode.Create, FileAccess.Write, FileShare.None))
                        {
                            res.CopyTo(fs);
                        }
                        ExtractRuntime(tempZip, appDir);
                        try { File.Delete(tempZip); } catch { }
                        tempZip = null;
                        if (!File.Exists(nodeExe) || !File.Exists(serverMjs))
                        {
                            throw new Exception("Estrazione del runtime non riuscita.");
                        }
                    }

                    string dataDir = Environment.GetEnvironmentVariable("SCHERMOTERA_DATA_DIR");
                    if (string.IsNullOrEmpty(dataDir)) dataDir = Path.Combine(home, "data");
                    Directory.CreateDirectory(dataDir);

                    int desiredPort = DesiredPort(args);
                    bool explicitPort = PortExplicit(args);
                    int chosenPort = desiredPort;
                    StringBuilder argLine = new StringBuilder();
                    argLine.Append(QuoteArg(serverMjs));
                    if (!explicitPort)
                    {
                        // Se la porta predefinita e' gia' usata da SchermoTera, avvisa senza avviare
                        // un secondo server (conflitto dati/helper HID). Se e' usata da un altro
                        // programma, sceglie automaticamente la prima porta libera vicina.
                        for (int p = desiredPort; p <= desiredPort + 20; p++)
                        {
                            if (!PortInUse(p))
                            {
                                chosenPort = p;
                                break;
                            }
                            if (IsSchermoTeraRunning(p)) return ShowAlreadyRunning(p);
                            chosenPort = p + 1;
                        }
                        if (chosenPort != desiredPort)
                        {
                            argLine.Append(" --port ");
                            argLine.Append(chosenPort);
                        }
                    }
                    else if (PortInUse(desiredPort) && IsSchermoTeraRunning(desiredPort))
                    {
                        return ShowAlreadyRunning(desiredPort);
                    }
                    for (int i = 0; i < args.Length; i++)
                    {
                        argLine.Append(' ');
                        argLine.Append(QuoteArg(args[i]));
                    }

                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = nodeExe;
                    psi.Arguments = argLine.ToString();
                    psi.WorkingDirectory = appDir;
                    psi.UseShellExecute = false;
                    psi.EnvironmentVariables["SCHERMOTERA_DATA_DIR"] = dataDir;

                    Console.Title = "SchermoTera";
                    Process child = Process.Start(psi);
                    if (child == null) throw new Exception("Avvio del server non riuscito.");
                    child.WaitForExit();
                    int code = child.ExitCode;
                    if (code != 0)
                    {
                        Console.WriteLine();
                        Console.WriteLine("SchermoTera si e' chiuso con codice " + code + ".");
                        Console.WriteLine("Premi Invio per chiudere...");
                        try { Console.ReadLine(); } catch { }
                    }
                    return code;
                }
            }
            catch (Exception ex)
            {
                try { if (tempZip != null && File.Exists(tempZip)) File.Delete(tempZip); } catch { }
                Console.WriteLine("[ERRORE] " + ex.Message);
                Console.WriteLine("Premi Invio per chiudere...");
                try { Console.ReadLine(); } catch { }
                return 1;
            }
        }
    }
}
