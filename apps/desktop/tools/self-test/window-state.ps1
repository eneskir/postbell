# Prints the largest window of a process as «width height left top topmost», hidden or not, as Windows holds it.
#   powershell -NoProfile -File window-state.ps1 <process id>
param([int]$ProcessId)
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class W {
  public struct Rect { public int Left, Top, Right, Bottom; }
  delegate bool Each(IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Rect r);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr Style(IntPtr w, int i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  public static string Of(uint process) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    long best = 0; string line = "none";
    EnumWindows((w, l) => {
      uint p; GetWindowThreadProcessId(w, out p);
      Rect r;
      if (p != process || !GetWindowRect(w, out r)) return true;
      long area = (long)(r.Right - r.Left) * (r.Bottom - r.Top);
      if (area > best) { best = area; line = (r.Right - r.Left) + " " + (r.Bottom - r.Top) + " " + r.Left + " " + r.Top + " " + ((Style(w, -20).ToInt64() & 8) != 0); }
      return true;
    }, IntPtr.Zero);
    return line;
  }
}
'@
[W]::Of($ProcessId)
