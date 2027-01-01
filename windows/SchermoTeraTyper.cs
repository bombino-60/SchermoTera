// SchermoTera-Type.exe - Simulatore tastiera HID (SendInput) per "Invia al PC" di SchermoTera.
// Legge il testo da stdin (UTF-8) e lo digita nella finestra attiva come una tastiera USB HID.
// Output su stdout: una riga JSON {"typed":N,"failed":N,"skipped":"...","target":"titolo finestra"}.
//
// Compilazione (C# 5, .NET Framework 4.x):
//   csc.exe /nologo /target:exe /optimize+ /codepage:65001 /utf8output /out:..\dist\SchermoTera-Type.exe SchermoTeraTyper.cs
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace SchermoTeraTyper
{
    internal static class Native
    {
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

        [DllImport("user32.dll", SetLastError = true)]
        public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        public static extern uint MapVirtualKey(uint uCode, uint uMapType);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    }

    internal static class HidTyper
    {
        private const uint INPUT_KEYBOARD = 1;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint KEYEVENTF_UNICODE = 0x0004;
        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        private const ushort VK_CONTROL = 0x11;
        private const ushort VK_RETURN = 0x0D;
        private const ushort VK_TAB = 0x09;
        private const ushort VK_ESCAPE = 0x1B;
        private const ushort VK_BACK = 0x08;
        private const ushort VK_DELETE = 0x2E;

        private static Native.INPUT Key(ushort vk, ushort scan, uint flags)
        {
            Native.INPUT inp = new Native.INPUT();
            inp.type = INPUT_KEYBOARD;
            inp.u.ki.wVk = vk;
            inp.u.ki.wScan = scan;
            inp.u.ki.dwFlags = flags;
            inp.u.ki.time = 0;
            inp.u.ki.dwExtraInfo = IntPtr.Zero;
            return inp;
        }

        private static bool Send(params Native.INPUT[] inputs)
        {
            if (inputs.Length == 0) return true;
            uint sent = Native.SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
            return sent == (uint)inputs.Length;
        }

        private static bool TapVk(ushort vk, bool extended)
        {
            ushort scan = (ushort)Native.MapVirtualKey(vk, 0);
            uint ext = extended ? KEYEVENTF_EXTENDEDKEY : 0;
            return Send(Key(vk, scan, ext), Key(vk, scan, ext | KEYEVENTF_KEYUP));
        }

        private static bool CtrlKey(ushort vk)
        {
            ushort scan = (ushort)Native.MapVirtualKey(vk, 0);
            ushort cscan = (ushort)Native.MapVirtualKey(VK_CONTROL, 0);
            return Send(
                Key(VK_CONTROL, cscan, 0),
                Key(vk, scan, 0),
                Key(vk, scan, KEYEVENTF_KEYUP),
                Key(VK_CONTROL, cscan, KEYEVENTF_KEYUP));
        }

        private static bool TapUnicode(char c)
        {
            return Send(Key(0, (ushort)c, KEYEVENTF_UNICODE), Key(0, (ushort)c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
        }

        public static int TypeText(string text, out string skipped, out int failed)
        {
            int typed = 0;
            int blocked = 0;
            StringBuilder sk = new StringBuilder();
            if (text == null) { skipped = ""; failed = 0; return 0; }
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                if (c == '\r')
                {
                    if (i + 1 < text.Length && text[i + 1] == '\n') i++;
                    if (TapVk(VK_RETURN, false)) typed++; else blocked++;
                    Thread.Sleep(25);
                }
                else if (c == '\n') { if (TapVk(VK_RETURN, false)) typed++; else blocked++; Thread.Sleep(25); }
                else if (c == '\t') { if (TapVk(VK_TAB, false)) typed++; else blocked++; Thread.Sleep(12); }
                else if (c == '\b') { if (TapVk(VK_BACK, false)) typed++; else blocked++; Thread.Sleep(8); }
                else if (c == '\u001B') { if (TapVk(VK_ESCAPE, false)) typed++; else blocked++; Thread.Sleep(8); }
                else if (c == '\u007F') { if (TapVk(VK_DELETE, true)) typed++; else blocked++; Thread.Sleep(8); }
                else if (c == '\u001D') { if (CtrlKey(0xDD)) typed++; else blocked++; Thread.Sleep(8); }
                else if (c >= 1 && c <= 26) { if (CtrlKey((ushort)('A' + c - 1))) typed++; else blocked++; Thread.Sleep(8); }
                else if (c >= 32)
                {
                    if (TapUnicode(c)) typed++; else blocked++;
                    Thread.Sleep(4);
                }
                else
                {
                    if (sk.Length > 0) sk.Append(' ');
                    sk.Append("\\x").Append(((int)c).ToString("X2"));
                }
            }
            skipped = sk.ToString();
            failed = blocked;
            return typed;
        }
    }

    internal static class Program
    {
        private static string Esc(string s)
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
                else if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            return sb.ToString();
        }

        private static int Main(string[] args)
        {
            string text = "";
            try
            {
                if (args.Length >= 2 && args[0] == "--base64")
                {
                    text = Encoding.UTF8.GetString(Convert.FromBase64String(args[1]));
                }
                else
                {
                    using (StreamReader reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)))
                    {
                        text = reader.ReadToEnd();
                    }
                }
                StringBuilder title = new StringBuilder(512);
                IntPtr fg = Native.GetForegroundWindow();
                if (fg != IntPtr.Zero) Native.GetWindowText(fg, title, title.Capacity);
                string skipped;
                int failed;
                int typed = HidTyper.TypeText(text, out skipped, out failed);
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine("{\"typed\":" + typed + ",\"failed\":" + failed
                    + ",\"skipped\":\"" + Esc(skipped) + "\",\"target\":\"" + Esc(title.ToString()) + "\"}");
                return failed > 0 ? 2 : 0;
            }
            catch (Exception e)
            {
                Console.WriteLine("{\"typed\":0,\"failed\":1,\"skipped\":\"\",\"target\":\"\",\"error\":\"" + Esc(e.Message) + "\"}");
                return 1;
            }
        }
    }
}
