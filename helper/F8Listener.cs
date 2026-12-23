// F8 手速监听：配合 tosu 插件 GreekLetterChaos 使用。
//
// 它做的事只有这些：
//   1. osu! 在前台时，查询 F8 这一个键有没有按下（GetAsyncKeyState，不装键盘钩子，不看其他键）。
//   2. 一秒内按满 11 下时，以及之后停手时，通过本机地址 127.0.0.1:24727 告诉插件。不联网，不写文件，不加开机启动。
//   3. tosu 没开就帮忙打开；tosu 退出后自己也退出。
//
// 编译：build.cmd（用 Windows 自带的 .NET Framework 编译器，所以只能用 C# 5 语法）
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("F8 手速监听")]
[assembly: AssemblyProduct("GreekLetterChaos")]
[assembly: AssemblyCompany("SilentieLa")]
[assembly: AssemblyVersion("2.1.0.0")]

/// <summary>数一秒内按了几下。每次按下到松开再按下才算新的一下，按住不放只算一下。</summary>
class TapCounter
{
    public const int Need = 11, WindowMs = 1000, RestMs = 500, BounceMs = 4;
    readonly Queue<double> taps = new Queue<double>();
    bool down, fired;
    double lastTap = -1e9, lastUp = -1e9;

    /// <summary>按满的那一刻返回 "worthy"，之后停手半秒返回 "rest" 并重新开始计，其余时候返回 null。</summary>
    public string Feed(bool isDown, double ms)
    {
        if (fired && ms - lastTap > RestMs) { fired = false; taps.Clear(); return "rest"; } // 按键变化留给下一次查询
        if (isDown == down) return null;
        if (!isDown) { down = false; lastUp = ms; return null; }
        down = true;
        if (ms - lastUp < BounceMs) return null; // 按键抖动
        lastTap = ms;
        taps.Enqueue(ms);
        while (ms - taps.Peek() > WindowMs) taps.Dequeue();
        if (fired || taps.Count < Need) return null;
        fired = true;
        return "worthy";
    }
}

/// <summary>只在本机监听，用 Server-Sent Events 把结果推给插件。</summary>
class EventServer
{
    readonly TcpListener listener;
    readonly List<TcpClient> clients = new List<TcpClient>();

    public EventServer(int port)
    {
        listener = new TcpListener(IPAddress.Loopback, port);
        listener.ExclusiveAddressUse = true;
        listener.Start();
        Run(delegate { while (true) { TcpClient c = listener.AcceptTcpClient(); ThreadPool.QueueUserWorkItem(delegate { Accept(c); }); } });
        Run(delegate { while (true) { Thread.Sleep(10000); Send(":\n\n"); } }); // 心跳，顺便清理断开的连接
    }

    static void Run(ThreadStart f) { Thread t = new Thread(f); t.IsBackground = true; t.Start(); }

    void Accept(TcpClient c)
    {
        try
        {
            c.NoDelay = true; c.ReceiveTimeout = 3000; c.SendTimeout = 2000;
            NetworkStream s = c.GetStream();
            StringBuilder head = new StringBuilder(); byte[] b = new byte[1024];
            while (head.Length < 8192 && head.ToString().IndexOf("\r\n\r\n", StringComparison.Ordinal) < 0)
            {
                int n = s.Read(b, 0, b.Length);
                if (n <= 0) { c.Close(); return; }
                head.Append(Encoding.ASCII.GetString(b, 0, n));
            }
            string origin = "";
            foreach (string line in head.ToString().Split('\n'))
                if (line.StartsWith("Origin:", StringComparison.OrdinalIgnoreCase)) origin = line.Substring(7).Trim();
            Uri u;
            // 只理会本机页面，别的网站连不上
            if (!Uri.TryCreate(origin, UriKind.Absolute, out u) || !(u.Host == "localhost" || u.Host == "127.0.0.1"))
            {
                byte[] no = Encoding.ASCII.GetBytes("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                s.Write(no, 0, no.Length); c.Close(); return;
            }
            byte[] ok = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: " + origin + "\r\nConnection: keep-alive\r\n\r\ndata: ready\n\n");
            s.Write(ok, 0, ok.Length);
            lock (clients) clients.Add(c);
        }
        catch { try { c.Close(); } catch { } }
    }

    public void Send(string text)
    {
        byte[] b = Encoding.UTF8.GetBytes(text);
        lock (clients)
            for (int i = clients.Count - 1; i >= 0; i--)
                try { clients[i].GetStream().Write(b, 0, b.Length); }
                catch { try { clients[i].Close(); } catch { } clients.RemoveAt(i); }
    }
}

static class Program
{
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr wnd, out uint pid);
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool SetProcessInformation(IntPtr process, int cls, ref Throttling info, int size);
    [StructLayout(LayoutKind.Sequential)] struct Throttling { public uint Version, ControlMask, StateMask; }

    /// <summary>Windows 11 会忽略后台程序的 timeBeginPeriod，查询间隔会从 1~2 毫秒变成 15 毫秒，按得快就会漏数。这里关掉这项限制。</summary>
    static void KeepTimerPrecise()
    {
        Throttling t = new Throttling(); t.Version = 1; t.ControlMask = 4; // IGNORE_TIMER_RESOLUTION
        try { SetProcessInformation(GetCurrentProcess(), 4 /* ProcessPowerThrottling */, ref t, Marshal.SizeOf(t)); }
        catch (EntryPointNotFoundException) { } // Windows 7 没有这个函数，也没有这项限制
    }

