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
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace SchermoTeraLauncher
{
    internal static class Program
    {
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

                    StringBuilder argLine = new StringBuilder();
                    argLine.Append(QuoteArg(serverMjs));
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
