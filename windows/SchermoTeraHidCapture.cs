// SchermoTera-HidCapture.exe - Intercettatore globale della pistola in modalita' HID (tastiera USB).
//
// Installa un low-level keyboard hook (WH_KEYBOARD_LL) e:
//  - riconosce le raffiche rapide tipiche del lettore barcode (terminate da Invio/Tab, oppure
//    con prefisso configurato o raffica molto veloce senza terminatore);
//  - le sottrae completamente alle altre applicazioni del PC;
//  - le invia a SchermoTera (POST /api/scan, format HID) per comparire nello schermo sul cellulare;
//  - lascia passare la normale tastiera umana: i tasti "lenti" vengono soppressi per pochi ms
//    e poi re-iniettati con SendInput, quindi nessun carattere va perso.
//
// Compilazione (C# 5, .NET Framework 4.x):
//   csc.exe /nologo /target:winexe /optimize+ /codepage:65001 /utf8output /out:..\dist\SchermoTera-HidCapture.exe SchermoTeraHidCapture.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace SchermoTeraHidCapture
{
    internal static class Native
    {
        public const int WH_KEYBOARD_LL = 13;
        public const int WM_KEYDOWN = 0x0100;
        public const int WM_KEYUP = 0x0101;
        public const int WM_SYSKEYDOWN = 0x0104;
        public const int WM_SYSKEYUP = 0x0105;
        public const uint LLKHF_EXTENDED = 0x01;
        public const uint LLKHF_INJECTED = 0x10;

        public const uint INPUT_KEYBOARD = 1;
        public const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        public const uint KEYEVENTF_KEYUP = 0x0002;

        public const int VK_RETURN = 0x0D;
        public const int VK_TAB = 0x09;
        public const int VK_SHIFT = 0x10;
        public const int VK_CONTROL = 0x11;
        public const int VK_MENU = 0x12;
        public const int VK_CAPITAL = 0x14;
        public const int VK_LSHIFT = 0xA0;
        public const int VK_RSHIFT = 0xA1;
        public const int VK_LCONTROL = 0xA2;
        public const int VK_RCONTROL = 0xA3;
        public const int VK_LMENU = 0xA4;
        public const int VK_RMENU = 0xA5;

        [StructLayout(LayoutKind.Sequential)]
        public struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct KEYBDINPUT
        {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MOUSEINPUT
        {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Explicit)]
        public struct INPUTUNION
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct INPUT
        {
            public uint type;
            public INPUTUNION u;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public UIntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public int ptX;
            public int ptY;
        }

        public delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll")]
        public static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        public static extern uint MapVirtualKey(uint uCode, uint uMapType);

        [DllImport("user32.dll")]
        public static extern short GetKeyState(int nVirtKey);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern IntPtr GetKeyboardLayout(uint idThread);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int ToUnicodeEx(uint wVirtKey, uint wScanCode, byte[] lpKeyState,
            StringBuilder pwszBuff, int cchBuff, uint wFlags, IntPtr dwhkl);

        [DllImport("kernel32.dll")]
        public static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll")]
        public static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

        [DllImport("user32.dll")]
        public static extern bool TranslateMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        public static extern IntPtr DispatchMessage(ref MSG lpMsg);
    }

    internal sealed class KeyEv
    {
        public int Vk;
        public int Scan;
        public bool IsDown;
        public bool Extended;
        public long TimeMs;
    }

    internal sealed class Stats
    {
        public long Captured;
        public long Replayed;
        public string LastCode = "";
        public string LastAt = "";
        public string LastError = "";
    }

    internal sealed class Processor
    {
        private readonly object sync = new object();
        private readonly List<KeyEv> buffer = new List<KeyEv>();
        private readonly HashSet<int> swallowUp = new HashSet<int>();
        private readonly Timer idleTimer;
        private readonly int gapMs;
        private readonly int minLength;
        private readonly string prefix;
        private readonly bool allowNoTerminator;
        private readonly Action<string> onScan;
        private readonly Action<List<KeyEv>> onReplay;
        private long ignoreTerminatorUntil = 0;
        public readonly Stats stats = new Stats();

        public Processor(int gapMs, int minLength, string prefix, bool allowNoTerminator,
                         Action<string> onScan, Action<List<KeyEv>> onReplay)
        {
            this.gapMs = Math.Max(12, gapMs);
            this.minLength = Math.Max(1, minLength);
            this.prefix = prefix ?? "";
            this.allowNoTerminator = allowNoTerminator;
            this.onScan = onScan;
            this.onReplay = onReplay;
            this.idleTimer = new Timer(OnIdleTimer, null, Timeout.Infinite, Timeout.Infinite);
        }

        public void Dispose()
        {
            try { idleTimer.Dispose(); } catch { }
        }

        private static long NowMs()
        {
            return (long)(Stopwatch.GetTimestamp() * 1000.0 / Stopwatch.Frequency);
        }

        private static bool IsTerminator(int vk)
        {
            return vk == Native.VK_RETURN || vk == Native.VK_TAB;
        }

        private static bool IsModifier(int vk)
        {
            return vk == Native.VK_SHIFT || vk == Native.VK_CONTROL || vk == Native.VK_MENU
                || vk == Native.VK_LSHIFT || vk == Native.VK_RSHIFT
                || vk == Native.VK_LCONTROL || vk == Native.VK_RCONTROL
                || vk == Native.VK_LMENU || vk == Native.VK_RMENU
                || vk == 0x5B || vk == 0x5C; // Win keys
        }

        /// <summary>Ritorna true se l'evento deve essere soppresso (non arriva alle altre app).</summary>
        public bool OnEvent(KeyEv ev)
        {
            lock (sync)
            {
                if (!ev.IsDown && swallowUp.Contains(ev.Vk))
                {
                    // Keyup di un tasto gia' consumato dalla scansione: scartalo.
                    swallowUp.Remove(ev.Vk);
                    return true;
                }

                if (ev.IsDown && buffer.Count == 0 && IsTerminator(ev.Vk) && NowMs() < ignoreTerminatorUntil)
                {
                    // Secondo terminatore (es. CR+LF) subito dopo una scansione: scartalo.
                    swallowUp.Add(ev.Vk);
                    return true;
                }

                buffer.Add(ev);

                if (ev.IsDown && IsTerminator(ev.Vk) && buffer.Count > 1)
                {
                    FinalizeLocked(true, ev.Vk);
                    return true;
                }

                idleTimer.Change(gapMs, Timeout.Infinite);
                return true;
            }
        }

        private void OnIdleTimer(object state)
        {
            lock (sync)
            {
                if (buffer.Count == 0) return;
                FinalizeLocked(false, 0);
            }
        }

        private void FinalizeLocked(bool hasTerminator, int terminatorVk)
        {
            try { idleTimer.Change(Timeout.Infinite, Timeout.Infinite); } catch { }
            List<KeyEv> events = new List<KeyEv>(buffer);
            buffer.Clear();
            if (events.Count == 0) return;

            string text = BuildText(events, terminatorVk);
            string code;
            bool scan = Classify(events, text, hasTerminator, out code);
            if (scan)
            {
                // Tasti ancora premuti (incluso il terminatore) vanno consumati fino al keyup.
                HashSet<int> down = new HashSet<int>();
                for (int i = 0; i < events.Count; i++)
                {
                    KeyEv e = events[i];
                    if (e.IsDown) down.Add(e.Vk); else down.Remove(e.Vk);
                }
                foreach (int vk in down) swallowUp.Add(vk);
                if (hasTerminator) ignoreTerminatorUntil = NowMs() + 250;
                stats.Captured++;
                stats.LastCode = code;
                stats.LastAt = DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss");
                stats.LastError = "";
                if (onScan != null) onScan(code);
            }
            else
            {
                stats.Replayed++;
                if (onReplay != null && events.Count > 0) onReplay(events);
            }
        }

        private bool Classify(List<KeyEv> events, string text, bool hasTerminator, out string code)
        {
            code = "";
            if (text == null) text = "";
            // Rimuove eventuali caratteri di controllo non significativi (resta GS 0x1D per GS1).
            StringBuilder clean = new StringBuilder();
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                if (c == '\r' || c == '\n' || c == '\t') continue;
                if (c < 32 && c != '\u001D') continue;
                clean.Append(c);
            }
            string t = clean.ToString();
            if (t.Length == 0) return false;

            string body = t;
            if (!string.IsNullOrEmpty(prefix))
            {
                if (!t.StartsWith(prefix, StringComparison.Ordinal)) return false;
                body = t.Substring(prefix.Length);
                if (body.Length == 0) return false;
            }

            if (hasTerminator)
            {
                if (body.Length < minLength) return false;
                if (HasRepeatedDownWithoutUp(events)) return false;
                if (!IsFastBurst(events)) return false;
                code = body.Trim();
                return code.Length > 0;
            }

            if (!string.IsNullOrEmpty(prefix))
            {
                // Con prefisso configurato, anche senza terminatore, la raffica e' una scansione.
                code = body.Trim();
                return code.Length > 0 && !HasRepeatedDownWithoutUp(events);
            }

            if (!allowNoTerminator) return false;
            if (body.Length < Math.Max(minLength, 6)) return false;
            if (HasRepeatedDownWithoutUp(events)) return false;
            if (!IsFastBurst(events)) return false;
            code = body.Trim();
            return code.Length > 0;
        }

        private static bool HasRepeatedDownWithoutUp(List<KeyEv> events)
        {
            HashSet<int> down = new HashSet<int>();
            for (int i = 0; i < events.Count; i++)
            {
                KeyEv e = events[i];
                if (IsModifier(e.Vk)) continue;
                if (e.IsDown)
                {
                    if (down.Contains(e.Vk)) return true; // auto-repeat / tasto tenuto
                    down.Add(e.Vk);
                }
                else
                {
                    down.Remove(e.Vk);
                }
            }
            return false;
        }

        private bool IsFastBurst(List<KeyEv> events)
        {
            List<long> times = new List<long>();
            for (int i = 0; i < events.Count; i++)
            {
                if (events[i].IsDown && !IsModifier(events[i].Vk) && !IsTerminator(events[i].Vk))
                    times.Add(events[i].TimeMs);
            }
            if (times.Count < 2) return true;
            long maxGap = 0;
            long total = 0;
            for (int i = 1; i < times.Count; i++)
            {
                long d = times[i] - times[i - 1];
                if (d < 0) d = 0;
                if (d > maxGap) maxGap = d;
                total += d;
            }
            double avg = (double)total / (times.Count - 1);
            return maxGap <= gapMs && avg <= Math.Max(10.0, gapMs * 0.65);
        }

        private string BuildText(List<KeyEv> events, int terminatorVk)
        {
            IntPtr layout = IntPtr.Zero;
            try
            {
                IntPtr fg = Native.GetForegroundWindow();
                if (fg != IntPtr.Zero)
                {
                    uint pid;
                    uint tid = Native.GetWindowThreadProcessId(fg, out pid);
                    if (tid != 0) layout = Native.GetKeyboardLayout(tid);
                }
            }
            catch { }
            if (layout == IntPtr.Zero)
            {
                try { layout = Native.GetKeyboardLayout(0); } catch { layout = IntPtr.Zero; }
            }

            byte[] ks = new byte[256];
            bool shift = false, ctrl = false, alt = false;
            bool caps = false;
            try { caps = (Native.GetKeyState(Native.VK_CAPITAL) & 1) != 0; } catch { caps = false; }
            ks[Native.VK_CAPITAL] = (byte)(caps ? 1 : 0);

            StringBuilder result = new StringBuilder();
            for (int i = 0; i < events.Count; i++)
            {
                KeyEv e = events[i];
                int vk = e.Vk;
                bool down = e.IsDown;
                if (vk == Native.VK_SHIFT || vk == Native.VK_LSHIFT || vk == Native.VK_RSHIFT) shift = down;
                else if (vk == Native.VK_CONTROL || vk == Native.VK_LCONTROL || vk == Native.VK_RCONTROL) ctrl = down;
                else if (vk == Native.VK_MENU || vk == Native.VK_LMENU || vk == Native.VK_RMENU) alt = down;
                else if (vk == Native.VK_CAPITAL && down) caps = !caps;

                ks[Native.VK_SHIFT] = (byte)(shift ? 0x80 : 0);
                ks[Native.VK_LSHIFT] = (byte)(shift ? 0x80 : 0);
                ks[Native.VK_CONTROL] = (byte)(ctrl ? 0x80 : 0);
                ks[Native.VK_LCONTROL] = (byte)(ctrl ? 0x80 : 0);
                ks[Native.VK_MENU] = (byte)(alt ? 0x80 : 0);
                ks[Native.VK_LMENU] = (byte)(alt ? 0x80 : 0);
                ks[Native.VK_CAPITAL] = (byte)(caps ? 1 : 0);

                if (!down) continue;
                if (IsModifier(vk)) continue;
                if (IsTerminator(vk)) continue;

                ks[vk] |= 0x80;
                StringBuilder tmp = new StringBuilder(8);
                int n = Native.ToUnicodeEx((uint)vk, (uint)e.Scan, ks, tmp, tmp.Capacity, 0, layout);
                ks[vk] &= 0x7F;
                if (n > 0)
                {
                    int count = Math.Min(n, tmp.Length);
                    for (int j = 0; j < count; j++) result.Append(tmp[j]);
                }
                else if (n < 0)
                {
                    // Dead key: chiamata di scarico per non lasciare lo stato pendente.
                    StringBuilder flush = new StringBuilder(8);
                    Native.ToUnicodeEx((uint)vk, (uint)e.Scan, ks, flush, flush.Capacity, 0, layout);
                }
            }
            return result.ToString();
        }

        /// <summary>Solo per selftest: classifica una sequenza senza hook e timer.</summary>
        public static bool TestClassify(List<KeyEv> events, bool hasTerminator, int terminatorVk,
            int gapMs, int minLength, string prefix, bool allowNoTerminator,
            out string code, out string text)
        {
            Processor p = new Processor(gapMs, minLength, prefix, allowNoTerminator, null, null);
            try
            {
                // Usa una copia per non toccare il buffer dell'hook.
                Processor tmp = p;
                text = tmp.BuildText(events, terminatorVk);
                return tmp.Classify(events, text, hasTerminator, out code);
            }
            finally
            {
                p.Dispose();
            }
        }
    }

    internal sealed class Controller
    {
        private readonly string serverUrl;
        private readonly Processor processor;
        private readonly BlockingQueue<List<KeyEv>> replayQueue = new BlockingQueue<List<KeyEv>>();
        private Thread replayThread;
        private Thread heartbeatThread;
        private volatile bool running = true;

        public Controller(string serverUrl, int gapMs, int minLength, string prefix, bool allowNoTerminator)
        {
            this.serverUrl = (serverUrl ?? "http://127.0.0.1:51800").TrimEnd('/');
            this.processor = new Processor(gapMs, minLength, prefix, allowNoTerminator,
                delegate(string code) { OnScan(code); },
                delegate(List<KeyEv> evs) { replayQueue.Enqueue(evs); });
            this.replayThread = new Thread(ReplayLoop);
            this.replayThread.IsBackground = true;
            this.replayThread.Start();
            this.heartbeatThread = new Thread(HeartbeatLoop);
            this.heartbeatThread.IsBackground = true;
            this.heartbeatThread.Start();
        }

        public Processor Processor { get { return processor; } }

        private void OnScan(string code)
        {
            try
            {
                string body = "{\"code\":\"" + JsonEsc(code) + "\",\"format\":\"HID\"}";
                ThreadPool.QueueUserWorkItem(delegate(object o) { PostJson("/api/scan", body, 6000); });
                PostStatus();
            }
            catch (Exception e)
            {
                processor.stats.LastError = e.Message;
            }
        }

        private void ReplayLoop()
        {
            while (running)
            {
                List<KeyEv> evs = replayQueue.Dequeue();
                if (evs == null) continue;
                try
                {
                    for (int i = 0; i < evs.Count; i++)
                    {
                        KeyEv e = evs[i];
                        Native.INPUT inp = new Native.INPUT();
                        inp.type = Native.INPUT_KEYBOARD;
                        inp.u.ki.wVk = (ushort)e.Vk;
                        inp.u.ki.wScan = (ushort)e.Scan;
                        uint flags = 0;
                        if (!e.IsDown) flags |= Native.KEYEVENTF_KEYUP;
                        if (e.Extended) flags |= Native.KEYEVENTF_EXTENDEDKEY;
                        inp.u.ki.dwFlags = flags;
                        Native.INPUT[] arr = new Native.INPUT[] { inp };
                        Native.SendInput(1, arr, Marshal.SizeOf(typeof(Native.INPUT)));
                        if (i + 1 < evs.Count && evs[i + 1].TimeMs - e.TimeMs <= 5) Thread.Sleep(1);
                    }
                }
                catch { }
            }
        }

        private void HeartbeatLoop()
        {
            int failures = 0;
            while (running)
            {
                bool ok = false;
                try { ok = PostStatus(); } catch { ok = false; }
                if (ok)
                {
                    failures = 0;
                }
                else
                {
                    failures++;
                    // Se SchermoTera non risponde piu' (chiuso/crash), l'helper si chiude da solo
                    // per non lasciare un hook tastiera orfano sul PC.
                    if (failures >= 5)
                    {
                        try { Environment.Exit(0); } catch { break; }
                    }
                }
                try { Thread.Sleep(2500); } catch { break; }
            }
        }

        private bool PostStatus()
        {
            try
            {
                Stats s = processor.stats;
                string body = "{\"pid\":" + Process.GetCurrentProcess().Id
                    + ",\"active\":true,\"captured\":" + s.Captured
                    + ",\"replayed\":" + s.Replayed
                    + ",\"lastCode\":\"" + JsonEsc(s.LastCode) + "\""
                    + ",\"lastAt\":\"" + JsonEsc(s.LastAt) + "\""
                    + ",\"lastError\":\"" + JsonEsc(s.LastError) + "\"}";
                return PostJson("/api/hid/status", body, 1500);
            }
            catch { return false; }
        }

        private bool PostJson(string path, string json, int timeoutMs)
        {
            HttpWebRequest req = null;
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(json);
                req = (HttpWebRequest)WebRequest.Create(serverUrl + path);
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.Accept = "application/json";
                req.Timeout = timeoutMs;
                req.ReadWriteTimeout = timeoutMs;
                req.ContentLength = bytes.Length;
                req.Proxy = null;
                using (Stream s = req.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    using (Stream rs = resp.GetResponseStream())
                    {
                        if (rs != null) { byte[] tmp = new byte[1024]; rs.Read(tmp, 0, tmp.Length); }
                    }
                }
                return true;
            }
            catch (Exception e)
            {
                try { if (req != null) req.Abort(); } catch { }
                if (path == "/api/scan")
                {
                    processor.stats.LastError = "SchermoTera non raggiungibile: " + e.Message;
                }
                return false;
            }
        }

        public static string JsonEsc(string s)
        {
            if (s == null) return "";
            StringBuilder sb = new StringBuilder();
            foreach (char c in s)
            {
                if (c == '\\') sb.Append("\\\\");
                else if (c == '"') sb.Append("\\\"");
                else if (c == '\r') sb.Append("\\r");
                else if (c == '\n') sb.Append("\\n");
                else if (c == '\t') sb.Append("\\t");
                else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            return sb.ToString();
        }

        public void Stop()
        {
            running = false;
            replayQueue.Stop();
        }
    }

    /// <summary>Coda FIFO semplice con attesa bloccante (evita dipendenze extra).</summary>
    internal sealed class BlockingQueue<T>
    {
        private readonly Queue<T> queue = new Queue<T>();
        private readonly object sync = new object();
        private bool stopped = false;

        public void Enqueue(T item)
        {
            lock (sync)
            {
                queue.Enqueue(item);
                Monitor.PulseAll(sync);
            }
        }

        public T Dequeue()
        {
            lock (sync)
            {
                while (queue.Count == 0 && !stopped) Monitor.Wait(sync);
                if (queue.Count == 0) return default(T);
                return queue.Dequeue();
            }
        }

        public void Stop()
        {
            lock (sync)
            {
                stopped = true;
                Monitor.PulseAll(sync);
            }
        }
    }

    internal static class Program
    {
        private static Processor activeProcessor;
        private static Native.LowLevelKeyboardProc hookProc;
        private static IntPtr hookHandle = IntPtr.Zero;
        private static Controller controller;

        private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0 && activeProcessor != null)
            {
                Native.KBDLLHOOKSTRUCT k = (Native.KBDLLHOOKSTRUCT)Marshal.PtrToStructure(
                    lParam, typeof(Native.KBDLLHOOKSTRUCT));
                if ((k.flags & Native.LLKHF_INJECTED) == 0)
                {
                    int msg = wParam.ToInt32();
                    bool isDown = msg == Native.WM_KEYDOWN || msg == Native.WM_SYSKEYDOWN;
                    bool isUp = msg == Native.WM_KEYUP || msg == Native.WM_SYSKEYUP;
                    if (isDown || isUp)
                    {
                        KeyEv ev = new KeyEv();
                        ev.Vk = (int)k.vkCode;
                        ev.Scan = (int)k.scanCode;
                        ev.IsDown = isDown;
                        ev.Extended = (k.flags & Native.LLKHF_EXTENDED) != 0;
                        ev.TimeMs = (long)(Stopwatch.GetTimestamp() * 1000.0 / Stopwatch.Frequency);
                        if (activeProcessor.OnEvent(ev)) return (IntPtr)1;
                    }
                }
            }
            return Native.CallNextHookEx(hookHandle, nCode, wParam, lParam);
        }

        private static string Arg(string[] args, string name, string fallback)
        {
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return fallback;
        }

        private static List<KeyEv> MakeTestKeys(string text, bool terminator, double intervalMs, bool withUps)
        {
            List<KeyEv> evs = new List<KeyEv>();
            long t = 1000;
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                int vk = (int)char.ToUpperInvariant(c);
                int scan = (int)Native.MapVirtualKey((uint)vk, 0);
                KeyEv down = new KeyEv(); down.Vk = vk; down.Scan = scan; down.IsDown = true; down.TimeMs = t;
                evs.Add(down);
                t += 2;
                if (withUps)
                {
                    KeyEv up = new KeyEv(); up.Vk = vk; up.Scan = scan; up.IsDown = false; up.TimeMs = t;
                    evs.Add(up);
                    t += 2;
                }
                t += (long)Math.Round(intervalMs);
            }
            if (terminator)
            {
                int ret = Native.VK_RETURN;
                int rscan = (int)Native.MapVirtualKey((uint)ret, 0);
                KeyEv td = new KeyEv(); td.Vk = ret; td.Scan = rscan; td.IsDown = true; td.TimeMs = t; evs.Add(td);
                KeyEv tu = new KeyEv(); tu.Vk = ret; tu.Scan = rscan; tu.IsDown = false; tu.TimeMs = t + 2; evs.Add(tu);
            }
            return evs;
        }

        private static void CheckTest(StringBuilder outSb, ref bool allOk, string name, bool ok, string detail)
        {
            if (!ok) allOk = false;
            outSb.Append("{\"test\":\"").Append(Controller.JsonEsc(name))
                .Append("\",\"ok\":").Append(ok ? "true" : "false")
                .Append(",\"detail\":\"").Append(Controller.JsonEsc(detail ?? "")).Append("\"}\n");
        }

        private static int Selftest()
        {
            bool allOk = true;
            StringBuilder outSb = new StringBuilder();
            string code, text;
            bool scan;

            List<KeyEv> e1 = MakeTestKeys("8055136822059", true, 4, true);
            scan = Processor.TestClassify(e1, true, Native.VK_RETURN, 35, 4, "", true, out code, out text);
            CheckTest(outSb, ref allOk, "scanner_con_invio", scan && code == "8055136822059", code);

            List<KeyEv> e2 = MakeTestKeys("8055136822059", true, 150, true);
            scan = Processor.TestClassify(e2, true, Native.VK_RETURN, 35, 4, "", true, out code, out text);
            CheckTest(outSb, ref allOk, "digitazione_umana_lenta", !scan, text);

            List<KeyEv> e3 = MakeTestKeys("80725497", false, 5, true);
            scan = Processor.TestClassify(e3, false, 0, 35, 4, "", true, out code, out text);
            CheckTest(outSb, ref allOk, "scanner_senza_terminatore", scan && code == "80725497", code);

            List<KeyEv> e4 = MakeTestKeys("8055136822059", false, 120, true);
            scan = Processor.TestClassify(e4, false, 0, 35, 4, "", true, out code, out text);
            CheckTest(outSb, ref allOk, "umano_senza_terminatore", !scan, text);

            List<KeyEv> e5 = MakeTestKeys("9805136822", true, 4, true);
            scan = Processor.TestClassify(e5, true, Native.VK_RETURN, 35, 4, "9", true, out code, out text);
            CheckTest(outSb, ref allOk, "prefisso_configurato", scan && code == "805136822", code + "|" + text);

            List<KeyEv> e6 = MakeTestKeys("805136822", true, 4, true);
            scan = Processor.TestClassify(e6, true, Native.VK_RETURN, 35, 4, "9", true, out code, out text);
            CheckTest(outSb, ref allOk, "prefisso_mancante_rifiutato", !scan, text);

            List<KeyEv> e7 = new List<KeyEv>();
            long tt = 0;
            for (int i = 0; i < 10; i++)
            {
                KeyEv d = new KeyEv(); d.Vk = 0x31; d.Scan = (int)Native.MapVirtualKey(0x31, 0);
                d.IsDown = true; d.TimeMs = tt; tt += 5; e7.Add(d);
            }
            scan = Processor.TestClassify(e7, false, 0, 35, 4, "", true, out code, out text);
            CheckTest(outSb, ref allOk, "auto_repeat_umano", !scan, text);

            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(outSb.ToString());
                using (Stream stdout = Console.OpenStandardOutput()) stdout.Write(bytes, 0, bytes.Length);
            }
            catch { }
            return allOk ? 0 : 1;
        }

        private static int Main(string[] args)
        {
            if (Array.IndexOf(args, "--selftest") >= 0) return Selftest();

            string server = Arg(args, "--server", "http://127.0.0.1:51800");
            int gapMs = 35;
            int.TryParse(Arg(args, "--gap", "35"), out gapMs);
            int minLength = 4;
            int.TryParse(Arg(args, "--min-length", "4"), out minLength);
            string prefix = Arg(args, "--prefix", "");
            bool allowNoTerminator = Arg(args, "--no-terminator", "1") != "0";

            bool createdNew;
            using (Mutex mutex = new Mutex(true, "Local\\SchermoTera-HidCapture", out createdNew))
            {
                if (!createdNew) return 0; // gia' attivo

                controller = new Controller(server, gapMs, minLength, prefix, allowNoTerminator);
                activeProcessor = controller.Processor;

                hookProc = new Native.LowLevelKeyboardProc(HookCallback);
                hookHandle = Native.SetWindowsHookEx(Native.WH_KEYBOARD_LL, hookProc,
                    Native.GetModuleHandle(null), 0);
                if (hookHandle == IntPtr.Zero)
                {
                    activeProcessor.stats.LastError = "SetWindowsHookEx non riuscito (" + Marshal.GetLastWin32Error() + ")";
                    return 2;
                }

                try
                {
                    Native.MSG msg;
                    while (Native.GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
                    {
                        Native.TranslateMessage(ref msg);
                        Native.DispatchMessage(ref msg);
                    }
                }
                finally
                {
                    try { if (hookHandle != IntPtr.Zero) Native.UnhookWindowsHookEx(hookHandle); } catch { }
                    try { controller.Stop(); } catch { }
                    try { activeProcessor.Dispose(); } catch { }
                }
            }
            return 0;
        }
    }
}