    const string Title = "F8 手速监听";
    static volatile bool gameFront;
    // 下面几项只有测试时才会用参数改动
    static int key = 0x77 /* F8 */, port = 24727;
    static string host = "tosu";
    static bool anyWindow;

    static bool Running(string name)
    {
        Process[] p = Process.GetProcessesByName(name);
        foreach (Process x in p) x.Dispose();
        return p.Length > 0;
    }

    static uint frontPid; static bool frontIsGame;
    static bool IsGameFront()
    {
        if (anyWindow) return true;
        uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
        if (pid == frontPid) return frontIsGame; // 查进程名较慢，前台没换就不重查
        frontPid = pid; frontIsGame = false;
        if (pid != 0)
            try { using (Process p = Process.GetProcessById((int)pid)) frontIsGame = p.ProcessName == "osu!"; }
            catch { frontPid = 0; } // 下次再查
        return frontIsGame;
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--selftest") return SelfTest();
        for (int i = 0; i + 1 < args.Length; i += 2)
        {
            if (args[i] == "--key") key = Convert.ToInt32(args[i + 1], 16);
            if (args[i] == "--port") port = int.Parse(args[i + 1]);
            if (args[i] == "--host") { host = args[i + 1]; anyWindow = true; }
        }

        bool first;
        using (new Mutex(true, "GreekLetterChaos.F8Listener." + port, out first))
        {
            if (!first) return 0; // 已经在运行
            if (!Running(host))
            {
                // 插件在 tosu\static\GreekLetterChaos 里，往上两层就是 tosu
                string exe = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"..\..\tosu.exe"));
                if (!File.Exists(exe)) { MessageBox.Show("没有找到 tosu，请先打开 tosu，再运行本程序。", Title); return 1; }
                try { ProcessStartInfo si = new ProcessStartInfo(exe); si.WorkingDirectory = Path.GetDirectoryName(exe); using (Process.Start(si)) { } }
                catch (Exception e) { MessageBox.Show("打开 tosu 失败：" + e.Message, Title); return 1; }
            }

            EventServer server;
            try { server = new EventServer(port); }
            catch (SocketException) { MessageBox.Show("端口 " + port + " 被其他程序占用，无法运行。", Title); return 1; }

            KeepTimerPrecise();
            Thread watch = new Thread(delegate() { Watch(server); });
            watch.IsBackground = true; watch.Priority = ThreadPriority.AboveNormal; watch.Start();

            using (NotifyIcon tray = new NotifyIcon())
            using (System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer())
            {
                tray.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                tray.Text = Title + "（只看 F8，随 tosu 退出）";
                tray.ContextMenu = new ContextMenu(new[] { new MenuItem("退出", delegate { Application.Exit(); }) });
                tray.Visible = true;
                int gone = 0, ticks = 0;
                timer.Interval = 250;
                timer.Tick += delegate
                {
                    gameFront = IsGameFront();
                    if (++ticks % 4 != 0) return;
                    // tosu 自动更新时会短暂消失，所以连续 5 秒都不在才算退出
                    gone = Running(host) ? 0 : gone + 1;
                    if (gone >= 5) Application.Exit();
                };
                timer.Start();
                Application.Run();
                tray.Visible = false;
            }
        }
        return 0;
    }

    static void Watch(EventServer server)
    {
        TapCounter counter = new TapCounter(); Stopwatch clock = Stopwatch.StartNew(); bool fast = false;
        while (true)
        {
            bool front = gameFront;
            if (front != fast) { fast = front; if (fast) timeBeginPeriod(1); else timeEndPeriod(1); }
            string news = counter.Feed(front && (GetAsyncKeyState(key) & 0x8000) != 0, clock.Elapsed.TotalMilliseconds);
            if (news != null) server.Send("data: " + news + "\n\n");
            Thread.Sleep(front ? 1 : 100);
        }
    }

    /// <summary>用模拟的按键时间检查计数，返回失败的项数。</summary>
    static int SelfTest()
    {
        int bad = 0;
        // 每行：按几下、第一下到最后一下共多少毫秒、应该触发几次
        double[][] cases = { new double[] { 11, 990, 1 }, new double[] { 10, 900, 0 }, new double[] { 11, 1050, 0 }, new double[] { 12, 1000, 1 }, new double[] { 15, 1000, 1 }, new double[] { 20, 1000, 1 }, new double[] { 30, 1000, 1 }, new double[] { 40, 4400, 0 }, new double[] { 60, 4000, 1 } };
        foreach (double[] c in cases)
        {
            TapCounter t = new TapCounter(); int hits = 0; double gap = c[1] / (c[0] - 1);
            for (double ms = 0; ms < c[1] + gap; ms += 1.3)
                if (t.Feed(ms % gap < gap * 0.5 && ms / gap < c[0], 5000 + ms) == "worthy") hits++;
            if (hits != (int)c[2]) bad++;
        }
        TapCounter again = new TapCounter(); string log = "";
        for (int round = 0; round < 2; round++) for (double ms = 0; ms < 2000; ms += 1) log += again.Feed(ms < 1000 && ms % 80 < 40, round * 2000 + ms) + "";
        if (log != "worthyrestworthyrest") bad++;
        return bad;
    }
}
